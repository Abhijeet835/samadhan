/**
 * Social service: generation, publishing, and admin actions.
 * Failure-isolated: social bundle failures never break payments.
 */

import mongoose from 'mongoose';
import SocialPost from './socialPost.model.js';
import Issue, { buildIssueLanguageFilter, localizeIssue, normalizeIssueCategory } from '../issues/issue.model.js';
import Authority from '../authorities/authority.model.js';
import AuditLog from '../tiers/auditLog.model.js';
import IssueFlag from '../admin/issueFlag.model.js';
import { evaluateOutreach, outreachPolicy } from '../tiers/outreach.service.js';
import { getSetting } from '../wallet/wallet.service.js';
import { sanitizeIssueForContent } from './sanitize.js';
import { generateWithGemini } from './copywriter.js';
import * as templates from './templates.js';
import * as bufferPublisher from './publishers/buffer.publisher.js';
import * as telegramPublisher from './publishers/telegram.publisher.js';
import * as redditPublisher from './publishers/reddit.publisher.js';
import { env } from '../../config/env.js';
import { ApiError } from '../../utils/apiResponse.js';

const PLATFORMS = ['X', 'INSTAGRAM', 'FACEBOOK', 'REDDIT', 'WHATSAPP', 'TELEGRAM'];

const PLATFORM_SOURCE_MAP = {
  X: 'x',
  FACEBOOK: 'fb',
  INSTAGRAM: 'ig',
  REDDIT: 'rd',
  TELEGRAM: 'tg',
  WHATSAPP: 'wa',
};

function buildShareUrl(issueId, platform) {
  const baseUrl = env.publicShareBaseUrl || env.clientUrl;
  const source = PLATFORM_SOURCE_MAP[platform] || 'direct';
  return `${baseUrl}/i/${issueId}?s=${source}`;
}

function getImageUrl() {
  return /^https:\/\//.test(env.defaultSocialImageUrl) ? env.defaultSocialImageUrl : '';
}

function generateContentForPlatform(platform, { issue, authority, shareUrl, tier }) {
  const sanitized = sanitizeIssueForContent(issue);
  const hi = sanitizeIssueForContent(localizeIssue(issue, 'hi'));
  
  switch (platform) {
    case 'X':
      return {
        captionEn: templates.generateX({ issue: sanitized, authority, shareUrl, tier, lang: 'en' }),
        captionHi: templates.generateX({ issue: hi, authority, shareUrl, tier, lang: 'hi' }),
      };
    case 'INSTAGRAM':
      return {
        captionEn: templates.generateInstagram({ issue: sanitized, authority, shareUrl, tier, lang: 'en' }),
        captionHi: templates.generateInstagram({ issue: hi, authority, shareUrl, tier, lang: 'hi' }),
      };
    case 'FACEBOOK':
      return {
        captionEn: templates.generateFacebook({ issue: sanitized, authority, shareUrl, tier, lang: 'en' }),
        captionHi: templates.generateFacebook({ issue: hi, authority, shareUrl, tier, lang: 'hi' }),
      };
    case 'REDDIT':
      const redditEn = templates.generateReddit({ issue: sanitized, authority, shareUrl, tier, lang: 'en' });
      const redditHi = templates.generateReddit({ issue: hi, authority, shareUrl, tier, lang: 'hi' });
      return {
        titleEn: redditEn.title,
        titleHi: redditHi.title,
        captionEn: redditEn.body,
        captionHi: redditHi.body,
      };
    case 'WHATSAPP':
      return {
        captionEn: templates.generateWhatsApp({ issue: sanitized, authority, shareUrl, tier, lang: 'en' }),
        captionHi: templates.generateWhatsApp({ issue: hi, authority, shareUrl, tier, lang: 'hi' }),
      };
    case 'TELEGRAM':
      return {
        captionEn: templates.generateTelegram({ issue: sanitized, authority, shareUrl, tier, lang: 'en' }),
        captionHi: templates.generateTelegram({ issue: hi, authority, shareUrl, tier, lang: 'hi' }),
      };
    default:
      throw new Error(`Unknown platform: ${platform}`);
  }
}

/**
 * Generate bundle for all 6 platforms (X, Instagram, Facebook, Reddit, WhatsApp, Telegram).
 * Tries Gemini first, falls back to templates on any failure.
 * Upserts with $setOnInsert for idempotency (20 concurrent calls → one row set).
 */
