import { appropriateAuthority } from '../authorities/authority.service.js';
import { assertNoPrivateDetails } from '../../utils/privateDetails.js';
import { queueReviewedCampaign } from '../tiers/campaign.service.js';
import mongoose from 'mongoose';

import Issue, { ISSUE_CATEGORIES, normalizeIssueCategory } from '../issues/issue.model.js';
import IssueSupport from '../issues/issueSupport.model.js';
import IssueUpdate from '../issues/issueUpdate.model.js';
import IssueFlag from './issueFlag.model.js';
import Settings from '../wallet/settings.model.js';
import User from '../users/user.model.js';
import Helper from '../helpers/helper.model.js';
import Connection from '../helpers/connection.model.js';
import Review from '../helpers/review.model.js';
import Authority from '../authorities/authority.model.js';
import AuditLog from '../tiers/auditLog.model.js';
import DispatchLog from '../dispatch/dispatchLog.model.js';
import SocialPost from '../social/socialPost.model.js';
import { LOCAL_CATEGORIES, normalizeLocalCategory } from '../helpers/helper.constants.js';
import { transitionIssue, getAllowedTransitions } from '../issues/issue.service.js';
import { getSetting } from '../wallet/wallet.service.js';
import { notifyUsers } from '../notifications/notification.service.js';
import { assertNoContactInfo } from '../../utils/contactGuard.util.js';
import { writeAudit, snapshot } from '../../utils/audit.util.js';
import { ApiError } from '../../utils/apiResponse.js';

const TERMINAL = ['CLOSED', 'REJECTED'];
const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// ---------- Issues ----------
export async function listAdminIssues({ page = 1, limit = 20, q, status, tier, category, city, reviewRequested, flagged, hasFailedActions, exploded, sort = 'newest' }) {
  const filter = { isSample: { $ne: true } };
  const and = [];
  if (reviewRequested === 'true') {
    filter.reviewRequestedAt = { $type: 'date' };
    and.push({ status: { $in: ['ACTIVE', 'ACKNOWLEDGED', 'IN_PROGRESS'] } });
  }
  if (q) {
    const rx = new RegExp(esc(q), 'i');
    and.push({ $or: [{ topic: rx }, { title: rx }, { titleHi: rx }, { 'location.city': rx }, { 'location.cityHi': rx }, { 'location.state': rx }] });
  }
  if (status) filter.status = status;
  if (tier !== undefined && tier !== '') filter.tier = Number(tier);
  if (category) filter.category = category;
  if (city) {
    const cityRx = new RegExp(`^${esc(city)}$`, 'i');
    and.push({ $or: [{ 'location.city': cityRx }, { 'location.cityHi': cityRx }] });
  }
  if (flagged === 'true') and.push({ _id: { $in: await IssueFlag.distinct('issueId', { dismissed: false }) } });
  if (hasFailedActions === 'true') {
    const [d, s] = await Promise.all([DispatchLog.distinct('issueId', { status: { $in: ['FAILED', 'UNCERTAIN'] } }), SocialPost.distinct('issueId', { status: { $in: ['FAILED', 'UNCERTAIN'] } })]);
    and.push({ _id: { $in: [...new Set([...d, ...s].map(String))] } });
  }
  if (exploded === 'true') {
    and.push({ $or: [{ explosionTriggered: true }, { scope: { $ne: 'GENERAL' }, tier: { $gte: 1 } }] });
  }
  if (and.length) filter.$and = and;
  const sortMap = { newest: { createdAt: -1, _id: -1 }, supporters: { supporterCount: -1, _id: -1 }, tier: { tier: -1, supporterCount: -1, _id: -1 } };
  const [rows, total] = await Promise.all([
    Issue.find(filter).sort(sortMap[sort] ?? sortMap.newest).skip((page - 1) * limit).limit(limit).populate('reporterId', 'name email').lean(),
    Issue.countDocuments(filter),
  ]);
  const ids = rows.map((r) => r._id);
  const toMap = (a) => Object.fromEntries(a.map((x) => [String(x._id), x.n]));
  const [fc, fd, fs] = await Promise.all([
    IssueFlag.aggregate([{ $match: { issueId: { $in: ids }, dismissed: false } }, { $group: { _id: '$issueId', n: { $sum: 1 } } }]).then(toMap),
    DispatchLog.aggregate([{ $match: { issueId: { $in: ids }, status: { $in: ['FAILED', 'UNCERTAIN'] } } }, { $group: { _id: '$issueId', n: { $sum: 1 } } }]).then(toMap),
    SocialPost.aggregate([{ $match: { issueId: { $in: ids }, status: { $in: ['FAILED', 'UNCERTAIN'] } } }, { $group: { _id: '$issueId', n: { $sum: 1 } } }]).then(toMap),
  ]);
  const items = rows.map((r) => ({
    _id: r._id, title: r.title, titleHi: r.titleHi ?? '', language: r.issueLang || r.language || 'en',
    scope: r.scope || 'LOCAL', topic: r.topic, reviewRequestedAt: r.reviewRequestedAt,
    category: r.category, issueType: r.issueType || 'SOCIAL_EXPLOSION',
    status: r.status, tier: r.tier, explosionTriggered: !!r.explosionTriggered,
    thresholdTarget: r.thresholdTarget, importance: r.importance, supporterCount: r.supporterCount,
    flagCount: fc[String(r._id)] ?? 0, city: r.location?.city ?? '', cityHi: r.location?.cityHi ?? '', createdAt: r.createdAt,
    reporter: r.reporterId ? { _id: r.reporterId._id, name: r.reporterId.name, email: r.reporterId.email } : null,
    failedDispatch: fd[String(r._id)] ?? 0, failedSocial: fs[String(r._id)] ?? 0,
  }));
  return { items, pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) } };
}

