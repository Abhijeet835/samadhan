import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';

import app from '../../app.js';
import User from '../users/user.model.js';
import Settings from '../wallet/settings.model.js';
import Wallet from '../wallet/wallet.model.js';
import WalletTxn from '../wallet/walletTxn.model.js';
import { ensureDefaultSettings, ensureWallet } from '../wallet/wallet.service.js';
import ImageUpload from '../uploads/uploads.model.js';
import Issue from './issue.model.js';
import IssueSupport from './issueSupport.model.js';
import IssueUpdate from './issueUpdate.model.js';
import { transitionIssue } from './issue.service.js';
import { createTokenPayload, generateAccessToken } from '../../utils/jwt.util.js';

let replSet;

const makeUser = async (overrides = {}) => {
  const user = await User.create({
    name: 'Test Citizen',
    email: `u${Date.now()}${Math.random().toString(36).slice(2)}@test.local`,
    password: 'Password@123',
    phone: `9${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`,
    ...overrides,
  });
  return user;
};

const tokenFor = (user) => generateAccessToken(createTokenPayload(user));

const issueBody = (overrides = {}) => ({
  title: 'Broken streetlight on MG Road',
  description: 'The streetlight outside number 42 has been dead for two weeks, making the lane unsafe at night.',
  category: 'STREETLIGHT',
  location: {
    // Spread reports kilometres apart so Phase 4 duplicate detection never
    // blocks unrelated tests; duplicate tests set explicit coordinates.
    coordinates: [77.5946 + (Math.random() - 0.5) * 0.4, 12.9716 + (Math.random() - 0.5) * 0.4],
    address: '42 MG Road',
    city: 'Bengaluru',
    state: 'Karnataka',
    pincode: '560001',
  },
  idempotencyKey: `report:${Math.random().toString(36).slice(2)}`,
  ...overrides,
});

/** Creates a citizen with a topped-up wallet (default balance 5000 + 10000). */
const makeFundedCitizen = async (balancePaise = 15000) => {
  const user = await makeUser();
  await ensureWallet(user._id); // 5000
  await Wallet.updateOne({ userId: user._id }, { $set: { balancePaise } });
  return user;
};

beforeAll(async () => {
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
  await mongoose.connect(replSet.getUri());
  await Issue.init();
  await ensureDefaultSettings();
});

afterAll(async () => {
  await mongoose.disconnect();
  await replSet?.stop();
});