export async function generateBundle({ issueId, tier, reviewOnly = false }) {
  const issue = await Issue.findById(issueId).lean();
  if (!issue) {
    throw new Error('Issue not found');
  }
  
  if (issue.status === 'REJECTED') throw new ApiError('Issue not found', 404, 'ISSUE_NOT_FOUND');
  if (issue.scope === 'GENERAL' && !issue.allowSocial) throw new ApiError('This report has no social consent.', 409, 'OUTREACH_NOT_APPROVED');
  const authority = issue.authorityId
    ? await Authority.findById(issue.authorityId).lean()
    : null;
  
  const imageUrl = getImageUrl(issue);
  
  // Try Gemini first
  let generationSource = 'TEMPLATE';
  let geminiResult = null;
  
  if (!reviewOnly && !issue.isSample && !issue.outreachDemo && env.geminiApiKey && env.geminiModel) {
    const shareUrl = buildShareUrl(issueId, 'X');
    geminiResult = await generateWithGemini({ issue, authority, shareUrl, tier });
    
    if (geminiResult.success) {
      generationSource = 'GEMINI';
      console.log(`[social] Generated tier ${tier} bundle with Gemini for issue ${issueId}`);
    } else {
      console.warn(`[social] Gemini failed for issue ${issueId}, falling back to templates:`, geminiResult.error);
    }
  }
  
  // Create posts for all platforms
  const posts = [];
  
  for (const platform of PLATFORMS) {
    const shareUrl = buildShareUrl(issueId, platform);
    const sourceCode = PLATFORM_SOURCE_MAP[platform] || 'direct';
    
    let content;
    if (generationSource === 'GEMINI' && geminiResult.posts[platform]) {
      const raw = geminiResult.posts[platform];
      content = {
        ...raw,
        captionEn: raw.captionEn.replace(/\?s=x\b/g, `?s=${sourceCode}`),
        captionHi: raw.captionHi.replace(/\?s=x\b/g, `?s=${sourceCode}`),
      };
    } else {
      content = generateContentForPlatform(platform, { issue, authority, shareUrl, tier });
    }
    
    const postData = {
      issueId,
      tier,
      platform,
      ...content,
      imageUrl,
      generationSource,
      manualReview: issue.scope === 'GENERAL',
      status: 'GENERATED',
    };
    
    try {
      // Upsert with $setOnInsert for idempotency
      const draft = await SocialPost.findOneAndUpdate(
        { issueId, tier, platform }, { $setOnInsert: postData },
        { upsert: true, returnDocument: 'after' },
      );
      posts.push(draft);
    } catch (error) {
      if (reviewOnly) throw error;
      console.error(`[social] Failed to create ${platform} post:`, error.message);
    }
  }
  
  // Log audit entry (keep top-level tier for TIER_CLAIMED only; store tier in meta)
  try {
    await AuditLog.create({
      action: 'SOCIAL_BUNDLE_GENERATED',
      issueId,
      meta: { tier, generationSource, platformCount: posts.length },
    });
  } catch (error) {
    console.error('[social] Failed to log audit:', error.message);
  }
  
  // Publishing happens in background (AUTO mode) or on demand (REVIEW mode)
  const socialPublishMode = reviewOnly || issue.scope === 'GENERAL' ? 'REVIEW' : await getSetting('socialPublishMode').catch(() => 'REVIEW');
  
  const done = (async () => {
    if (socialPublishMode === 'AUTO') {
      for (const post of posts) {
        try {
          await publishPost(post._id, { automatic: true });
        } catch (error) {
          console.error(`[social] Auto-publish failed for ${post.platform}:`, error.message);
        }
      }
    }
  })();
  
  return { posts, done };
}

function getPublisher(platform) {
  switch (platform) {
    case 'X':
    case 'FACEBOOK':
    case 'INSTAGRAM':
      return bufferPublisher;
    case 'TELEGRAM':
      return telegramPublisher;
    case 'REDDIT':
      return redditPublisher;
    case 'WHATSAPP':
      return null; // WhatsApp stays GENERATED (citizen-share only)
    default:
      return null;
  }
}

