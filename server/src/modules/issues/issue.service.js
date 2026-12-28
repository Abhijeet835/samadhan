import mongoose from 'mongoose';
import { createHash } from 'node:crypto';
import { env } from '../../config/env.js';
import { requireOwnedImages } from '../uploads/uploads.service.js';
import IssueArea from './issueArea.model.js';
import { generalKey } from './generalIssue.service.js';
import { assertNoPrivateDetails } from '../../utils/privateDetails.js';

import Issue, {
  ISSUE_CATEGORIES,
  buildIssueLanguageFilter,
  hasDevanagari,
  localizeIssue,
  normalizeIssueCategory,
} from './issue.model.js';
import IssueSupport from './issueSupport.model.js';
import IssueUpdate from './issueUpdate.model.js';
import IssueFlag from '../admin/issueFlag.model.js';
import User from '../users/user.model.js';
import WalletTxn from '../wallet/walletTxn.model.js';
import {
  chargeWallet,
  getImportanceThresholds,
  getSetting,
} from '../wallet/wallet.service.js';
import { claimSupportTarget, processCampaign } from '../tiers/campaign.service.js';
import { cancelOpenDispatchForIssue, getEscalationSummary } from '../dispatch/dispatch.service.js';
import { removeIssuePostsRemote, takedownIssuePosts } from '../social/social.service.js';
import { notifyUsers } from '../notifications/notification.service.js';
import { normalizeRole } from '../../utils/jwt.util.js';
import { INDIA_STATES_AND_UTS, normalizeIndianState } from '../../constants/indiaLocations.js';
import { assertNoContactInfo } from '../../utils/contactGuard.util.js';
import { snapshot, writeAudit } from '../../utils/audit.util.js';
import { ApiError } from '../../utils/apiResponse.js';

/**
 * Allowed lifecycle transitions. Status and tier are separate fields; every
 * change goes through transitionIssue and writes an issueUpdates timeline row.
 */
const ALLOWED_TRANSITIONS = Object.freeze({
  ACTIVE: ['ACKNOWLEDGED', 'IN_PROGRESS', 'RESOLVED', 'REJECTED'],
  ACKNOWLEDGED: ['IN_PROGRESS', 'RESOLVED', 'REJECTED'],
  IN_PROGRESS: ['RESOLVED', 'REJECTED'],
  RESOLVED: ['CLOSED', 'ACTIVE'],
  CLOSED: [],
  REJECTED: [],
});

const ADMIN_ONLY = ['ACKNOWLEDGED', 'IN_PROGRESS', 'REJECTED', 'CLOSED'];
const SUPPORTABLE_STATUSES = ['ACTIVE', 'ACKNOWLEDGED', 'IN_PROGRESS'];

// Phase 8B: reuse the single state machine for admin UI (no duplicated rules).
export function getAllowedTransitions(status) {
  return [...(ALLOWED_TRANSITIONS[status] ?? [])];
}

// Phase 8B B8: community flags NEVER auto-hide issues (money is involved).
// Legacy examples remain available for admins and the original owner.
const realReports = { isSample: { $ne: true } };

export async function flagIssue({ userId, issueId, reason, comment }) {
  const issue = await Issue.findOne({ _id: issueId, ...realReports });
  if (!issue) throw new ApiError('Issue not found.', 404, 'ISSUE_NOT_FOUND');
  if (['CLOSED', 'REJECTED'].includes(issue.status)) throw new ApiError('Cannot flag a terminal issue.', 409, 'ISSUE_NOT_OPEN');
  if (String(issue.reporterId) === String(userId)) throw new ApiError('You cannot flag your own issue.', 409, 'CANNOT_FLAG_OWN_ISSUE');
  try {
    await IssueFlag.create({ issueId, userId, reason, comment });
  } catch (error) {
    if (error?.code === 11000) throw new ApiError('You have already flagged this issue.', 409, 'ALREADY_FLAGGED');
    throw error;
  }
  const flagCount = await IssueFlag.countDocuments({ issueId, dismissed: false });
  return { flagCount };
}

// Reports that fall inside the configured radius share at least one grid
// cell. Updating those short-lived guards before the geo query serializes
// simultaneous submissions without locking unrelated categories or cities.
function areaKeys(category, [lng, lat], radiusM) {
  const step = radiusM / 110_000;
  const x = Math.floor(lng * Math.cos(40 * Math.PI / 180) / step);
  const y = Math.floor(lat / step);
  return [`${category}:${x}:${y}`, `${category}:${x + 1}:${y}`,
    `${category}:${x}:${y + 1}`, `${category}:${x + 1}:${y + 1}`].sort();
}

