import mongoose from 'mongoose';

import Issue from '../issues/issue.model.js';
import IssueSupport from '../issues/issueSupport.model.js';
import AuditLog from './auditLog.model.js';
import { matchAuthority, appropriateAuthority } from '../authorities/authority.service.js';
import Authority from '../authorities/authority.model.js';
import IssueFlag from '../admin/issueFlag.model.js';
import DispatchLog from '../dispatch/dispatchLog.model.js';
import SocialPost from '../social/socialPost.model.js';
import { env } from '../../config/env.js';
import { runDispatchRow } from '../dispatch/dispatch.service.js';
import { getSetting } from '../wallet/wallet.service.js';
import { meetsTarget, mayRefer, REVIEWED } from './outreach.service.js';
import { generateBundle, publishPost } from '../social/social.service.js';
import { notifyUsers } from '../notifications/notification.service.js';

const OPEN = ['ACTIVE', 'ACKNOWLEDGED', 'IN_PROGRESS'];
const queuedReason = { $or: [
  { explosionTriggered: true },
  { scope: 'GENERAL', reviewRequestedAt: { $type: 'date' } },
] };

// Claim in the same transaction as the vote. campaignDueAt is the durable
// work queue. Only a successful claim schedules the fan-out and draft bundle.
export async function claimSupportTarget(issue, session) {
  if (issue.isSample || issue.explosionTriggered || issue.issueType === 'POOL_FUNDS' ||
      !(issue.thresholdTarget > 0 && issue.supporterCount >= issue.thresholdTarget)) return false;

  const now = new Date();
  const claimed = await Issue.findOneAndUpdate({
    _id: issue._id, status: { $in: OPEN }, explosionTriggered: { $ne: true },
    $expr: { $gte: ['$supporterCount', '$thresholdTarget'] },
  }, {
    $set: { explosionTriggered: true, explosionTriggeredAt: now, campaignDueAt: now,
      ...(!issue.tier1ReachedAt ? { tier1ReachedAt: now } : {}) },
    $max: { tier: 1 }, $addToSet: { tiersReached: 1 },
  }, { session, returnDocument: 'after' });
  if (!claimed) return false;

  await AuditLog.create([{
    action: 'EXPLOSION_TRIGGERED', issueId: claimed._id,
    meta: { importance: claimed.importance, thresholdTarget: claimed.thresholdTarget, supporterCount: claimed.supporterCount },
  }], { session });
  if (!issue.tiersReached?.includes(1)) {
    await AuditLog.create([{
      action: 'TIER_CLAIMED', issueId: claimed._id, tier: 1,
      meta: { supporterCount: claimed.supporterCount, thresholdTarget: claimed.thresholdTarget },
    }], { session });
  }
  return claimed;
}

export async function recheckSupportTarget(issue) {
  const result = await mongoose.connection.transaction((session) => claimSupportTarget(issue, session));
  if (!result && issue.explosionTriggered && REVIEWED.includes(issue.status)) await queueReviewedCampaign(issue._id);
  return {
    claimedTiers: result ? [1] : [], explosionClaimed: !!result,
    done: result ? processCampaign(issue._id) : Promise.resolve(),
  };
}

// Either milestone may come first. A flag dismissal or a deliberate assignment
// can requeue work without duplicating the vote, notification or dispatch.
export async function queueReviewedCampaign(issueId) {
  const result = await Issue.updateOne(
    { _id: issueId, isSample: { $ne: true }, ...queuedReason, status: { $in: REVIEWED }, issueType: { $ne: 'POOL_FUNDS' } },
    { $set: { campaignDueAt: new Date() } }, { timestamps: false },
  );
  if (result.matchedCount) void processCampaign(issueId);
}

async function prepareCampaign(issue) {
  const issueId = issue._id;
  if (!issue.authorityId && !issue.authorityManuallySet) {
    const authority = await matchAuthority(issue);
    if (authority && !authority.isFallback) await Issue.updateOne(
      { _id: issueId, authorityId: null, authorityManuallySet: { $ne: true } }, { $set: { authorityId: authority._id } },
    );
  }
  const supporters = IssueSupport.find({ issueId }).select('userId').sort({ _id: 1 }).lean().cursor();
  const deliver = userIds => notifyUsers({
    userIds, type: 'EXPLOSION_TRIGGERED', strict: true,
    payload: { issueId: String(issueId), title: issue.title.slice(0, 120) },
    dedupeKey: 'explosion:' + issueId,
  });
  let batch = [];
  for await (const row of supporters) {
    batch.push(row.userId);
    if (batch.length >= 500) {
      await deliver(batch);
      batch = [];
    }
  }
  if (batch.length) await deliver(batch);
  if (issue.scope !== 'GENERAL' || issue.allowSocial) await generateBundle({ issueId, tier: 1, reviewOnly: true });
  await Issue.updateOne({ _id: issueId }, { $set: { campaignPreparedAt: new Date() } }, { timestamps: false });
}

