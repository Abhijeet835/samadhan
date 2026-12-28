import { afterAll, beforeAll, beforeEach, it, expect, vi } from 'vitest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import app from '../../app.js';
import User from '../users/user.model.js';
import Issue from './issue.model.js';
import IssueUpdate from './issueUpdate.model.js';
import Notification from '../notifications/notification.model.js';
import DispatchLog from '../dispatch/dispatchLog.model.js';
import SocialPost from '../social/socialPost.model.js';
import RequestBucket from '../../middleware/rateLimit.model.js';
import { createAuthority, matchAuthority } from '../authorities/authority.service.js';
import { assignAuthority, listAdminIssues, dismissIssueFlags, authorityReply } from '../admin/admin.service.js';
import { queueReviewedCampaign } from '../tiers/campaign.service.js';
import { ensureDefaultSettings } from '../wallet/wallet.service.js';
import { createTokenPayload, generateAccessToken } from '../../utils/jwt.util.js';
import { flagIssue, supportIssue, transitionIssue } from './issue.service.js';
import { provisionComplaintExamples } from '../../seed/complaintExamples.js';
import { evaluateOutreach } from '../tiers/outreach.service.js';

let db, owner, other, admin, actor, contact, local;
const auth = user => 'Bearer ' + generateAccessToken(createTokenPayload(user));
const data = {
  scope: 'GENERAL', topic: 'University grants office', desiredOutcome: 'Please publish the payment schedule.',
  title: 'Scholarship payments are overdue', description: 'Students have been waiting for grants for three months.',
  category: 'SCHOLARSHIPS_BENEFITS', importance: 'SMALL',
};
const create = (patch = {}) => request(app).post('/api/issues').set('Authorization', auth(owner))
  .send({ ...data, idempotencyKey: crypto.randomUUID(), ...patch });
const open = async patch => (await create(patch).expect(201)).body.data.issue;
const escalate = (id, by = owner, confirm = true) => request(app).post('/api/issues/' + id + '/escalate')
  .set('Authorization', auth(by)).send({ confirm });

beforeAll(async () => {
  db = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(db.getUri());
  await ensureDefaultSettings();
  [owner, other, admin] = await Promise.all(['CONSUMER','CONSUMER','ADMIN'].map((role, i) =>
    User.create({ role, name: 'Member ' + i, email: 'member' + i + '@testing.invalid', password: 'test-only', phone: '910000000' + i })));
  actor = { role: 'ADMIN', userId: String(admin._id) };
  const base = { nameEn: 'Grants office', nameHi: 'कार्यालय', department: 'Grants', email: 'office@testing.invalid' };
  contact = await createAuthority({ ...base, scope: 'GENERAL', categories: [data.category] });
  local = await createAuthority({ ...base, categories: ['*'], cityKeys: ['Ranchi'] });
  await Promise.all([Issue.init(), IssueUpdate.init(), DispatchLog.init(), Notification.init()]);
}, 180000);
beforeEach(async () => { await RequestBucket.deleteMany({}); });
afterAll(async () => { await mongoose.disconnect(); await db?.stop(); });

it('supports public non-geographic complaints without exposing profile names or map coordinates', async () => {
  const issue = await open({});
  expect(issue.location).toBeUndefined();
  expect(issue.generalKey).toBeUndefined();
  expect(issue.allowSocial).toBe(false);
  const url = '/api/issues/' + issue._id;
  const { body: { data: detail } } = await request(app).get(url).expect(200);
  expect(detail.issue.reporterId).toBeUndefined();
  expect(detail.updates[0].actorId).toBeUndefined();
  expect((await request(app).get(url + '/supporters')).body.data.private).toBe(true);
  expect((await request(app).get(url).set('Authorization', auth(owner))).body.data.viewer.canEscalate).toBe(true);
  expect((await request(app).get('/api/issues?scope=GENERAL&q=grants')).body.data.issues).toHaveLength(1);
  expect((await request(app).get('/api/issues?scope=LOCAL')).body.data.issues).toHaveLength(0);
  expect((await request(app).get('/api/issues/map')).body.data.items).toHaveLength(0);
  expect((await request(app).get('/api/issues/stats/locations')).body.data.overview.generalIssues).toBe(1);
});

it('rejects missing subjects, identifiers, photos, mismatched categories and mixed requests', async () => {
  for (const patch of [{ topic: '' }, { desiredOutcome: '' }, { location: { coordinates: [85, 23] } },
    { category: 'BROKEN_ROADS' }, { photos: ['https://testing.invalid/p.jpg'] }, { scope: 'LOCAL' }]) {
    await create(patch).expect(400);
  }
  for (const topic of ['Application ID 123456', 'रोल नंबर १२३४५६', 'My PAN ABCDE1234F']) {
    expect((await create({ topic }).expect(400)).body.error.code).toBe('PRIVATE_DETAILS');
  }
});

