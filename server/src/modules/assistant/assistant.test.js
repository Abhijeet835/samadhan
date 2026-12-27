import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import app from '../../app.js';
import User from '../users/user.model.js';
import Helper from '../helpers/helper.model.js';
import Issue from '../issues/issue.model.js';
import Booking from '../bookings/booking.model.js';
import AiUsage from '../issues/aiUsage.model.js';
import RequestBucket from '../../middleware/rateLimit.model.js';
import { ensureDefaultSettings, getImportanceThresholds } from '../wallet/wallet.service.js';
import { createTokenPayload, generateAccessToken } from '../../utils/jwt.util.js';
import { evaluateOutreach } from '../tiers/outreach.service.js';

vi.mock('../../config/env.js', async importOriginal => {
  const mod = await importOriginal();
  return { ...mod, env: { ...mod.env, geminiApiKey: 'fixture', aiChatDailyLimit: 2, aiDailyLimit: 8 } };
});

let db, owner, rider, listing;
const send = (message, extra = {}) => request(app).post('/api/assistant/chat').send({ message, ...extra });
const auth = user => 'Bearer ' + generateAccessToken(createTokenPayload(user));
const model = data => Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(data) }] } }] });
const fetchStub = vi.fn();

beforeAll(async () => {
  db = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(db.getUri());
  await ensureDefaultSettings();
  owner = await User.create({ role: 'PROVIDER', name: 'Test Owner', email: 'owner@testing.invalid', password: 'test-only', phone: '9100000001' });
  rider = await User.create({ name: 'Test Member', email: 'member@testing.invalid', password: 'test-only', phone: '9100000002' });
  listing = await Helper.create({
    userId: owner._id, displayName: 'Approved test listing', phone: owner.phone, servesBitMesra: true,
    categories: ['CAB_AUTO'], bio: 'Integration fixture available only in a temporary database.',
    serviceLocation: { type: 'Point', coordinates: [85.43, 23.41], city: 'Ranchi', state: 'Jharkhand' },
    verificationStatus: 'VERIFIED', isSample: false,
  });
  await Booking.create({
    helperId: listing._id, consumerId: rider._id, providerUserId: owner._id, category: 'CAB_AUTO',
    status: 'ACCEPTED', serviceTitle: 'Private ride', serviceAddress: { address: 'Never include this address' },
    amountPaise: 25000, paymentStatus: 'DIRECT', providerPayoutPaise: 0, commissionPaise: 0,
    commissionRatePercent: 0, idempotencyKey: 'private-ride-fixture', scheduledDate: '2031-01-15', timeSlot: '07:00 AM - 09:00 AM',
  });
  vi.stubGlobal('fetch', fetchStub);
}, 240000);
beforeEach(async () => {
  fetchStub.mockReset();
  await Promise.all([RequestBucket.deleteMany({}), AiUsage.deleteMany({})]);
});
afterAll(async () => {
  vi.unstubAllGlobals();
  await mongoose.disconnect();
  await db?.stop();
});