export function publisherReadiness() {
  return Object.fromEntries(PLATFORMS.filter(name => name !== 'WHATSAPP').map(name => [
    name, Boolean(getPublisher(name)?.isConfigured(name)),
  ]));
}

const openStatuses = ['ACTIVE', 'ACKNOWLEDGED', 'IN_PROGRESS'];

function cleanError(error) {
  let text = error.message || 'Delivery failed';
  for (const secret of [env.bufferApiKey, env.telegramBotToken, env.redditClientSecret, env.redditRefreshToken]) {
    if (secret) text = text.replaceAll(secret, '[TOKEN_REDACTED]');
  }
  return text.slice(0, 500);
}

export async function publishPost(postId, { automatic = false } = {}) {
  const post = await SocialPost.findById(postId);
  if (!post) throw new ApiError('Post not found', 404, 'POST_NOT_FOUND');
  if (post.status === 'TAKEN_DOWN') throw new ApiError('Cannot publish a taken-down post', 409, 'POST_ALREADY_TAKEN_DOWN');
  const publisher = getPublisher(post.platform);
  if (!publisher || ['POSTED', 'POSTING', 'SUBMITTED', 'UNCERTAIN'].includes(post.status)) return post;
  const filter = automatic
    ? { _id: postId, status: 'GENERATED', generationSource: 'TEMPLATE', manualReview: { $ne: true } }
    : { _id: postId, status: { $in: ['GENERATED', 'SIMULATED', 'FAILED'] } };

  const issue = await Issue.findOne({ _id: post.issueId, status: { $in: openStatuses } }).lean();
  if (!issue) throw new ApiError('This report is no longer open.', 409, 'ISSUE_NOT_OPEN');
  if (issue.scope === 'GENERAL' && (automatic || !issue.allowSocial)) {
    throw new ApiError('Manual review and consent required.', 409, 'OUTREACH_NOT_APPROVED');
  }
  const policy = await outreachPolicy(issue);
  if (['FLAGS_OPEN', 'REVIEW_REQUIRED', 'TARGET_PENDING'].includes(policy)) {
    throw new ApiError('The report needs approval, support and cleared flags.', 409, 'OUTREACH_NOT_APPROVED');
  }
  if (automatic && await getSetting('socialPublishMode') !== 'AUTO') return post;
  if (policy !== 'LIVE' || !publisher.isConfigured(post.platform)) {
    const updated = await SocialPost.findOneAndUpdate(filter, {
      $set: { status: 'SIMULATED', lastError: policy !== 'LIVE' ? policy : 'CHANNEL_NOT_CONFIGURED' },
    }, { returnDocument: 'after' });
    return updated ?? SocialPost.findById(postId);
  }

  const winner = await SocialPost.findOneAndUpdate(filter, { $set: { status: 'POSTING' } }, { returnDocument: 'after' });
  if (!winner) return SocialPost.findById(postId);
  let result;
  try {
    result = await publisher.publish({ ...winner.toObject(), imageUrl: getImageUrl() });
  } catch (error) {
    const ambiguous = ['TimeoutError', 'AbortError', 'TypeError', 'SyntaxError'].includes(error.name);
    return SocialPost.findOneAndUpdate({ _id: postId, status: 'POSTING' }, {
      $set: { status: ambiguous ? 'UNCERTAIN' : 'FAILED', lastError: cleanError(error) },
    }, { returnDocument: 'after' });
  }

  const updated = await SocialPost.findOneAndUpdate({ _id: postId, status: 'POSTING' }, {
    $set: {
      status: result.queued ? 'SUBMITTED' : 'POSTED', externalId: result.externalId,
      externalUrl: result.externalUrl || '', lastError: '',
      ...(result.queued ? { checkAfter: new Date(Date.now() + 60_000) } : {}),
    },
  }, { returnDocument: 'after' });
  if (updated) return updated;
  // A rejection/takedown can win while the HTTP request is in flight.
  const current = await SocialPost.findById(postId);
  if (current?.status === 'TAKEN_DOWN') {
    const row = await SocialPost.findByIdAndUpdate(postId, { $set: {
      externalId: result.externalId, removalState: 'CHECK', wasQueued: !!result.queued,
    } }, { returnDocument: 'after' });
    return removeRemote(row.toObject());
  }
  return current;
}