export async function getAdminIssue(issueId) {
  const issue = await Issue.findById(issueId).populate('reporterId', 'name email').populate('authorityId').lean();
  if (!issue) throw new ApiError('Issue not found.', 404, 'ISSUE_NOT_FOUND');
  const [timeline, dispatch, social, flags] = await Promise.all([
    IssueUpdate.find({ issueId }).sort({ createdAt: 1 }).populate('actorId', 'name').populate('authorityId', 'nameEn').lean(),
    DispatchLog.find({ issueId }).select('-bodyText -bodyHtml').sort({ createdAt: -1 }).lean(),
    SocialPost.find({ issueId }).select('platform tier status generationSource externalUrl shareClicks lastError').lean(),
    IssueFlag.find({ issueId }).populate('userId', 'name').lean(),
  ]);
  return {
    issue, timeline,
    dispatch, social, flags, authority: issue.authorityId ?? null,
    allowedTransitions: getAllowedTransitions(issue.status),
  };
}

export async function adminTransition(issueId, status, note, actor) {
  return transitionIssue(issueId, status, actor, note);
}

export async function assignAuthority(issueId, authorityId, actor) {
  const issue = await mongoose.connection.transaction(async session => {
    const current = await Issue.findById(issueId).session(session);
    if (!current) throw new ApiError('Issue not found.', 404, 'ISSUE_NOT_FOUND');
    if (TERMINAL.includes(current.status)) throw new ApiError('This report is closed.', 409, 'ISSUE_NOT_OPEN');
    const authority = authorityId && await Authority.findOne({
      _id: authorityId, isActive: true, isFallback: { $ne: true },
    }).session(session);
    if (authorityId && !appropriateAuthority(current, authority)) throw new ApiError('Select an active authority.', 400, 'VALIDATION_ERROR');
    if (current.authorityManuallySet && String(current.authorityId ?? '') === String(authorityId ?? '')) return current;
    const before = snapshot('issue', current);
    current.authorityId = authority?._id ?? null;
    current.authorityManuallySet = true;
    await current.save({ session });
    await IssueUpdate.create([{
      issueId, kind: 'AUTHORITY_ASSIGNED', authorityId: current.authorityId, actorId: actor.userId,
      actorRole: 'ADMIN', toStatus: null, note: '',
    }], { session });
    await writeAudit({
      actor, action: 'ISSUE_ASSIGN_AUTHORITY', entity: 'issue', entityId: issueId, before, after: snapshot('issue', current), session,
    });
    return current;
  });
  if (authorityId) await queueReviewedCampaign(issueId);
  return issue.toObject();
}