async function checkSimilar({ category, coordinates, key, radiusM, days, reporterId, session, keys }) {
  await IssueArea.updateMany({ _id: { $in: keys } }, { $inc: { revision: 1 } }, { session });
  const cutoff = new Date(Date.now() - days * 86400_000);
  const duplicate = await Issue.findOne({
    ...realReports, category, status: { $in: SUPPORTABLE_STATUSES }, createdAt: { $gte: cutoff },
    ...(key ? { generalKey: key } : { location: { $geoWithin: { $centerSphere: [coordinates, radiusM / 6371000] } } }),
  }).sort({ supporterCount: -1, createdAt: -1 }).session(session).lean();
  if (!duplicate) return;

  const support = await IssueSupport.exists({ issueId: duplicate._id, userId: reporterId }).session(session);
  let distanceM;
  if (!key) {
    const [lng, lat] = duplicate.location.coordinates;
    const dx = (lng - coordinates[0]) * Math.cos(lat * Math.PI / 180);
    distanceM = Math.round(Math.hypot(dx, lat - coordinates[1]) * 111195);
  }
  const existingIssue = {
    _id: duplicate._id, title: duplicate.title, titleHi: duplicate.titleHi,
    category: duplicate.category, status: duplicate.status, supporterCount: duplicate.supporterCount,
    photos: duplicate.photos?.slice(0, 1), distanceM, scope: duplicate.scope || 'LOCAL', topic: duplicate.topic,
    createdAt: duplicate.createdAt, hasSupported: !!support,
    isReporter: String(duplicate.reporterId) === String(reporterId),
    canSupport: !support && duplicate.issueType !== 'POOL_FUNDS',
  };
  throw new ApiError('A similar report already exists.', 409, 'DUPLICATE_FOUND', { existingIssue });
}

function keyConflict() {
  return new ApiError('This request key has already been used.', 409, 'IDEMPOTENCY_KEY_CONFLICT');
}

async function replayReport(requestKey, reporterId, requestHash) {
  const row = await IssueSupport.findOne({ requestKey }).select('+requestHash').lean();
  if (!row) return null;
  if (!row.isReporter || String(row.userId) !== String(reporterId) || row.requestHash !== requestHash) throw keyConflict();
  const issue = await Issue.findById(row.issueId).lean();
  if (!issue) throw keyConflict();
  return { issue, idempotent: true };
}

export async function createIssue({ reporterId, data }) {
  const { idempotencyKey: requestKey, force, language, issueLang, ...fields } = data;
  const requestHash = createHash('sha256').update(JSON.stringify({ language, issueLang, ...fields })).digest('hex');
  const replay = await replayReport(requestKey, reporterId, requestHash);
  if (replay) return replay;

  const demo = await getSetting('demoMode');
  const [disabled, thresholds, radiusM, days, reporter] = await Promise.all([
    getSetting('disabledIssueCategories'), getImportanceThresholds(demo), getSetting('duplicateRadiusM'),
    getSetting('duplicateDays'), User.findById(reporterId).select('role').lean(),
  ]);
  if (disabled.includes(fields.category)) {
    throw new ApiError('This category is currently disabled.', 400, 'CATEGORY_DISABLED');
  }
  assertNoContactInfo({ ...fields, ...fields.location });
  await requireOwnedImages(reporterId, fields.photos);
  const isGeneral = fields.scope === 'GENERAL';
  if (isGeneral) assertNoPrivateDetails(fields.topic, fields.desiredOutcome, fields.title, fields.titleHi, fields.description, fields.descriptionHi);
  const coordinates = fields.location?.coordinates;
  const key = isGeneral ? generalKey(fields) : null;
  const keys = key ? ['general:' + key] : areaKeys(fields.category, coordinates, radiusM);
  if (!force) {
    await IssueArea.bulkWrite(keys.map((_id) => ({
      updateOne: { filter: { _id }, update: { $setOnInsert: { revision: 0 } }, upsert: true },
    })));
  }

  let result;
  try {
    result = await mongoose.connection.transaction(async (session) => {
      if (!force) {
        await checkSimilar({ category: fields.category, coordinates, key, radiusM, days, reporterId, session, keys });
      }
      const [issue] = await Issue.create([{
        ...fields, reporterId, outreachDemo: Boolean(demo || env.nodeEnv === 'preview'), supporterCount: 1, thresholdTarget: thresholds[fields.importance],
        issueLang: hasDevanagari(fields.title) || language === 'hi' || issueLang === 'hi' ? 'hi' : 'en',
        ...(isGeneral ? { generalKey: key } : { location: { type: 'Point', coordinates, ...pickAddress(fields.location) } }),
      }], { session });
      await IssueSupport.create([{
        issueId: issue._id, userId: reporterId, amountPaise: 0, isReporter: true, requestKey, requestHash,
      }], { session });
      await IssueUpdate.create([{
        issueId: issue._id, fromStatus: null, toStatus: 'ACTIVE',
        actorId: reporterId, actorRole: normalizeRole(reporter.role),
      }], { session });
      const claimed = await claimSupportTarget(issue, session);
      return { issue: (claimed || issue).toObject(), claimed: !!claimed };
    });
  } catch (error) {
    if (error.code === 11000 || error.code === 'DUPLICATE_FOUND') {
      const winner = await replayReport(requestKey, reporterId, requestHash);
      if (winner) return winner;
    }
    throw error;
  }
  if (result.claimed) void processCampaign(result.issue._id);
  delete result.issue.generalKey;
  return { issue: result.issue, idempotent: false };
}

function pickAddress(location) {
  const { country = 'India', address, addressHi, city, cityHi, state, pincode } = location;
  return {
    country,
    address,
    ...(addressHi ? { addressHi } : {}),
    city,
    ...(cityHi ? { cityHi } : {}),
    state: normalizeIndianState(state),
    pincode,
  };
}

function supportResult(issue, support, claimed, idempotent) {
  return {
    support: { isReporter: support.isReporter, amountPaise: support.amountPaise, createdAt: support.createdAt },
    issue: { supporterCount: issue.supporterCount, explosionTriggered: !!issue.explosionTriggered },
    idempotent, tierUnlocked: claimed ? [1] : [], explosionTriggered: !!claimed,
  };
}