describe('Samadhan assistant', () => {
  it('carries only confirmed filters into a Hindi follow-up and reads live availability', async () => {
    const first = await send('Find a plumber at BIT Mesra');
    expect(first.body.data).toMatchObject({ source: 'LOCAL', kind: 'NO_MATCHES', total: 0 });
    const second = await send('और कैब?', { language: 'hi', context: first.body.data.context });
    expect(second.body.data).toMatchObject({ kind: 'MATCHES', context: { area: 'BIT Mesra', category: 'CAB_AUTO' }, total: 1 });
    expect(second.body.data.providers[0].id).toBe(String(listing._id));
    expect(second.text).not.toContain(owner.phone);
    expect((await send('Cab in Mumbai')).body.data.kind).toBe('NO_MATCHES');
    expect((await send('Need a cab')).body.data.kind).toBe('ASK_AREA');
    expect(fetchStub).not.toHaveBeenCalled();
  });

  it('gives explicit services priority over a misrouted campus plan, including follow-ups', async () => {
    const route = { topic: 'CAMPUS', category: 'NONE', issueCategory: 'NONE', followUp: false, secondary: 'NONE' };
    fetchStub.mockResolvedValueOnce(model(route)).mockResolvedValueOnce(model(route));
    const first = await send('Is there a plumber at BIT Mesra?', { useAI: true });
    expect(first.body.data).toMatchObject({ kind: 'NO_MATCHES', context: { topic: 'SERVICES', area: 'BIT Mesra' } });
    const second = await send('और कैब मिलेगी?', { language: 'hi', useAI: true, context: first.body.data.context });
    expect(second.body.data).toMatchObject({ kind: 'MATCHES', context: { topic: 'SERVICES', area: 'BIT Mesra', category: 'CAB_AUTO' } });
  });

  it('supports private status lookups without leaking contacts, notes or addresses', async () => {
    expect((await send('Track my bookings')).body.data.kind).toBe('SIGN_IN');
    const lookup = await send('My bookings', { useAI: true }).set('Authorization', auth(rider));
    expect(lookup.headers['cache-control']).toContain('no-store');
    expect(lookup.body.data).toMatchObject({ kind: 'MY_BOOKINGS', items: [{ status: 'ACCEPTED' }] });
    expect(lookup.text).not.toMatch(/910000000|Never include|Private ride|private-ride-fixture/);
    expect((await send('my reports').set('Authorization', auth(rider))).body.data.items).toEqual([]);
    expect((await send('my bookings').set('Authorization', 'Bearer invalid')).status).toBe(401);
    expect(fetchStub).not.toHaveBeenCalled();
  });

  it('reads support goals and indicates preview mode', async () => {
    const response = await send('How does support work?');
    expect(response.body.data).toMatchObject({ kind: 'SUPPORT', targets: await getImportanceThresholds(), preview: true });
    expect((await send('सेवा शुल्क कितना है?')).body.data.kind).toBe('FEES');
  });

  it('recognises general grievances and escalation in both languages without requesting landmarks', async () => {
    for (const [message, category] of [
      ['My scholarship payment has been delayed for three months', 'SCHOLARSHIPS_BENEFITS'],
      ['The college has delayed fee refunds for our entire class', 'EDUCATION_ADMIN'],
      ['I disagree with the new public policy on applications', 'PUBLIC_POLICY'],
      ['मुझे इस साल की छात्रवृत्ति अभी तक नहीं मिली है', 'SCHOLARSHIPS_BENEFITS'],
      ['मेरा प्रमाण पत्र अभी तक जारी नहीं किया गया है', 'GOVERNMENT_SERVICES'],
    ]) {
      const result = (await send(message)).body.data;
      expect(result).toMatchObject({ kind: 'DRAFT', draft: { category, scope: 'GENERAL' } });
      expect(result.draft.missing).not.toContain('LANDMARK');
    }
    expect((await send('How do I escalate a scholarship complaint?')).body.data.kind).toBe('ESCALATION');
    expect((await send('My student ID 12345 has been blocked', { useAI: true })).body.data.kind).toBe('PRIVATE');
    expect(fetchStub).not.toHaveBeenCalled();
  });

  it('does not ask for details that the member already supplied', async () => {
    const description = 'University students have been waiting for transcripts for six weeks.';
    fetchStub.mockResolvedValueOnce(model({
      title: 'Transcripts delayed', description, category: 'EDUCATION_ADMIN', importance: 'MEDIUM', missing: ['SINCE', 'IMPACT'],
    }));
    const response = await send(description, { useAI: true });
    expect(response.body.data).toMatchObject({ source: 'GEMINI', draft: { scope: 'GENERAL', missing: [] } });
  });

  it('prepares a draft without publishing or reserving anything', async () => {
    const reply = await send('A pothole near the school gate has blocked the road since yesterday.');
    expect(reply.body.data).toMatchObject({ kind: 'DRAFT', draft: { category: 'BROKEN_ROADS' } });
    expect(await Issue.countDocuments()).toBe(0);
    expect(await Booking.countDocuments()).toBe(1);
  });

  it('rejects free-form history and keeps sensitive messages off external systems', async () => {
    expect((await send('anything', { context: { userId: owner._id } })).status).toBe(400);
    expect((await send(' '.repeat(2))).status).toBe(400);
    expect((await send('a'.repeat(601))).status).toBe(400);
    for (const privateText of ['mail me@example.org', 'phone 9800000000', 'My OTP is 452381', 'my address is house 5']) {
      expect((await send(privateText, { useAI: true })).body.data.kind).toBe('PRIVATE');
    }
    expect(fetchStub).not.toHaveBeenCalled();
  });

  it('limits model use, validates plans, recovers from failures and ignores suggested URLs', async () => {
    const route = { topic: 'SERVICES', category: 'CAB_AUTO', issueCategory: 'NONE', followUp: false, secondary: 'FEES' };
    fetchStub.mockResolvedValueOnce(model(route)).mockResolvedValueOnce(model({ ...route, url: 'https://example.org/invented' }));
    const response = await send('I need a lift from BIT Mesra', { useAI: true });
    expect(response.body.data).toMatchObject({ kind: 'MATCHES', source: 'GEMINI', related: 'FEES' });
    const prompt = JSON.parse(fetchStub.mock.calls[0][1].body).contents[0].parts[0].text;
    expect(prompt).not.toMatch(/Approved test listing|9100000001|Private ride/);
    expect((await send('cab at Mesra', { useAI: true })).body.data.source).toBe('LOCAL');
    expect((await send('cab at Mesra', { useAI: true })).body.data.source).toBe('LOCAL');
    expect(fetchStub).toHaveBeenCalledTimes(2);
    const usage = await AiUsage.findOne().lean();
    expect(usage).toMatchObject({ requests: 2, chatRequests: 2 });
    expect(JSON.stringify(usage)).not.toContain('Mesra');
  });

  it('falls back on network failure and rate-limits chat separately', async () => {
    fetchStub.mockRejectedValue(new Error('temporarily unavailable'));
    expect((await send('Ranchi plumber', { useAI: true })).body.data.kind).toBe('NO_MATCHES');
    for (let i = 0; i < 11; i++) expect((await send('Help')).status).toBe(200);
    expect((await send('Help')).status).toBe(429);
  });
});

it('keeps legacy samples out of results, maps, public details, supporters and outreach', async () => {
  const record = {
    reporterId: owner._id, isSample: true, title: 'Sample road report', category: 'BROKEN_ROADS', status: 'ACKNOWLEDGED',
    issueType: 'SOCIAL_EXPLOSION', thresholdTarget: 1, explosionTriggered: true, supporterCount: 1,
    location: { type: 'Point', coordinates: [85.43, 23.41], city: 'Ranchi' },
  };
  const { insertedId } = await Issue.collection.insertOne(record);
  try {
    expect((await send('Show issues in Ranchi')).body.data.total).toBe(0);
    for (const path of ['/api/issues', '/api/issues/map', '/api/issues/trending', '/api/issues/stats/locations']) {
      const response = await request(app).get(path);
      expect(response.status).toBe(200);
      expect(response.text).not.toContain(String(insertedId));
    }
    for (const path of ['', '/supporters', '/social']) expect((await request(app).get('/api/issues/' + insertedId + path)).status).toBe(404);
    expect(evaluateOutreach(record, { flagged: false, demo: false })).toBe('TARGET_PENDING');
  } finally { await Issue.deleteOne({ _id: insertedId }); }
});