export async function authorityReply(issueId, message, authorityId, actor) {
  assertNoContactInfo({ message });
  const { row, issue } = await mongoose.connection.transaction(async session => {
    const current = await Issue.findById(issueId).session(session);
    if (!current) throw new ApiError('Issue not found.', 404, 'ISSUE_NOT_FOUND');
    if (TERMINAL.includes(current.status)) throw new ApiError('This report is closed.', 409, 'ISSUE_NOT_OPEN');
    if (current.scope === 'GENERAL') assertNoPrivateDetails(message);
    if (!current.authorityId || (authorityId && String(current.authorityId) !== String(authorityId)) ||
        !await Authority.exists({ _id: current.authorityId, isActive: true }).session(session)) {
      throw new ApiError('Check the assigned authority before recording a reply.', 409, 'AUTHORITY_CHANGED');
    }
    // Serialize the public response with reassignment or moderation.
    await Issue.updateOne({ _id: issueId }, { $inc: { __v: 1 } }, { session });
    const [entry] = await IssueUpdate.create([{
      issueId, kind: 'AUTHORITY_REPLY', authorityId: current.authorityId,
      note: message, actorId: actor.userId, actorRole: 'ADMIN', toStatus: null,
    }], { session });
    await writeAudit({ actor, action: 'ISSUE_AUTHORITY_REPLY', entity: 'issue', entityId: issueId, meta: { rowId: String(entry._id) }, session });
    return { row: entry, issue: current };
  });
  const supporterIds = await IssueSupport.find({ issueId }).distinct('userId');
  void notifyUsers({
    userIds: [issue.reporterId, ...supporterIds], type: 'ISSUE_AUTHORITY_REPLY',
    payload: { issueId: String(issueId), title: issue.title.slice(0, 120) }, dedupeKey: 'reply:' + row._id,
  }).catch(() => {});
  return row;
}

export async function dismissIssueFlags(issueId, actor) {
  const modifiedCount = await mongoose.connection.transaction(async session => {
    if (!await Issue.exists({ _id: issueId }).session(session)) throw new ApiError('Issue not found.', 404, 'ISSUE_NOT_FOUND');
    const result = await IssueFlag.updateMany({ issueId, dismissed: false }, { $set: { dismissed: true } }, { session });
    if (result.modifiedCount) await writeAudit({
      actor, action: 'ISSUE_FLAGS_DISMISS', entity: 'issue', entityId: issueId, meta: { modified: result.modifiedCount }, session,
    });
    return result.modifiedCount;
  });
  if (modifiedCount) await queueReviewedCampaign(issueId);
  return { modifiedCount };
}

// ---------- Users ----------
const SAFE_USER = '_id name email phone role isActive activeMode language createdAt';
export async function listAdminUsers({ page = 1, limit = 20, q, role, isActive }) {
  const filter = {};
  if (q) { const r = new RegExp(esc(q), 'i'); filter.$or = [{ name: r }, { email: r }, { phone: r }]; }
  if (role) {
    if (role === 'CONSUMER' || role === 'CITIZEN') filter.role = { $in: ['CONSUMER', 'CITIZEN'] };
    else if (role === 'PROVIDER' || role === 'HELPER') filter.role = { $in: ['PROVIDER', 'HELPER'] };
    else filter.role = role;
  }
  if (isActive !== undefined && isActive !== '') filter.isActive = isActive === 'true';
  const [rows, total] = await Promise.all([
    User.find(filter).select(SAFE_USER).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    User.countDocuments(filter),
  ]);
  const ids = rows.map((r) => r._id);
  const helpers = await Helper.find({ userId: { $in: ids } }).select('userId').lean();
  const helperSet = new Set(helpers.map((h) => String(h.userId)));
  return {
    items: rows.map((u) => ({ ...u, hasHelperProfile: helperSet.has(String(u._id)) })),
    pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
  };
}