// A successful queue operation is not evidence of publication. Query the
// original post id. A failed status query never creates a second post.
export async function reconcileSubmissions() {
  await SocialPost.updateMany({ status: 'POSTING', updatedAt: { $lte: new Date(Date.now() - 10 * 60_000) } },
    { $set: { status: 'UNCERTAIN', lastError: 'CHECK_DELIVERY' } });
  if (!env.enableLiveOutreach || !env.bufferApiKey || await getSetting('demoMode')) return 0;
  const due = new Date();
  let count = 0;
  for (let i = 0; i < 15; i++) {
    const post = await SocialPost.findOneAndUpdate({ status: 'SUBMITTED', checkAfter: { $lte: due } },
      { $set: { checkAfter: new Date(Date.now() + 5 * 60_000) } }, { sort: { checkAfter: 1 }, returnDocument: 'after' });
    if (!post) break;
    try {
      const result = await bufferPublisher.readStatus(post.externalId);
      if (result.queued) continue;
      await SocialPost.updateOne({ _id: post._id, status: 'SUBMITTED' }, {
        $set: result.failed ? { status: 'FAILED', lastError: 'BUFFER_DELIVERY_FAILED' }
          : { status: 'POSTED', externalUrl: result.externalUrl || '' },
        $unset: { checkAfter: 1 },
      });
      count++;
    } catch {
      // Preserve the scheduler's reference on transient failures.
    }
  }
  return count;
}

/**
 * Regenerate content (admin action).
 * Allowed for GENERATED/SIMULATED/FAILED; rejects POSTED/TAKEN_DOWN.
 */
export async function regeneratePost(postId, actorId) {
  const post = await SocialPost.findById(postId);
  if (!post) {
    throw new ApiError('Post not found', 404, 'POST_NOT_FOUND');
  }
  
  if (!['GENERATED', 'SIMULATED', 'FAILED'].includes(post.status)) {
    throw new ApiError(
      'Cannot regenerate posted or taken-down posts',
      409,
      'POST_NOT_REGENERATABLE',
    );
  }
  
  const issue = await Issue.findById(post.issueId).lean();
  if (!issue) {
    throw new ApiError('Issue not found', 404, 'ISSUE_NOT_FOUND');
  }
  if (!openStatuses.includes(issue.status)) throw new ApiError('This report is closed.', 409, 'ISSUE_NOT_OPEN');
  const authority = issue.authorityId
    ? await Authority.findById(issue.authorityId).lean()
    : null;

  const shareUrl = buildShareUrl(post.issueId, post.platform);
  
  // Try Gemini, fall back to template
  let generationSource = 'TEMPLATE';
  let content;
  
  if (!issue.isSample && !issue.outreachDemo && env.geminiApiKey && env.geminiModel) {
    const geminiResult = await generateWithGemini({ issue, authority, shareUrl, tier: post.tier });
    if (geminiResult.success && geminiResult.posts[post.platform]) {
      generationSource = 'GEMINI';
      content = geminiResult.posts[post.platform];
    }
  }
  
  if (!content) {
    content = generateContentForPlatform(post.platform, {
      issue,
      authority,
      shareUrl,
      tier: post.tier,
    });
  }
  
  const updated = await SocialPost.findOneAndUpdate(
    { _id: postId, status: { $in: ['GENERATED', 'SIMULATED', 'FAILED'] }, updatedAt: post.updatedAt },
    {
      $set: {
        ...content, manualReview: true,
        generationSource,
        status: 'GENERATED',
        externalId: null,
        externalUrl: null,
        lastError: '',
      },
    },
    { returnDocument: 'after' },
  );
  
  if (!updated) throw new ApiError('Post changed during editing', 409, 'POST_NOT_REGENERATABLE');
  await AuditLog.create({
    action: 'SOCIAL_POST_REGENERATED',
    actorId,
    issueId: post.issueId,
    tier: post.tier,
    meta: { platform: post.platform, generationSource },
  });
  
  return updated;
}

/**
 * Takedown (admin action).
 * Marks TAKEN_DOWN, calls publisher.remove() best-effort.
 */