async function replaySupport(requestKey, userId, issueId) {
  const row = await IssueSupport.findOne({ requestKey }).lean();
  if (!row) return null;
  if (row.isReporter || String(row.userId) !== String(userId) || String(row.issueId) !== String(issueId)) throw keyConflict();
  const issue = await Issue.findById(issueId).select('supporterCount explosionTriggered').lean();
  if (!issue) throw keyConflict();
  return supportResult(issue, row, false, true);
}

// One account gets one vote, including the reporter. No ledger or
// wallet is involved. The vote, counter, and threshold claim commit together.
export async function supportIssue({ issueId, userId, idempotencyKey: requestKey }) {
  const replay = await replaySupport(requestKey, userId, issueId);
  if (replay) return replay;
  let result;
  try {
    result = await mongoose.connection.transaction(async (session) => {
      const issue = await Issue.findOneAndUpdate({
        _id: issueId, ...realReports, status: { $in: SUPPORTABLE_STATUSES }, issueType: { $ne: 'POOL_FUNDS' },
        reporterId: { $ne: userId },
      }, { $inc: { supporterCount: 1 } }, { session, returnDocument: 'after' });
      if (!issue) {
        const current = await Issue.findOne({ _id: issueId, ...realReports }).select('status reporterId').session(session);
        if (!current) throw new ApiError('Issue not found.', 404, 'ISSUE_NOT_FOUND');
        if (SUPPORTABLE_STATUSES.includes(current.status) && String(current.reporterId) === String(userId)) {
          throw new ApiError('Your report already counts as support.', 409, 'ALREADY_SUPPORTED');
        }
        throw new ApiError('This report cannot be supported.', 409, 'ISSUE_NOT_SUPPORTABLE');
      }
      const [support] = await IssueSupport.create([{
        issueId, userId, requestKey, amountPaise: 0, isReporter: false,
      }], { session });
      const claimed = await claimSupportTarget(issue, session);
      return supportResult(claimed || issue, support, claimed, false);
    });
  } catch (error) {
    if (error.code === 11000) {
      const winner = await replaySupport(requestKey, userId, issueId);
      if (winner) return winner;
      throw new ApiError('You already supported this report.', 409, 'ALREADY_SUPPORTED');
    }
    throw error;
  }
  if (result.explosionTriggered) void processCampaign(issueId);
  return result;
}