export async function getAdminUser(userId) {
  const user = await User.findById(userId).select(SAFE_USER).lean();
  if (!user) throw new ApiError('User not found.', 404, 'USER_NOT_FOUND');
  const [issuesReported, issuesSupported, connections, helper] = await Promise.all([
    Issue.countDocuments({ reporterId: userId }),
    IssueSupport.countDocuments({ userId }),
    Connection.countDocuments({ seekerId: userId }),
    Helper.findOne({ userId }).select('displayName verificationStatus isHidden').lean(),
  ]);
  return { user, counts: { issuesReported, issuesSupported, connections }, helper };
}

export async function patchUserActive(userId, isActive, actor) {
  if (String(userId) === String(actor.userId)) throw new ApiError('Cannot modify your own account.', 403, 'FORBIDDEN_TARGET');
  const target = await User.findById(userId);
  if (!target) throw new ApiError('User not found.', 404, 'USER_NOT_FOUND');
  if (target.role === 'ADMIN') throw new ApiError('Cannot modify another admin.', 403, 'FORBIDDEN_TARGET');
  const before = snapshot('user', target);
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      target.isActive = isActive;
      if (!isActive) target.sessionVersion = (target.sessionVersion ?? 0) + 1;
      await target.save({ session });
      if (!isActive) await Helper.updateOne({ userId }, { $set: { isHidden: true } }, { session });
      await writeAudit({ actor, action: 'USER_SET_ACTIVE', entity: 'user', entityId: userId, before, after: { isActive }, session });
    });
  } finally { await session.endSession(); }
  return { _id: target._id, isActive: target.isActive };
}

// ---------- Settings ----------
const SETTINGS_SPEC = {
  smallIssueThreshold: { type: 'int', min: 1, max: 1000 },
  mediumIssueThreshold: { type: 'int', min: 2, max: 5000 },
  largeIssueThreshold: { type: 'int', min: 3, max: 20000 },
  duplicateRadiusM: { type: 'int', min: 10, max: 1000 },
  duplicateDays: { type: 'int', min: 1, max: 180 },
  autoCloseDays: { type: 'int', min: 1, max: 60 },
  demoMode: { type: 'bool' },
};

export async function getAdminSettings() {
  const docs = await Settings.find().lean();
  const map = Object.fromEntries(docs.map((d) => [d.key, d.value]));
  return {
    settings: Object.entries(SETTINGS_SPEC).map(([key, spec]) => ({ key, value: map[key], ...spec })),
    demoImportanceThresholds: map.demoImportanceThresholds,
    socialPublishMode: map.socialPublishMode,
  };
}

export async function patchAdminSettings(patch, actor) {
  for (const [key, value] of Object.entries(patch)) {
    const spec = SETTINGS_SPEC[key];
    if (!spec || (spec.type === 'bool' ? typeof value !== 'boolean'
      : !Number.isInteger(value) || value < spec.min || value > spec.max)) {
      throw new ApiError(`Invalid setting: ${key}`, 400, 'VALIDATION_ERROR');
    }
  }
  return mongoose.connection.transaction(async (session) => {
    // Serialize changes to different members of the ordered threshold set.
    await Settings.updateOne({ key: 'smallIssueThreshold' }, { $inc: { __v: 1 } }, { session, timestamps: false });
    const docs = await Settings.find().session(session).lean();
    const previous = Object.fromEntries(docs.map((d) => [d.key, d.value]));
    const merged = { ...previous, ...patch };
    if (!(merged.smallIssueThreshold < merged.mediumIssueThreshold && merged.mediumIssueThreshold < merged.largeIssueThreshold)) {
      throw new ApiError('Targets must increase with geographic scope.', 400, 'THRESHOLD_ORDER_INVALID');
    }
    const before = {};
    for (const [key, value] of Object.entries(patch)) {
      before[key] = previous[key];
      await Settings.updateOne({ key }, { $set: { value } }, { session });
    }
    await writeAudit({ actor, action: 'SETTINGS_PATCH', entity: 'settings', entityId: 'global', before, after: patch, session });
    return { before, after: patch };
  });
}