async function removeRemote(post) {
  const publisher = getPublisher(post.platform);
  if (!env.enableLiveOutreach || !publisher || !post.externalId) return post;
  try {
    const { removed } = await publisher.remove(post);
    // Buffer can remove a queued post, but deleting a record for a post
    // already published via a scheduler may not remove the network copy.
    if (removed && (['TELEGRAM', 'REDDIT'].includes(post.platform) || post.wasQueued)) {
      return SocialPost.findOneAndUpdate({ _id: post._id, status: 'TAKEN_DOWN' },
        { $set: { removalState: 'CONFIRMED' } }, { returnDocument: 'after' });
    }
  } catch {
    // Keep CHECK visible until an administrator checks the remote network.
  }
  return post;
}

export async function takedownPost(postId, reason, actorId) {
  const post = await mongoose.connection.transaction(async session => {
    const current = await SocialPost.findById(postId).session(session);
    if (!current) throw new ApiError('Post not found', 404, 'POST_NOT_FOUND');
    if (current.status === 'TAKEN_DOWN') return current;
    current.removalState = ['SUBMITTED', 'POSTED', 'POSTING', 'UNCERTAIN'].includes(current.status) ? 'CHECK' : 'NONE';
    current.wasQueued = current.status === 'SUBMITTED';
    current.status = 'TAKEN_DOWN';
    current.takedownReason = reason;
    await current.save({ session });
    await AuditLog.create([{
      action: 'SOCIAL_POST_TAKEN_DOWN', actorId, issueId: current.issueId,
      meta: { tier: current.tier, platform: current.platform },
    }], { session });
    return current;
  });
  return post.removalState === 'CHECK' ? removeRemote(post.toObject()) : post;
}

export async function takedownIssuePosts(issueId, session) {
  await SocialPost.updateMany(
    { issueId, status: { $in: ['SUBMITTED', 'POSTED', 'POSTING', 'UNCERTAIN'] } },
    { $set: { removalState: 'CHECK' } }, { session },
  );
  await SocialPost.updateMany(
    { issueId, status: 'SUBMITTED' }, { $set: { wasQueued: true } }, { session },
  );
  await SocialPost.updateMany(
    { issueId, status: { $ne: 'TAKEN_DOWN' } },
    { $set: { status: 'TAKEN_DOWN', takedownReason: 'ISSUE_REJECTED' } },
    { session },
  );
}

export async function removeIssuePostsRemote(issueId) {
  if (!env.enableLiveOutreach) return;
  const posts = await SocialPost.find({
    issueId, status: 'TAKEN_DOWN', removalState: 'CHECK', externalId: { $nin: [null, ''] },
  }).lean();
  for (const post of posts) await removeRemote(post);
}

/**
 * Public API: get posts for an issue (non-TAKEN_DOWN only, tier ≥ 1).
 */
export async function getIssuePosts(issueId) {
  const issue = await Issue.findById(issueId).lean();
  if (!issue || issue.isSample || issue.status === 'REJECTED') {
    throw new ApiError('Issue not found', 404, 'ISSUE_NOT_FOUND');
  }
  if (issue.tier === 0 || (issue.scope === 'GENERAL' && !issue.allowSocial)) {
    return { posts: [], reachBySource: {} };
  }

  const posts = await SocialPost.find({
    issueId,
    status: 'POSTED',
  })
    .sort({ tier: -1, platform: 1 })
    .select('platform tier status generationSource captionEn captionHi titleEn titleHi externalUrl shareClicks')
    .lean();

  return {
    posts,
    reachBySource: issue.reachBySource || {},
  };
}

/**
 * Public API: trending issues (tier ≥ 1, not REJECTED/CLOSED).
 * Sort: tier desc, total reach desc, supporterCount desc.
 */