it('groups simultaneous duplicate submissions by title and topic, allowing distinct grievances', async () => {
  const topic = 'Annual grant';
  const results = await Promise.all([create({ topic }), create({ topic: 'Annual GRANT!' })]);
  expect(results.map(x => x.status).sort()).toEqual([201,409]);
  expect(results.find(x => x.status === 409).body.error.code).toBe('DUPLICATE_FOUND');
  const key = crypto.randomUUID();
  const issue = await open({ topic, force: true, idempotencyKey: key });
  expect((await create({ topic, force: true, idempotencyKey: key }).expect(200)).body.data.issue._id).toBe(issue._id);
  await create({ topic: 'Another college', idempotencyKey: key }).expect(409);
});

it('queues one reviewed referral without waiting for supporters or routing to a local inbox', async () => {
  const issue = await open({ topic: 'Faculty bursary' });
  const id = issue._id;
  await escalate(id, other).expect(403);
  await escalate(id, owner, false).expect(400);
  const results = await Promise.all(Array.from({ length: 4 }, () => escalate(id).expect(200)));
  expect(results.filter(r => !r.body.data.idempotent)).toHaveLength(1);
  expect(await Notification.countDocuments({ type: 'ISSUE_REVIEW_REQUESTED', userId: admin._id })).toBe(1);
  expect(await IssueUpdate.countDocuments({ issueId: id, kind: 'REVIEW_REQUESTED' })).toBe(1);
  expect((await listAdminIssues({ reviewRequested: 'true' })).pagination.total).toBe(1);
  expect(await matchAuthority(issue)).toBeNull();
  await expect(assignAuthority(id, local._id, actor)).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  await assignAuthority(id, contact._id, actor);
  expect(await DispatchLog.countDocuments({ issueId: id })).toBe(0);
  await transitionIssue(id, 'ACKNOWLEDGED', actor, 'Reviewed');
  await vi.waitFor(async () => {
    const row = await DispatchLog.findOne({ issueId: id }).lean();
    expect(row?.status).toBe('SIMULATED');
    expect(row.bodyText).toContain(data.desiredOutcome);
    expect(row.bodyText).not.toMatch(/Member|undefined|Map|Coordinates|Ranchi/);
    expect(row.bodyHtml).toContain('Faculty bursary');
  }, { timeout: 6000 });
  await queueReviewedCampaign(id);
  await transitionIssue(id, 'IN_PROGRESS', actor, 'Investigating');
  expect(await DispatchLog.countDocuments({ issueId: id })).toBe(1);
  const detail = (await request(app).get('/api/issues/' + id)).body.data;
  expect(detail.issue.explosionTriggered).toBe(false);
  expect(detail.escalation.status).toBe('SIMULATED');
  expect(detail.escalation.to).toBeUndefined();
  expect(detail.viewer.canEscalate).toBe(false);
  expect(await SocialPost.countDocuments({ issueId: id })).toBe(0);
}, 15000);

it('requires an explicit request even after acknowledgement, and stops on rejection', async () => {
  const { _id: id } = await open({ topic: 'Exam funding' });
  await assignAuthority(id, contact._id, actor);
  await transitionIssue(id, 'ACKNOWLEDGED', actor, 'Reviewed');
  expect(await DispatchLog.countDocuments({ issueId: id })).toBe(0);
  await transitionIssue(id, 'REJECTED', actor, 'Withdrawn by applicant.');
  await escalate(id).expect(409);
  await request(app).get('/api/issues/' + id).expect(404);
});

it('holds a flagged complaint for review and records a public response without identifiers', async () => {
  const { _id: id } = await open({ topic: 'Grant decisions for 2025-2026', description: 'New applications since 2026-01-01 have not been reviewed.' });
  await escalate(id).expect(200);
  await flagIssue({ issueId: id, userId: String(other._id), reason: 'OTHER', comment: 'Check the listed date' });
  await transitionIssue(id, 'ACKNOWLEDGED', actor, 'Reviewing grant decisions');
  await assignAuthority(id, contact._id, actor);
  expect(await DispatchLog.countDocuments({ issueId: id })).toBe(0);
  await dismissIssueFlags(id, actor);
  await vi.waitFor(async () => expect(await DispatchLog.countDocuments({ issueId: id, status: 'SIMULATED' })).toBe(1));
  await expect(authorityReply(id, 'Application ID 123456 was resolved', contact._id, actor)).rejects.toMatchObject({ code: 'PRIVATE_DETAILS' });
  await authorityReply(id, 'Schedule confirmed. ' + 'Public information. '.repeat(28), contact._id, actor);
  const { updates } = (await request(app).get('/api/issues/' + id)).body.data;
  expect(updates.at(-1).kind).toBe('AUTHORITY_REPLY');
  expect(updates.every(row => !row.actorId)).toBe(true);
});