// ---------- Categories ----------
export async function getCategories() {
  const [di, dh] = await Promise.all([getSetting('disabledIssueCategories'), getSetting('disabledHelperCategories')]);
  return {
    global: ISSUE_CATEGORIES.map((key) => ({ key, enabled: !(di ?? []).includes(key) })),
    local: LOCAL_CATEGORIES.map((key) => ({ key, enabled: !(dh ?? []).includes(key) })),
  };
}

export async function patchCategories({ disabledIssueCategories, disabledHelperCategories }, actor) {
  const patch = {};
  if (disabledIssueCategories) {
    const normalizedIssueCats = [...new Set(disabledIssueCategories.map(normalizeIssueCategory))];
    if (normalizedIssueCats.includes('OTHER')) throw new ApiError('Cannot disable OTHER.', 400, 'VALIDATION_ERROR');
    if (normalizedIssueCats.length >= ISSUE_CATEGORIES.length) throw new ApiError('Cannot disable all categories.', 400, 'VALIDATION_ERROR');
    patch.disabledIssueCategories = normalizedIssueCats;
  }
  if (disabledHelperCategories) {
    const normalizedLocalCats = [...new Set(disabledHelperCategories.map(normalizeLocalCategory))];
    if (normalizedLocalCats.length >= LOCAL_CATEGORIES.length) throw new ApiError('Cannot disable all categories.', 400, 'VALIDATION_ERROR');
    patch.disabledHelperCategories = normalizedLocalCats;
  }
  const before = { disabledIssueCategories: await getSetting('disabledIssueCategories'), disabledHelperCategories: await getSetting('disabledHelperCategories') };
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      for (const [key, value] of Object.entries(patch)) await Settings.updateOne({ key }, { $set: { value } }, { session });
      await writeAudit({ actor, action: 'CATEGORIES_PATCH', entity: 'category', entityId: 'global', before, after: { ...before, ...patch }, session });
    });
  } finally { await session.endSession(); }
  return getCategories();
}

// ---------- Audit viewer ----------
export async function listAudit({ page = 1, limit = 50, action, entity, entityId, actorId, from, to, q }) {
  const filter = {};
  if (action) filter.action = action;
  if (entity) filter.entity = entity;
  if (entityId) filter.entityId = entityId;
  if (actorId) filter.actorId = actorId;
  if (from || to) filter.createdAt = { ...(from ? { $gte: new Date(from) } : {}), ...(to ? { $lte: new Date(to) } : {}) };
  if (q) filter.action = new RegExp(esc(q), 'i');
  const [rows, total] = await Promise.all([
    AuditLog.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).populate('actorId', 'name role').lean(),
    AuditLog.countDocuments(filter),
  ]);
  const items = rows.map((r) => ({
    _id: r._id, createdAt: r.createdAt, action: r.action,
    actor: r.actorId ? { _id: r.actorId._id, name: r.actorId.name, role: r.actorId.role } : null,
    entity: r.entity, entityId: r.entityId,
    before: r.before ?? r.meta?.before ?? null,
    after: r.after ?? r.meta?.after ?? null,
    meta: r.meta,
  }));
  return { items, pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) } };
}

export async function auditActions() {
  return { actions: await AuditLog.distinct('action') };
}