async function scheduleDispatch(issueId) {
  return mongoose.connection.transaction(async session => {
    const issue = await Issue.findOne({ _id: issueId, status: { $in: REVIEWED } }).session(session).lean();
    if (!issue || !mayRefer(issue) || await IssueFlag.exists({ issueId, dismissed: false }).session(session)) return [];
    const authority = issue.authorityId && await Authority.findOne({
      _id: issue.authorityId, isActive: true, isFallback: { $ne: true },
    }).session(session).lean();
    if (!appropriateAuthority(issue, authority)) return [];

    const claimed = await Issue.updateOne(
      { _id: issueId, tiersReached: { $ne: 2 } },
      { $set: { tier: 2, tier2ReachedAt: new Date() }, $addToSet: { tiersReached: 2 } }, { session },
    );
    if (claimed.modifiedCount) {
      await AuditLog.create([{ action: 'TIER_CLAIMED', issueId, tier: 2, meta: { authorityId: authority._id } }], { session });
      const channels = env.n8nWebhookUrl && issue.scope !== 'GENERAL' ? ['EMAIL', 'N8N_WEBHOOK'] : ['EMAIL'];
      await DispatchLog.insertMany(channels.map(channel => ({
        issueId, tier: 2, channel, authorityId: authority._id,
      })), { session, ordered: true });
    } else {
      // Only resume rows known to have never reached a provider.
      await DispatchLog.updateMany(
        { issueId, tier: 2, status: 'SKIPPED', reason: { $in: ['FLAGS_OPEN', 'NO_AUTHORITY'] } },
        { $set: { status: 'PENDING', reason: '', authorityId: authority._id } }, { session },
      );
    }
    return DispatchLog.find({ issueId, tier: 2, status: 'PENDING' }).select('_id').session(session).lean();
  });
}

async function deliverReviewedCampaign(issueId) {
  const issue = await Issue.findById(issueId).lean();
  if (!issue || (!meetsTarget(issue) && !mayRefer(issue)) || !REVIEWED.includes(issue.status) ||
      await IssueFlag.exists({ issueId, dismissed: false })) return;
  const pending = await scheduleDispatch(issueId);
  for (const row of pending) await runDispatchRow(row._id);

  if (issue.scope === 'GENERAL' || await getSetting('socialPublishMode') !== 'AUTO') return;
  // Automatic captions use bounded, factual templates. Regenerated AI drafts
  // stay in the review queue until an admin explicitly publishes them.
  const drafts = await SocialPost.find({
    issueId, tier: 1, status: 'GENERATED', generationSource: 'TEMPLATE',
    manualReview: { $ne: true }, platform: { $ne: 'WHATSAPP' },
  }).select('_id').lean();
  for (const draft of drafts) {
    try {
      await publishPost(draft._id, { automatic: true });
    } catch (err) {
      if (['ISSUE_NOT_OPEN', 'OUTREACH_NOT_APPROVED'].includes(err.code)) return;
      if (err.code !== 'POST_ALREADY_TAKEN_DOWN') throw err;
    }
  }
}

// A lease doubles as the retry time after a crash. All effects are keyed
// independently so a restart only resumes unfinished steps.
export async function processCampaign(issueId) {
  const lease = new Date(Date.now() + 5 * 60_000);
  try {
    const issue = await Issue.findOneAndUpdate({
      _id: issueId, isSample: { $ne: true }, campaignDueAt: { $lte: new Date() }, status: { $in: OPEN },
      issueType: { $ne: 'POOL_FUNDS' }, ...queuedReason,
    }, { $set: { campaignDueAt: lease } }, { returnDocument: 'after', timestamps: false })
      .select('+campaignPreparedAt').lean();
    if (!issue) return;
    if (meetsTarget(issue) && !issue.campaignPreparedAt) await prepareCampaign(issue);
    await deliverReviewedCampaign(issueId);
    await Issue.updateOne({ _id: issueId, campaignDueAt: lease }, { $unset: { campaignDueAt: 1 } }, { timestamps: false });
  } catch (error) {
    console.error('[campaign] Delivery will retry after lease expiry:', error.message);
  }
}

export async function sweepCampaigns() {
  const pending = await Issue.find({ isSample: { $ne: true }, campaignDueAt: { $lte: new Date() }, status: { $in: OPEN } })
    .sort({ campaignDueAt: 1 }).select('_id').limit(25).lean();
  for (const { _id } of pending) await processCampaign(_id);
  return pending.length;
}