it.each([false, true])('never auto-publishes at target, social consent %s', async allowSocial => {
  const issue = await open({ topic: 'Results appeals ' + allowSocial, allowSocial });
  await Issue.updateOne({ _id: issue._id }, { $set: { thresholdTarget: 2 } });
  await transitionIssue(issue._id, 'ACKNOWLEDGED', actor, 'Reviewed');
  await supportIssue({ issueId: issue._id, userId: String(other._id), idempotencyKey: crypto.randomUUID() });
  await vi.waitFor(async () => expect((await Issue.findById(issue._id).select('+campaignPreparedAt')).campaignPreparedAt).toBeTruthy(), { timeout: 6000 });
  const posts = await SocialPost.find({ issueId: issue._id });
  expect(Boolean(posts.length)).toBe(allowSocial);
  expect(posts.every(p => p.manualReview && p.status === 'GENERATED')).toBe(true);
  expect(await DispatchLog.countDocuments({ issueId: issue._id })).toBe(0);
  expect(evaluateOutreach(await Issue.findById(issue._id), { channel: 'N8N_WEBHOOK' })).toBe('REVIEW_REQUIRED');
}, 12000);

it('keeps curated examples separate from submissions, private seeds, votes and outreach', async () => {
  const before = (await request(app).get('/api/issues')).body.data.pagination.total;
  const people = await User.create([1, 2].map(i => ({
    role: 'CONSUMER', isPractice: true, name: 'Test person ' + i,
    email: 'practice' + i + '@testing.invalid', password: 'test-only',
  })));
  await Issue.create({ ...data, reporterId: owner._id, isSample: true, outreachDemo: true });
  expect(await provisionComplaintExamples()).toBe(4);
  expect(await provisionComplaintExamples()).toBe(0);
  const examples = await Issue.find({ exampleKey: { $exists: true } });
  expect(examples).toHaveLength(4);
  for (const user of people) {
    const mine = (await request(app).get('/api/issues/mine').set('Authorization', auth(user)).expect(200)).body.data;
    expect(mine.issues.filter(x => x.exampleKey)).toHaveLength(2);
  }
  const feed = async query => (await request(app).get('/api/issues?' + query).expect(200)).body.data;
  expect((await feed('')).examples).toBeUndefined();
  const result = await feed('includeExamples=true&scope=GENERAL');
  expect(result.examples).toHaveLength(4);
  expect((await feed('includeExamples=true')).pagination.total).toBe(before);
  expect(result.issues.every(row => !row.isSample)).toBe(true);
  for (const item of result.examples) {
    expect(Object.keys(item).sort()).toEqual(['category', 'description', 'descriptionHi', 'desiredOutcome', 'desiredOutcomeHi', 'title', 'titleHi']);
    expect(item.titleHi).toMatch(/[अ-ह]/);
  }
  expect((await feed('includeExamples=true&category=EDUCATION_ADMIN')).examples).toHaveLength(1);
  for (const query of ['scope=LOCAL', 'page=2', 'q=portal', 'resolvedOnly=true']) {
    expect((await feed('includeExamples=true&' + query)).examples).toHaveLength(0);
  }
  const sample = examples[0];
  const reporter = people.find(u => u._id.equals(sample.reporterId));
  const path = '/api/issues/' + sample._id;
  await request(app).get(path).expect(404);
  const detail = (await request(app).get(path).set('Authorization', auth(reporter)).expect(200)).body.data;
  expect(detail.viewer).toMatchObject({ canSupport: false, canEscalate: false });
  await expect(transitionIssue(sample._id, 'ACKNOWLEDGED', actor)).rejects.toMatchObject({ code: 'READ_ONLY_EXAMPLE' });
  await request(app).post(path + '/support').set('Authorization', auth(owner))
    .send({ idempotencyKey: crypto.randomUUID() }).expect(404);
  const filter = { issueId: { $in: examples.map(x => x._id) } };
  expect(await IssueUpdate.countDocuments(filter)).toBe(4);
  expect(await DispatchLog.countDocuments(filter)).toBe(0);
  expect(await SocialPost.countDocuments(filter)).toBe(0);
});