describe('POST /api/issues — atomic free report', () => {
  it('creates issue + reporter vote + timeline without a wallet transaction', async () => {
    const user = await makeFundedCitizen();
    const res = await request(app)
      .post('/api/issues')
      .set('Authorization', `Bearer ${tokenFor(user)}`)
      .send(issueBody());

    expect(res.status).toBe(201);
    const issueId = res.body.data.issue._id;
    expect(res.body.data.issue).toMatchObject({ status: 'ACTIVE', tier: 0, fundPaise: 0, supporterCount: 1 });

    const wallet = await Wallet.findOne({ userId: user._id });
    expect(wallet.balancePaise).toBe(15000);

    const txn = await WalletTxn.findOne({ issueId, type: 'REPORT_FEE' });
    expect(txn).toBeNull();

    const support = await IssueSupport.findOne({ issueId, userId: user._id });
    expect(support).toMatchObject({ amountPaise: 0, isReporter: true });

    const updates = await IssueUpdate.find({ issueId });
    expect(updates).toHaveLength(1);
    expect(updates[0]).toMatchObject({ fromStatus: null, toStatus: 'ACTIVE' });
  });

  it('ignores stale fee settings on an upgraded database', async () => {
    await Settings.updateOne({ key: 'reportFeePaise' }, { $set: { value: 700 } });
    const user = await makeFundedCitizen();
    const res = await request(app)
      .post('/api/issues')
      .set('Authorization', `Bearer ${tokenFor(user)}`)
      .send(issueBody());
    expect(res.status).toBe(201);
    expect(res.body.data.issue.fundPaise).toBe(0);

    const wallet = await Wallet.findOne({ userId: user._id });
    expect(wallet.balancePaise).toBe(15000);
    await Settings.updateOne({ key: 'reportFeePaise' }, { $set: { value: 500 } });
  });

  it('works with a low historical balance', async () => {
    const user = await makeUser();
    await ensureWallet(user._id);
    await Wallet.updateOne({ userId: user._id }, { $set: { balancePaise: 400 } });

    const before = await Issue.countDocuments();
    const res = await request(app)
      .post('/api/issues')
      .set('Authorization', `Bearer ${tokenFor(user)}`)
      .send(issueBody());

    expect(res.status).toBe(201);
    expect(await Issue.countDocuments()).toBe(before + 1);
    expect(await Wallet.findOne({ userId: user._id })).toMatchObject({ balancePaise: 400 });
  });

  it('replays the same idempotencyKey without charging twice', async () => {
    const user = await makeFundedCitizen();
    const token = tokenFor(user);
    const body = issueBody();

    const first = await request(app).post('/api/issues').set('Authorization', `Bearer ${token}`).send(body);
    const second = await request(app).post('/api/issues').set('Authorization', `Bearer ${token}`).send(body);

    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    expect(second.body.data.issue._id).toBe(first.body.data.issue._id);
    expect(await Wallet.findOne({ userId: user._id })).toMatchObject({ balancePaise: 15000 });
    expect(await Issue.countDocuments({ title: body.title, reporterId: user._id })).toBe(1);
    expect(await WalletTxn.countDocuments({ type: 'REPORT_FEE', issueId: first.body.data.issue._id })).toBe(0);
    const changed = await request(app).post('/api/issues').set('Authorization', `Bearer ${token}`).send({ ...body, title: 'A different issue' });
    expect(changed.body.error.code).toBe('IDEMPOTENCY_KEY_CONFLICT');
    const other = await request(app).post('/api/issues').set('Authorization', `Bearer ${tokenFor(await makeUser())}`).send(body);
    expect(other.body.error.code).toBe('IDEMPOTENCY_KEY_CONFLICT');
  });

  it('rejects unauthenticated reports and invalid payloads', async () => {
    expect((await request(app).post('/api/issues').send(issueBody())).status).toBe(401);

    const user = await makeFundedCitizen();
    const bad = await request(app)
      .post('/api/issues')
      .set('Authorization', `Bearer ${tokenFor(user)}`)
      .send(issueBody({ title: 'ab' }));
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('GET /api/issues — feed', () => {
  it('filters by category/status, sorts, paginates and hides REJECTED', async () => {
    const user = await makeFundedCitizen(100000);
    const token = tokenFor(user);
    const created = [];
    for (const category of ['ROAD', 'ROAD', 'GARBAGE']) {
      const res = await request(app).post('/api/issues').set('Authorization', `Bearer ${token}`).send(issueBody({ category }));
      created.push(res.body.data.issue._id);
    }
    await transitionIssue(created[2], 'REJECTED', { userId: (await makeUser({ role: 'ADMIN' }))._id.toString(), role: 'ADMIN' }, 'Spam report received');

    const all = await request(app).get('/api/issues?page=1&limit=10&sort=latest');
    expect(all.status).toBe(200);
    const ids = all.body.data.issues.map((i) => i._id);
    expect(ids).not.toContain(created[2]); // REJECTED hidden
    expect(ids).toContain(created[0]);

    const roads = await request(app).get('/api/issues?category=ROAD');
    expect(roads.body.data.issues.every((i) => i.category === 'BROKEN_ROADS')).toBe(true);
    expect(roads.body.data.pagination.limit).toBe(12);

    const page1 = await request(app).get('/api/issues?page=1&limit=1');
    expect(page1.body.data.issues).toHaveLength(1);
    expect(page1.body.data.pagination.totalPages).toBeGreaterThan(1);

    const badSort = await request(app).get('/api/issues?sort=bogus');
    expect(badSort.status).toBe(400);
  });

  it('serves public metadata for the wizard', async () => {
    const res = await request(app).get('/api/issues/meta');
    expect(res.status).toBe(200);
    expect(res.body.data.reportFeePaise).toBe(0);
    expect(res.body.data.categories).toContain('PUBLIC_FACILITIES');
  });
});

describe('GET /api/issues/:id — detail', () => {
  it('returns issue + timeline + viewer context', async () => {
    const reporter = await makeFundedCitizen();
    const create = await request(app).post('/api/issues').set('Authorization', `Bearer ${tokenFor(reporter)}`).send(issueBody());
    const issueId = create.body.data.issue._id;

    const anon = await request(app).get(`/api/issues/${issueId}`);
    expect(anon.status).toBe(200);
    expect(anon.body.data.viewer).toMatchObject({ isAuthenticated: false, isReporter: false, hasSupported: false });

    const asReporter = await request(app).get(`/api/issues/${issueId}`).set('Authorization', `Bearer ${tokenFor(reporter)}`);
    expect(asReporter.body.data.viewer).toMatchObject({ isAuthenticated: true, isReporter: true, hasSupported: true });
    expect(asReporter.body.data.updates).toHaveLength(1);

    const missing = await request(app).get(`/api/issues/${new mongoose.Types.ObjectId()}`);
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('ISSUE_NOT_FOUND');

    const badId = await request(app).get('/api/issues/not-an-id');
    expect(badId.status).toBe(400);
  });
});

describe('transitionIssue — lifecycle state machine', () => {
  const createFreshIssue = async () => {
    const reporter = await makeFundedCitizen();
    const res = await request(app).post('/api/issues').set('Authorization', `Bearer ${tokenFor(reporter)}`).send(issueBody());
    return { reporter, issueId: res.body.data.issue._id };
  };

  it('allows the admin chain ACTIVE → ACKNOWLEDGED → IN_PROGRESS → RESOLVED → CLOSED with timeline rows', async () => {
    const { issueId } = await createFreshIssue();
    const admin = await makeUser({ role: 'ADMIN' });
    const actor = { userId: admin._id.toString(), role: 'ADMIN' };

    for (const status of ['ACKNOWLEDGED', 'IN_PROGRESS', 'RESOLVED', 'CLOSED']) {
      const updated = await transitionIssue(issueId, status, actor, `moving to ${status}`);
      expect(updated.status).toBe(status);
    }

    const issue = await Issue.findById(issueId);
    expect(issue.resolvedAt).toBeInstanceOf(Date);
    const updates = await IssueUpdate.find({ issueId }).sort({ createdAt: 1 });
    expect(updates).toHaveLength(5); // creation + 4 transitions
    expect(updates.map((u) => u.toStatus)).toEqual(['ACTIVE', 'ACKNOWLEDGED', 'IN_PROGRESS', 'RESOLVED', 'CLOSED']);
  });

  it('rejects invalid transitions and terminal states', async () => {
    const { issueId } = await createFreshIssue();
    const admin = { userId: (await makeUser({ role: 'ADMIN' }))._id.toString(), role: 'ADMIN' };

    await expect(transitionIssue(issueId, 'CLOSED', admin, '')).rejects.toMatchObject({ code: 'INVALID_TRANSITION' });
    await transitionIssue(issueId, 'REJECTED', admin, 'Spam report received');
    await expect(transitionIssue(issueId, 'ACTIVE', admin, '')).rejects.toMatchObject({ code: 'INVALID_TRANSITION' });

    const issue = await Issue.findById(issueId);
    expect(issue.status).toBe('REJECTED');
  });

  it('rejection refunds every contribution and zeroes the fund', async () => {
    const reporter = await makeFundedCitizen();
    const token = tokenFor(reporter);
    const res = await request(app).post('/api/issues').set('Authorization', `Bearer ${token}`).send(issueBody());
    const issueId = res.body.data.issue._id;
    // Model a pre-upgrade issue with a real outstanding ledger entry.
    await Wallet.updateOne({ userId: reporter._id }, { $inc: { balancePaise: -500 } });
    await Issue.updateOne({ _id: issueId }, { $set: { fundPaise: 500 } });
    await IssueSupport.updateOne({ issueId }, { $set: { amountPaise: 500 } });
    expect(await Wallet.findOne({ userId: reporter._id })).toMatchObject({ balancePaise: 14500 });

    const admin = { userId: (await makeUser({ role: 'ADMIN' }))._id.toString(), role: 'ADMIN' };
    const rejected = await transitionIssue(issueId, 'REJECTED', admin, 'duplicate spam');
    expect(rejected.fundPaise).toBe(0);

    expect(await Wallet.findOne({ userId: reporter._id })).toMatchObject({ balancePaise: 15000 });
    const refund = await WalletTxn.findOne({ issueId, type: 'REFUND' });
    expect(refund.amountPaise).toBe(500);

    // Replaying the rejection path can never double-refund (REJECTED is terminal).
    await expect(transitionIssue(issueId, 'REJECTED', admin, 'again')).rejects.toMatchObject({ code: 'INVALID_TRANSITION' });
    expect(await WalletTxn.countDocuments({ issueId, type: 'REFUND' })).toBe(1);
  });

  it('enforces actor permissions: reporter may resolve but not acknowledge', async () => {
    const { reporter, issueId } = await createFreshIssue();
    const reporterActor = { userId: reporter._id.toString(), role: reporter.role };

    await expect(transitionIssue(issueId, 'ACKNOWLEDGED', reporterActor, '')).rejects.toMatchObject({ code: 'FORBIDDEN' });

    const resolved = await transitionIssue(issueId, 'RESOLVED', reporterActor, 'fixed already');
    expect(resolved.status).toBe('RESOLVED');
  });

  it('allows reporter reopen within 7 days and blocks it afterwards or for others', async () => {
    const { reporter, issueId } = await createFreshIssue();
    const reporterActor = { userId: reporter._id.toString(), role: reporter.role };
    const admin = { userId: (await makeUser({ role: 'ADMIN' }))._id.toString(), role: 'ADMIN' };

    await transitionIssue(issueId, 'RESOLVED', admin, '');
    const reopened = await transitionIssue(issueId, 'ACTIVE', reporterActor, 'not fixed');
    expect(reopened.status).toBe('ACTIVE');

    await transitionIssue(issueId, 'RESOLVED', admin, '');
    await Issue.updateOne({ _id: issueId }, { $set: { resolvedAt: new Date(Date.now() - 8 * 24 * 60 * 60 * 1000) } });
    await expect(transitionIssue(issueId, 'ACTIVE', reporterActor, '')).rejects.toMatchObject({ code: 'REOPEN_WINDOW_EXPIRED' });
    await expect(transitionIssue(issueId, 'ACTIVE', admin, '')).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('exposes transitions over HTTP with auth and ownership checks', async () => {
    const { reporter, issueId } = await createFreshIssue();
    const admin = await makeUser({ role: 'ADMIN' });

    const unauth = await request(app).post(`/api/issues/${issueId}/transition`).send({ status: 'ACKNOWLEDGED' });
    expect(unauth.status).toBe(401);

    const asReporter = await request(app)
      .post(`/api/issues/${issueId}/transition`)
      .set('Authorization', `Bearer ${tokenFor(reporter)}`)
      .send({ status: 'ACKNOWLEDGED' });
    expect(asReporter.status).toBe(403);
    expect(asReporter.body.error.code).toBe('FORBIDDEN');

    const asAdmin = await request(app)
      .post(`/api/issues/${issueId}/transition`)
      .set('Authorization', `Bearer ${tokenFor(admin)}`)
      .send({ status: 'ACKNOWLEDGED', note: 'Looking into it' });
    expect(asAdmin.status).toBe(200);
    expect(asAdmin.body.data.issue.status).toBe('ACKNOWLEDGED');
  });
});

describe('Bilingual EN/HI separation & shared Global access for Providers', () => {
  it('separates EN and HI feeds cleanly and projects bilingual issues in the selected language', async () => {
    const provider = await makeUser({ role: 'PROVIDER' });
    await ensureWallet(provider._id);
    const providerToken = tokenFor(provider);

    // Provider can report a Global issue in English-only and bilingual forms
    const enOnlyRes = await request(app)
      .post('/api/issues')
      .set('Authorization', `Bearer ${providerToken}`)
      .send(issueBody({
        title: 'Provider-reported English streetlamp outage',
        description: 'Three lamps along the service road are completely dark after 7 PM.',
        language: 'en',
        location: { coordinates: [77.71, 12.91], address: 'Service Road East', city: 'Bengaluru', state: 'Karnataka', pincode: '560037' },
      }));
    expect(enOnlyRes.status).toBe(201);
    expect(enOnlyRes.body.data.issue.issueLang).toBe('en');

    const hiOnlyRes = await request(app)
      .post('/api/issues')
      .set('Authorization', `Bearer ${providerToken}`)
      .send(issueBody({
        title: 'बिजली के खंभे पर खुला तार खतरा बना रहा है',
        description: 'मुख्य बाज़ार के पास खंभे से लटकते खुले तारों से राहगीरों को करंट का खतरा बना हुआ है।',
        language: 'hi',
        location: { coordinates: [77.78, 12.88], address: 'मुख्य बाज़ार मार्ग', city: 'Ranchi', state: 'Jharkhand', pincode: '834001' },
      }));
    expect(hiOnlyRes.status).toBe(201);
    expect(hiOnlyRes.body.data.issue.issueLang).toBe('hi');

    const bilingualRes = await request(app)
      .post('/api/issues')
      .set('Authorization', `Bearer ${providerToken}`)
      .send(issueBody({
        title: 'Bilingual drainage blockade near Bus Stand',
        description: 'Blocked stormwater inlet leaves ankle-deep water outside bus terminal gates daily.',
        titleHi: 'बस स्टैंड के पास नाली जाम की समस्या',
        descriptionHi: 'बस टर्मिनल के बाहर बरसाती नाली बंद होने से रोज़ाना जलभराव की समस्या रहती है।',
        language: 'en',
        location: { coordinates: [77.82, 12.84], address: 'Terminal Gate 2', city: 'Jaipur', cityHi: 'जयपुर', state: 'Rajasthan', pincode: '302001' },
      }));
    expect(bilingualRes.status).toBe(201);

    // Unfiltered requests include both languages without duplicating pins or totals.
    const pins = (await request(app).get('/api/issues/map').expect(200)).body.data.items;
    const ids = [enOnlyRes, hiOnlyRes, bilingualRes].map(res => res.body.data.issue._id);
    expect(pins.filter(pin => ids.includes(pin._id))).toHaveLength(3);
    expect(pins.find(pin => pin._id === ids[2])).toMatchObject({
      title: 'Bilingual drainage blockade near Bus Stand', titleHi: 'बस स्टैंड के पास नाली जाम की समस्या',
      city: 'Jaipur', cityHi: 'जयपुर',
    });
    const { areas } = (await request(app).get('/api/issues/stats/locations?state=Rajasthan').expect(200)).body.data;
    expect(areas).toContainEqual(expect.objectContaining({ city: 'Jaipur', cityHi: 'जयपुर', total: 1 }));

    const enFeed = await request(app).get('/api/issues?lang=en&limit=50');
    expect(enFeed.status).toBe(200);
    const enTitles = enFeed.body.data.issues.map((i) => i.title);
    expect(enTitles).toContain('Provider-reported English streetlamp outage');
    expect(enTitles).toContain('Bilingual drainage blockade near Bus Stand');
    expect(enTitles).not.toContain('बिजली के खंभे पर खुला तार खतरा बना रहा है');

    const hiFeed = await request(app).get('/api/issues?lang=hi&limit=50');
    expect(hiFeed.status).toBe(200);
    const hiTitles = hiFeed.body.data.issues.map((i) => i.title);
    expect(hiTitles).toContain('बिजली के खंभे पर खुला तार खतरा बना रहा है');
    expect(hiTitles).toContain('बस स्टैंड के पास नाली जाम की समस्या');
    expect(hiTitles).not.toContain('Provider-reported English streetlamp outage');
    expect(hiTitles).not.toContain('Bilingual drainage blockade near Bus Stand');

    // Search matches Hindi titles in lang=hi mode and excludes English-only hits
    const hiSearch = await request(app).get(`/api/issues?lang=hi&q=${encodeURIComponent('बस स्टैंड')}`);
    expect(hiSearch.status).toBe(200);
    expect(hiSearch.body.data.issues).toHaveLength(1);
    expect(hiSearch.body.data.issues[0].title).toBe('बस स्टैंड के पास नाली जाम की समस्या');
  });
});

describe('Report attachments', () => {
  it('accepts only distinct images uploaded by the author', async () => {
    const user = await makeUser();
    const other = await makeUser();
    const url = 'https://res.cloudinary.com/example/image/upload/asset.jpg';
    const post = (author, photos) => request(app).post('/api/issues')
      .set('Authorization', 'Bearer ' + tokenFor(author)).send(issueBody({ photos }));
    expect((await post(user, [url])).body.error.code).toBe('IMAGE_NOT_OWNED');
    await ImageUpload.create({ owner: user._id, url });
    expect((await post(other, [url])).body.error.code).toBe('IMAGE_NOT_OWNED');
    expect((await post(user, [url, url])).status).toBe(400);
    expect((await post(user, [url])).status).toBe(201);
  });
});