function escRegex(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Public feed with filters (category, status, issueType, importance, state, city,
 * resolvedOnly, thresholdReached, q) and sorting. REJECTED spam never appears.
 */
export async function listIssues(query) {
  const {
    page = 1,
    limit = 12,
    category,
    status,
    issueType,
    importance,
    state,
    city,
    resolvedOnly,
    thresholdReached,
    lang,
    q,
    sort = 'latest',
  } = query;

  const filter = { ...realReports, status: { $ne: 'REJECTED' } };
  const andClauses = [];
  if (query.scope) filter.scope = query.scope === 'GENERAL' ? 'GENERAL' : { $ne: 'GENERAL' };
  if (category) filter.category = normalizeIssueCategory(category);
  if (status && status !== 'REJECTED') filter.status = status;
  if (issueType) filter.issueType = issueType;
  if (importance) filter.importance = importance;
  if (state) filter['location.state'] = new RegExp(`^${escRegex(normalizeIndianState(state))}$`, 'i');
  if (city) {
    const cityRx = new RegExp(escRegex(city), 'i');
    andClauses.push({ $or: [{ 'location.city': cityRx }, { 'location.cityHi': cityRx }] });
  }
  if (resolvedOnly === 'true') filter.status = { $in: ['RESOLVED', 'CLOSED'] };
  else if (resolvedOnly === 'false') filter.status = { $in: ['ACTIVE', 'ACKNOWLEDGED', 'IN_PROGRESS'] };
  if (thresholdReached === 'true') filter.explosionTriggered = true;
  else if (thresholdReached === 'false') filter.explosionTriggered = { $ne: true };

  const langClause = lang ? buildIssueLanguageFilter(lang) : null;
  if (langClause) andClauses.push(langClause);

  if (q?.trim()) {
    const rx = new RegExp(escRegex(q.trim()), 'i');
    andClauses.push({
      $or: [
        { title: rx },
        { titleHi: rx },
        { topic: rx },
        { desiredOutcome: rx },
        { description: rx },
        { descriptionHi: rx },
        { 'location.city': rx },
        { 'location.cityHi': rx },
        { 'location.address': rx },
        { 'location.addressHi': rx },
        { 'location.state': rx },
        { 'resolution.organizationName': rx },
        { 'resolution.organizationNameHi': rx },
      ],
    });
  }

  if (andClauses.length) filter.$and = andClauses;

  const sortMap = {
    latest: { createdAt: -1 },
    fund: { fundPaise: -1, createdAt: -1 },
    supporters: { supporterCount: -1, createdAt: -1 },
  };

  // Examples are opt-in reading material. They never contribute to results or pagination.
  const includeExamples = query.includeExamples === 'true' && page === 1 && query.scope !== 'LOCAL'
    && !q && !state && !city && !status && !resolvedOnly && !thresholdReached && !importance && !issueType;
  const [issues, total, examples] = await Promise.all([
    Issue.find(filter)
      .sort({ ...(sortMap[sort] ?? sortMap.latest), _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .select('-reporterId -fundUtilization -reachBySource -__v')
      .lean(),
    Issue.countDocuments(filter),
    includeExamples ? Issue.find({
      isSample: true, scope: 'GENERAL', status: 'ACTIVE', outreachDemo: true, allowSocial: false,
      exampleKey: { $type: 'string', $ne: '' }, ...(category ? { category: filter.category } : {}),
    }).sort({ _id: 1 }).limit(4)
      .select('-_id title titleHi category description descriptionHi desiredOutcome desiredOutcomeHi').lean() : [],
  ]);

  return {
    ...(query.includeExamples === 'true' && { examples }),
    issues: lang ? issues.map((iss) => localizeIssue(iss, lang)) : issues,
    pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
  };
}

const MAP_OPEN_STATUSES = ['ACTIVE', 'ACKNOWLEDGED', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'];

function cloudinaryThumb(url) {
  if (typeof url === 'string' && url.includes('res.cloudinary.com') && url.includes('/upload/')) {
    return url.replace('/upload/', '/upload/c_fill,w_240,h_160,q_auto,f_auto/');
  }
  return url;
}

/**
 * Phase 8A map view: a bounded, public, PII-free projection of existing issues.
 * REJECTED never returned. Optional bbox via $geoWithin Polygon (SW→SE→NE→NW→SW).
 */
export async function getIssuesMap({ west, south, east, north, category, status, minTier = 0, limit = 200, lang }) {
  const hasBbox = [west, south, east, north].some((v) => v !== undefined);
  if (hasBbox) {
    if ([west, south, east, north].some((v) => v === undefined)) {
      throw new ApiError('Provide all four bbox edges or none.', 400, 'BBOX_INVALID');
    }
    if (west < -180 || east > 180 || south < -90 || north > 90 || west >= east || south >= north) {
      throw new ApiError('Invalid bbox ranges.', 400, 'BBOX_INVALID');
    }
    if (east - west > 40 || north - south > 40) {
      throw new ApiError('Bounding box too large — zoom in.', 400, 'BBOX_TOO_LARGE');
    }
  }

  const statuses = status
    ? status.split(',').map((s) => s.trim()).filter((s) => MAP_OPEN_STATUSES.includes(s))
    : ['ACTIVE', 'ACKNOWLEDGED', 'IN_PROGRESS'];
  const filter = { ...realReports, scope: { $ne: 'GENERAL' }, status: { $in: statuses.length ? statuses : ['ACTIVE', 'ACKNOWLEDGED', 'IN_PROGRESS'] } };
  if (category) filter.category = category;
  if (Number(minTier) > 0) filter.explosionTriggered = true;
  if (Number(minTier) > 1) filter.tier = { $gte: Number(minTier) };
  const langClause = lang ? buildIssueLanguageFilter(lang) : null;
  if (langClause) filter.$and = [langClause];
  if (hasBbox) {
    filter.location = {
      $geoWithin: {
        $geometry: {
          type: 'Polygon',
          coordinates: [[[west, south], [east, south], [east, north], [west, north], [west, south]]],
        },
      },
    };
  }

  const cappedLimit = Math.min(Number(limit) || 200, 300);
  const docs = await Issue.find(filter)
    .sort({ tier: -1, supporterCount: -1, _id: -1 })
    .limit(cappedLimit + 1)
    .select('_id title titleHi category issueType status tier explosionTriggered fundPaise supporterCount location.coordinates location.city location.cityHi photos')
    .lean();

  const truncated = docs.length > cappedLimit;
  const items = docs.slice(0, cappedLimit).map((raw) => {
    const d = lang ? localizeIssue(raw, lang) : raw;
    return {
      _id: d._id,
      title: d.title,
      titleHi: d.titleHi,
      category: d.category,
      issueType: d.issueType || 'SOCIAL_EXPLOSION',
      status: d.status,
      tier: d.tier,
      explosionTriggered: !!d.explosionTriggered,
      fundPaise: d.fundPaise,
      supporterCount: d.supporterCount,
      coordinates: d.location?.coordinates,
      city: d.location?.city ?? '',
      cityHi: d.location?.cityHi,
      photo: d.photos?.[0] ? cloudinaryThumb(d.photos[0]) : null,
    };
  });
  return { items, count: items.length, truncated };
}

/**
 * Issue detail with timeline and viewer context. REJECTED issues are only
 * visible to their reporter and admins.
 */
export async function getIssueDetail(issueId, viewer) {
  const issue = await Issue.findById(issueId).populate('reporterId', 'name role').lean();
  if (!issue) {
    throw new ApiError('Issue not found.', 404, 'ISSUE_NOT_FOUND');
  }

  const isAdmin = viewer?.role === 'ADMIN';
  if ((issue.isSample || issue.status === 'REJECTED') && !isAdmin && String(issue.reporterId?._id ?? issue.reporterId) !== String(viewer?.userId)) {
    throw new ApiError('Issue not found.', 404, 'ISSUE_NOT_FOUND');
  }

  const [updates, viewerSupport] = await Promise.all([
    IssueUpdate.find({ issueId })
      .sort({ createdAt: 1, _id: 1 })
      .populate('actorId', 'name')
      .populate('authorityId', 'nameEn')
      .lean(),
    viewer
      ? IssueSupport.findOne({ issueId, userId: viewer.userId }).lean()
      : Promise.resolve(null),
  ]);

  Issue.updateOne({ _id: issueId }, { $inc: { viewsCount: 1 } }).exec().catch(() => {});

  const reporterId = String(issue.reporterId?._id ?? issue.reporterId);
  const windowDays = await getSetting('autoCloseDays');
  const escalation = await getEscalationSummary(issueId);
  const isPool = issue.issueType === 'POOL_FUNDS';
  const canSupport = !!viewer && !issue.isSample && !isPool && !viewerSupport && SUPPORTABLE_STATUSES.includes(issue.status);
  if (!isAdmin) {
    if (issue.scope === 'GENERAL') delete issue.reporterId;
    else if (issue.reporterId) issue.reporterId = { name: toDisplayName(issue.reporterId.name) };
    for (const row of updates) {
      if (issue.scope === 'GENERAL') delete row.actorId;
      else if (row.actorId) row.actorId = { name: toDisplayName(row.actorId.name) };
      delete row.idempotencyKey;
    }
  }
  return {
    issue,
    updates,
    escalation,
    viewer: {
      isAuthenticated: !!viewer,
      isReporter: viewer ? reporterId === String(viewer.userId) : false,
      isAdmin,
      hasSupported: !!viewerSupport,
      autoCloseDays: windowDays,
      canSupport,
      canEscalate: !issue.isSample && issue.scope === 'GENERAL' && !!viewer && reporterId === String(viewer.userId) &&
        !issue.reviewRequestedAt && SUPPORTABLE_STATUSES.includes(issue.status),
      canReopen:
        issue.status === 'RESOLVED' &&
        reporterId === String(viewer?.userId) &&
        issue.resolvedAt &&
        Date.now() - new Date(issue.resolvedAt).getTime() <= windowDays * 24 * 60 * 60 * 1000,
    },
  };
}

/**
 * The ONLY way issue status may change. Validates the lifecycle table and the
 * actor's permissions, updates atomically against the expected current status
 * and appends a timeline row — inside one transaction.
 *
 * @param {string} issueId
 * @param {string} newStatus
 * @param {{ userId: string, role: string }} actor
 * @param {string} note
 */
export async function transitionIssue(issueId, newStatus, actor, note = '', resolution = null) {
  const windowDays = await getSetting('autoCloseDays');
  const session = await mongoose.startSession();
  let result;
  let fromStatus;
  let timelineRowId;
  try {
    await session.withTransaction(async () => {
      const issue = await Issue.findById(issueId).session(session);
      if (!issue) {
        throw new ApiError('Issue not found.', 404, 'ISSUE_NOT_FOUND');
      }

      if (issue.exampleKey) throw new ApiError('Examples are read-only.', 409, 'READ_ONLY_EXAMPLE');
      validateTransition(issue, newStatus, actor, windowDays);
      note = note.trim();
      if (newStatus === 'REJECTED' && note.length < 10) {
        throw new ApiError('Explain the rejection in at least 10 characters.', 400, 'VALIDATION_ERROR');
      }
      assertNoContactInfo({ note });
      if (issue.scope === 'GENERAL') assertNoPrivateDetails(note, resolution?.organizationName, resolution?.departmentOrLead, resolution?.resolutionDetails, resolution?.impactSummary);

      const set = { status: newStatus };
      if ((issue.explosionTriggered || issue.reviewRequestedAt) && ['ACKNOWLEDGED', 'IN_PROGRESS'].includes(newStatus)) set.campaignDueAt = new Date();
      if (newStatus === 'RESOLVED') {
        set.resolvedAt = new Date();
        if (resolution) set.resolution = { ...resolution, resolvedAt: set.resolvedAt };
      }
      if (newStatus === 'REJECTED') {
        // Spam rejection refunds every contribution atomically and zeroes the fund.
        const supports = await IssueSupport.find({ issueId, amountPaise: { $gt: 0 } }).session(session);
        for (const support of supports) {
          await chargeWallet({
            userId: support.userId,
            type: 'REFUND',
            amountPaise: support.amountPaise,
            issueId,
            idempotencyKey: `REFUND:${support._id}`,
            session,
          });
        }
        set.rejectedReason = note || '';
        set.fundPaise = 0;
        // Cancel any pending/failed dispatch rows; refunds are untouched.
        await cancelOpenDispatchForIssue(issueId, session);
        // Social posts come down atomically with the rejection.
        await takedownIssuePosts(issueId, session);
      }

      // Conditional on the current status so concurrent transitions cannot
      // both win.
      const updated = await Issue.findOneAndUpdate(
        { _id: issueId, status: issue.status },
        { $set: set, ...(newStatus === 'ACTIVE' ? { $unset: { resolution: 1, resolvedAt: 1 } } : {}) },
        { returnDocument: 'after', session, runValidators: true },
      );
      if (!updated) {
        throw new ApiError('Issue status changed concurrently. Please refresh.', 409, 'INVALID_TRANSITION');
      }

      const [timelineRow] = await IssueUpdate.create(
        [
          {
            issueId,
            kind: resolution ? 'RESOLUTION_RECORDED' : 'STATUS',
            fromStatus: issue.status,
            toStatus: newStatus,
            actorId: actor.userId,
            actorRole: actor.role,
            note,
          },
        ],
        { session },
      );
      if (actor.role === 'ADMIN') {
        await writeAudit({
          actor, action: 'ISSUE_TRANSITION', entity: 'issue', entityId: issueId,
          before: snapshot('issue', issue), after: snapshot('issue', updated), session,
        });
      }
      fromStatus = issue.status;
      timelineRowId = timelineRow._id;

      result = updated;
    });
  } finally {
    await session.endSession();
  }

  if ((result?.explosionTriggered || result?.reviewRequestedAt) && ['ACKNOWLEDGED', 'IN_PROGRESS'].includes(result.status)) {
    void processCampaign(issueId);
  }
  // Best-effort remote deletes AFTER commit — never block refunds.
  if (result?.status === 'REJECTED') {
    void removeIssuePostsRemote(issueId).catch((error) => {
      console.warn('[issues] Post-rejection remote removal failed:', error.message);
    });
  }

  // Phase 8A: notify payers AFTER commit — failure-isolated, never blocks.
  void notifyTransition(issueId, result, newStatus, fromStatus, actor, note, timelineRowId).catch((error) => {
    console.warn('[issues] transition notification failed:', error.message);
  });

  return result;
}

async function notifyTransition(issueId, issue, newStatus, fromStatus, actor, note, timelineRowId) {
  if (!issue) return;
  const supporterIds = await IssueSupport.find({ issueId }).distinct('userId');
  const title = String(issue.title ?? '').slice(0, 120);
  if (newStatus === 'REJECTED') {
    const refunds = await WalletTxn.find({ issueId, type: 'REFUND' }).lean();
    if (!refunds.length) {
      return notifyUsers({
        userIds: [issue.reporterId, ...supporterIds], type: 'ISSUE_REJECTED',
        payload: { issueId: String(issueId), title, note: String(note ?? '').slice(0, 200) },
        dedupeKey: `rejected:${issueId}`,
      });
    }
    const byUser = new Map(refunds.map((r) => [String(r.userId), r.amountPaise]));
    const payers = [...new Set([String(issue.reporterId), ...supporterIds.map(String)])];
    for (const uid of payers) {
      await notifyUsers({
        userIds: [uid],
        type: 'ISSUE_REJECTED',
        payload: { issueId: String(issueId), title, refundPaise: byUser.get(uid) ?? 0, note: String(note ?? '').slice(0, 200) },
        dedupeKey: `rejected:${issueId}:${uid}`,
      });
    }
    return;
  }
  const audience = [...new Set([String(issue.reporterId), ...supporterIds.map(String)])].filter(
    (id) => id !== String(actor.userId),
  );
  await notifyUsers({
    userIds: audience,
    type: 'ISSUE_STATUS_CHANGED',
    payload: { issueId: String(issueId), title, fromStatus, toStatus: newStatus, actorRole: actor.role },
    dedupeKey: `status:${timelineRowId}`,
  });
}

function validateTransition(issue, newStatus, actor, windowDays) {
  const windowMs = windowDays * 24 * 60 * 60 * 1000;

  // SYSTEM (cron) may ONLY auto-close RESOLVED issues after the window.
  if (actor.role === 'SYSTEM') {
    if (issue.status !== 'RESOLVED' || newStatus !== 'CLOSED') {
      throw new ApiError('SYSTEM may only auto-close resolved issues.', 403, 'FORBIDDEN');
    }
    const resolvedAt = issue.resolvedAt ? new Date(issue.resolvedAt).getTime() : null;
    if (!resolvedAt || Date.now() - resolvedAt <= windowMs) {
      throw new ApiError('Auto-close window has not elapsed yet.', 409, 'INVALID_TRANSITION');
    }
    return;
  }

  const allowed = ALLOWED_TRANSITIONS[issue.status] ?? [];
  if (!allowed.includes(newStatus)) {
    throw new ApiError(
      `Transition ${issue.status} → ${newStatus} is not allowed.`,
      409,
      'INVALID_TRANSITION',
    );
  }

  const isAdmin = actor.role === 'ADMIN';
  const isReporter = String(issue.reporterId) === String(actor.userId);

  if (newStatus === 'ACTIVE') {
    // Reopen: reporter only, within the settings-driven window of resolution.
    if (!isReporter) {
      throw new ApiError('Only the reporter can reopen a resolved issue.', 403, 'FORBIDDEN');
    }
    const resolvedAt = issue.resolvedAt ? new Date(issue.resolvedAt).getTime() : null;
    if (!resolvedAt || Date.now() - resolvedAt > windowMs) {
      throw new ApiError(`A resolved issue can only be reopened within ${windowDays} days.`, 409, 'REOPEN_WINDOW_EXPIRED');
    }
    return;
  }

  if (ADMIN_ONLY.includes(newStatus) && !isAdmin) {
    throw new ApiError(`Only admins can set status ${newStatus}.`, 403, 'FORBIDDEN');
  }

  if (newStatus === 'RESOLVED' && !isAdmin && !isReporter) {
    throw new ApiError('Only the reporter or an admin can mark this issue resolved.', 403, 'FORBIDDEN');
  }
}

/**
 * Privacy-safe supporter list: "FirstName L." only — never email or phone.
 * REJECTED issues follow the same visibility rule as the detail endpoint.
 */
export async function listSupporters(issueId, viewer, { page = 1, limit = 20 } = {}) {
  const issue = await Issue.findById(issueId).select('status reporterId isSample scope').lean();
  if (!issue) {
    throw new ApiError('Issue not found.', 404, 'ISSUE_NOT_FOUND');
  }
  const isAdmin = viewer?.role === 'ADMIN';
  const isReporter = String(issue.reporterId) === String(viewer?.userId);
  if ((issue.isSample || issue.status === 'REJECTED') && !isAdmin && !isReporter) {
    throw new ApiError('Issue not found.', 404, 'ISSUE_NOT_FOUND');
  }

  if (issue.scope === 'GENERAL' && !isAdmin) {
    return { supporters: [], private: true, pagination: { page, limit, total: 0, totalPages: 1 } };
  }
  const filter = { issueId };
  const [supports, total] = await Promise.all([
    IssueSupport.find(filter)
      .sort({ createdAt: 1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate('userId', 'name')
      .lean(),
    IssueSupport.countDocuments(filter),
  ]);

  return {
    supporters: supports.map((support) => ({
      displayName: toDisplayName(support.userId?.name),
      supportedAt: support.createdAt,
      isReporter: support.isReporter,
    })),
    pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
  };
}

function toDisplayName(name) {
  const parts = String(name ?? '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'Anonymous';
  if (parts.length === 1) return parts[0];
  return `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.`;
}

/**
 * Issues I reported, newest first. Includes REJECTED — the reporter may see
 * their own rejected issues (same rule as the detail endpoint).
 */
export async function listMyIssues(userId, { page = 1, limit = 20 } = {}) {
  const filter = { reporterId: userId };
  const [issues, total] = await Promise.all([
    Issue.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .select('title titleHi exampleKey scope topic reviewRequestedAt issueLang category issueType importance thresholdTarget fundingGoalPaise explosionTriggered status fundPaise supporterCount location resolution photos createdAt')
      .lean(),
    Issue.countDocuments(filter),
  ]);

  return {
    issues,
    pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
  };
}

/**
 * Issues I supported (excluding my own reports), newest first, strictly
 * scoped to the logged-in user.
 */
export async function listMySupported(userId, { page = 1, limit = 20 } = {}) {
  const filter = { userId, isReporter: { $ne: true } };
  const [supports, total] = await Promise.all([
    IssueSupport.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate({
        path: 'issueId',
        select: 'title titleHi scope topic reviewRequestedAt issueLang category issueType importance thresholdTarget fundingGoalPaise explosionTriggered status fundPaise supporterCount location resolution photos createdAt',
      })
      .lean(),
    IssueSupport.countDocuments(filter),
  ]);

  return {
    supported: supports
      .filter((support) => support.issueId)
      .map((support) => ({
        issue: support.issueId,
        amountPaise: support.amountPaise,
        supportedAt: support.createdAt,
        isReporter: support.isReporter,
      })),
    pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
  };
}

export async function getIssueMeta() {
  const [importanceThresholds, disabled, autoCloseDays] = await Promise.all([
    getImportanceThresholds(), getSetting('disabledIssueCategories'), getSetting('autoCloseDays'),
  ]);
  return {
    scopes: ['LOCAL', 'GENERAL'],
    categories: ISSUE_CATEGORIES.filter((c) => !disabled.includes(c)),
    issueTypes: ['SOCIAL_EXPLOSION'], importanceLevels: ['SMALL', 'MEDIUM', 'LARGE'],
    reportFeePaise: 0, supportFeePaise: 0, importanceThresholds, autoCloseDays,
    states: INDIA_STATES_AND_UTS,
    aiAvailable: Boolean(env.geminiApiKey && env.geminiModel),
    maxPhotos: env.cloudinaryCloudName && env.cloudinaryApiKey && env.cloudinaryApiSecret ? 3 : 0,
  };
}

// Record the solver and the status change in a single transaction, with
// exactly one public timeline entry. Only moderators can endorse a partner.
export async function recordResolution({ issueId, actor, data }) {
  const { promotion, ...details } = data;
  return transitionIssue(issueId, 'RESOLVED', actor,
    `${data.organizationName}: ${data.resolutionDetails.slice(0, 240)}`, {
      ...details, promotion: actor.role === 'ADMIN' && promotion ? promotion : { enabled: false },
    });
}

/**
 * State-wise & area-wise statistics across all 28 States + 8 UTs of India.
 */
export async function getLocationStats({ state, lang } = {}) {
  const langClause = lang ? buildIssueLanguageFilter(lang) : null;
  const baseMatch = { ...realReports, status: { $ne: 'REJECTED' }, ...langClause };
  const cityMatch = {
    ...baseMatch, scope: { $ne: 'GENERAL' },
    ...(state ? { 'location.state': normalizeIndianState(state) } : {}),
  };

  const [stateAgg, cityAgg, totals] = await Promise.all([
    Issue.aggregate([
      { $match: { ...baseMatch, scope: { $ne: 'GENERAL' } } },
      {
        $group: {
          _id: '$location.state',
          total: { $sum: 1 },
          active: { $sum: { $cond: [{ $in: ['$status', ['ACTIVE', 'ACKNOWLEDGED', 'IN_PROGRESS']] }, 1, 0] } },
          resolved: { $sum: { $cond: [{ $in: ['$status', ['RESOLVED', 'CLOSED']] }, 1, 0] } },
          thresholdReached: { $sum: { $cond: [{ $eq: ['$explosionTriggered', true] }, 1, 0] } },
          socialExplosion: { $sum: { $cond: [{ $eq: ['$issueType', 'SOCIAL_EXPLOSION'] }, 1, 0] } },
          poolFunds: { $sum: { $cond: [{ $eq: ['$issueType', 'POOL_FUNDS'] }, 1, 0] } },
          totalFundPaise: { $sum: '$fundPaise' },
          totalSupporters: { $sum: '$supporterCount' },
        },
      },
    ]),
    Issue.aggregate([
      { $match: cityMatch },
      {
        $group: {
          _id: {
            state: '$location.state',
            city: lang === 'hi' ? { $ifNull: ['$location.cityHi', '$location.city'] } : '$location.city',
            cityEn: '$location.city',
          },
          cityHi: { $max: '$location.cityHi' },
          total: { $sum: 1 },
          resolved: { $sum: { $cond: [{ $in: ['$status', ['RESOLVED', 'CLOSED']] }, 1, 0] } },
          thresholdReached: { $sum: { $cond: [{ $eq: ['$explosionTriggered', true] }, 1, 0] } },
          totalFundPaise: { $sum: '$fundPaise' },
        },
      },
      { $sort: { total: -1, totalFundPaise: -1 } },
      { $limit: 40 },
    ]),
    Issue.aggregate([
      { $match: baseMatch },
      {
        $group: {
          _id: null,
          totalIssues: { $sum: 1 },
          generalIssues: { $sum: { $cond: [{ $eq: ['$scope', 'GENERAL'] }, 1, 0] } },
          resolvedCount: { $sum: { $cond: [{ $in: ['$status', ['RESOLVED', 'CLOSED']] }, 1, 0] } },
          thresholdReachedCount: { $sum: { $cond: [{ $eq: ['$explosionTriggered', true] }, 1, 0] } },
          socialExplosionCount: { $sum: { $cond: [{ $eq: ['$issueType', 'SOCIAL_EXPLOSION'] }, 1, 0] } },
          poolFundsCount: { $sum: { $cond: [{ $eq: ['$issueType', 'POOL_FUNDS'] }, 1, 0] } },
          totalFundPaise: { $sum: '$fundPaise' },
        },
      },
    ]),
  ]);

  const byStateMap = new Map();
  for (const row of stateAgg) {
    const norm = normalizeIndianState(row._id);
    if (!norm) continue;
    const key = norm.toLowerCase();
    const prev = byStateMap.get(key);
    if (!prev) {
      byStateMap.set(key, { ...row });
    } else {
      prev.total += row.total;
      prev.active += row.active;
      prev.resolved += row.resolved;
      prev.thresholdReached += row.thresholdReached;
      prev.socialExplosion += row.socialExplosion;
      prev.poolFunds += row.poolFunds;
      prev.totalFundPaise += row.totalFundPaise;
      prev.totalSupporters += row.totalSupporters;
    }
  }

  const states = INDIA_STATES_AND_UTS.map((st) => {
    const s = byStateMap.get(st.nameEn.toLowerCase());
    return {
      code: st.code,
      type: st.type,
      state: st.nameEn,
      stateHi: st.nameHi,
      total: s?.total ?? 0,
      active: s?.active ?? 0,
      resolved: s?.resolved ?? 0,
      thresholdReached: s?.thresholdReached ?? 0,
      socialExplosion: s?.socialExplosion ?? 0,
      poolFunds: s?.poolFunds ?? 0,
      totalFundPaise: s?.totalFundPaise ?? 0,
      totalSupporters: s?.totalSupporters ?? 0,
    };
  }).sort((a, b) => b.total - a.total || a.state.localeCompare(b.state));

  const areas = cityAgg
    .filter((a) => a._id?.city)
    .map((a) => ({
      state: a._id.state || 'Other',
      city: a._id.city,
      cityHi: a.cityHi ?? undefined,
      total: a.total,
      resolved: a.resolved,
      thresholdReached: a.thresholdReached,
      totalFundPaise: a.totalFundPaise,
    }));

  const ov = totals[0] ?? {
    totalIssues: 0,
    generalIssues: 0,
    resolvedCount: 0,
    thresholdReachedCount: 0,
    socialExplosionCount: 0,
    poolFundsCount: 0,
    totalFundPaise: 0,
  };

  return {
    overview: {
      ...ov,
      statesWithIssues: states.filter((s) => s.total > 0).length,
      totalStatesAndUts: INDIA_STATES_AND_UTS.length,
    },
    states,
    areas,
  };
}

/**
 * Public recognition & promotion feed for NGOs, Private Organizations & Departments
 * that have solved civic issues.
 */
export async function getPartnerRecognitions({ lang } = {}) {
  const solved = await Issue.find({
    ...realReports, status: { $in: ['RESOLVED', 'CLOSED'] },
    'resolution.organizationName': { $exists: true, $ne: '' },
  })
    .sort({ resolvedAt: -1, _id: -1 }).limit(500)
    .select('title titleHi category issueType location resolution fundPaise supporterCount resolvedAt')
    .lean();

  const grouped = new Map();
  for (const raw of solved) {
    const iss = lang === 'hi' ? localizeIssue(raw, 'hi') : raw;
    const orgKeyName = raw.resolution.organizationName;
    const displayOrgName = iss.resolution.organizationName;
    const key = `${raw.resolution.solverType}:${orgKeyName.toLowerCase()}`;
    if (!grouped.has(key)) {
      grouped.set(key, {
        organizationName: displayOrgName,
        solverType: iss.resolution.solverType,
        departmentOrLead: iss.resolution.departmentOrLead || '',
        promotion: iss.resolution.promotion || {},
        solvedCount: 0,
        states: new Set(),
        recentIssues: [],
      });
    }
    const entry = grouped.get(key);
    entry.solvedCount += 1;
    if (iss.location?.state) entry.states.add(iss.location.state);
    if (iss.resolution.promotion?.enabled) {
      entry.promotion = iss.resolution.promotion;
    }
    if (entry.recentIssues.length < 3) {
      entry.recentIssues.push({
        _id: iss._id,
        title: iss.title,
        category: iss.category,
        city: iss.location?.city,
        state: iss.location?.state,
        impactSummary: iss.resolution.impactSummary,
        resolutionDetails: iss.resolution.resolutionDetails,
        resolvedAt: iss.resolvedAt,
      });
    }
  }

  return {
    partners: [...grouped.values()].map((p) => ({
      ...p,
      states: [...p.states],
    })),
  };
}