export async function getTrending({ page = 1, limit = 20, category, city, lang } = {}) {
  const andClauses = [{ explosionTriggered: true, issueType: { $ne: 'POOL_FUNDS' } }];
  andClauses.push({ $or: [{ scope: { $ne: 'GENERAL' } }, { allowSocial: true }] });
  const langClause = lang ? buildIssueLanguageFilter(lang) : null;
  if (langClause) andClauses.push(langClause);

  const filter = {
    $and: andClauses,
    isSample: { $ne: true },
    status: { $nin: ['REJECTED', 'CLOSED'] },
  };

  if (category) filter.category = normalizeIssueCategory(category);
  if (city) {
    const escapedCity = city.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    andClauses.push({
      $or: [
        { 'location.city': new RegExp(escapedCity, 'i') },
        { 'location.cityHi': new RegExp(escapedCity, 'i') },
      ],
    });
  }

  // Calculate total reach for sorting
  const aggregation = [
    { $match: filter },
    {
      $addFields: {
        totalReach: {
          $add: [
            { $ifNull: ['$reachBySource.x', 0] },
            { $ifNull: ['$reachBySource.fb', 0] },
            { $ifNull: ['$reachBySource.ig', 0] },
            { $ifNull: ['$reachBySource.rd', 0] },
            { $ifNull: ['$reachBySource.tg', 0] },
            { $ifNull: ['$reachBySource.wa', 0] },
            { $ifNull: ['$reachBySource.direct', 0] },
          ],
        },
      },
    },
    { $sort: { tier: -1, totalReach: -1, supporterCount: -1, _id: -1 } },
    { $unset: ['campaignDueAt', 'campaignPreparedAt', 'generalKey', 'reporterId'] },
    { $skip: (page - 1) * limit },
    { $limit: limit },
  ];

  const [issues, totalCount] = await Promise.all([
    Issue.aggregate(aggregation),
    Issue.countDocuments(filter),
  ]);

  return {
    issues: lang ? issues.map((iss) => localizeIssue(iss, lang)) : issues,
    pagination: {
      page,
      limit,
      total: totalCount,
      totalPages: Math.max(1, Math.ceil(totalCount / limit)),
    },
  };
}

/**
 * Admin API: list posts with filters.
 */
export async function listPosts({ page = 1, limit = 20, status, platform, issueId, tier } = {}) {
  const filter = {};
  if (status) filter.status = status;
  if (platform) filter.platform = platform;
  if (issueId) filter.issueId = new mongoose.Types.ObjectId(issueId);
  if (tier) filter.tier = tier;

  const [posts, total, socialPublishMode, demo] = await Promise.all([
    SocialPost.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate('issueId', 'title status explosionTriggered supporterCount thresholdTarget scope allowSocial outreachDemo tier fundPaise')
      .lean(),
    SocialPost.countDocuments(filter),
    getSetting('socialPublishMode').catch(() => 'REVIEW'),
    getSetting('demoMode'),
  ]);
  const issueIds = posts.flatMap(p => p.issueId ? [p.issueId._id] : []);
  const flagged = new Set((await IssueFlag.distinct('issueId', { issueId: { $in: issueIds }, dismissed: false })).map(String));
  const configured = publisherReadiness();
  return {
    posts: posts.map(post => ({
      ...post,
      configured: !!configured[post.platform],
      policy: evaluateOutreach(post.issueId, { flagged: flagged.has(String(post.issueId?._id)), demo }),
    })),
    pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    socialPublishMode,
  };
}

/**
 * Public click tracking (IP rate-limited in controller).
 */
export async function incrementShareClick(postId) {
  const post = await SocialPost.findById(postId);
  if (!post) {
    throw new ApiError('Post not found', 404, 'POST_NOT_FOUND');
  }
  
  if (post.status === 'TAKEN_DOWN') {
    throw new ApiError('Post has been taken down', 410, 'POST_TAKEN_DOWN');
  }
  
  if (post.status !== 'POSTED') throw new ApiError('Post not found', 404, 'POST_NOT_FOUND');
  const updated = await SocialPost.findOneAndUpdate(
    { _id: postId, status: 'POSTED' },
    { $inc: { shareClicks: 1 } },
    { returnDocument: 'after' },
  ).select('shareClicks');
  
  if (!updated) throw new ApiError('Post not found', 404, 'POST_NOT_FOUND');
  return { shareClicks: updated.shareClicks };
}

/**
 * Admin settings toggle.
 */
export async function updatePublishMode(mode, actorId) {
  if (!['AUTO', 'REVIEW'].includes(mode)) {
    throw new ApiError('Invalid publish mode', 400, 'VALIDATION_ERROR');
  }
  
  const Settings = mongoose.model('Settings');
  await Settings.updateOne(
    { key: 'socialPublishMode' },
    { $set: { value: mode } },
  );
  
  await AuditLog.create({
    action: 'SOCIAL_PUBLISH_MODE_CHANGED',
    actorId,
    meta: { mode },
  });
  
  return { socialPublishMode: mode };
}
