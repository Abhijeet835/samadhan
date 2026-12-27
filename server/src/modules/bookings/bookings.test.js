import { practiceCredentials, provisionPractice } from '../../seed/practice.js';
import { isPreviewAccount } from '../users/sample.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';

import app from '../../app.js';
import User from '../users/user.model.js';
import Helper from '../helpers/helper.model.js';
import Settings from '../wallet/settings.model.js';
import Booking from './booking.model.js';
import { getServiceDay } from './booking.slots.js';
import { expireUnansweredBookings } from './booking.service.js';
import Issue from '../issues/issue.model.js';
import Wallet from '../wallet/wallet.model.js';
import WalletTxn from '../wallet/walletTxn.model.js';
import AuditLog from '../tiers/auditLog.model.js';
import Notification from '../notifications/notification.model.js';
import { chargeWallet, ensureDefaultSettings, ensureWallet } from '../wallet/wallet.service.js';
import { createTokenPayload, generateAccessToken } from '../../utils/jwt.util.js';

let replSet;

const randPhone = () => `9${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`;
const randEmail = () => `t${Date.now()}${Math.random().toString(36).slice(2)}@test.local`;

const makeFundedUser = async ({ role = 'CONSUMER', balancePaise = 100000 } = {}) => {
  const user = await User.create({
    name: `${role} Test`,
    email: randEmail(),
    password: 'Password@123',
    phone: randPhone(),
    role,
  });
  await ensureWallet(user._id);
  const delta = balancePaise - 5000;
  if (delta !== 0) {
    await chargeWallet({
      userId: user._id,
      type: delta > 0 ? 'TOPUP' : 'REPORT_FEE',
      amountPaise: delta,
      idempotencyKey: `seed:${user._id}`,
    });
  }
  return user;
};

const tokenFor = (user) => generateAccessToken(createTokenPayload(user));

const makeProviderListing = async ({ balancePaise = 5000 } = {}) => {
  const providerUser = await makeFundedUser({ role: 'PROVIDER', balancePaise });
  const helper = await Helper.create({
    userId: providerUser._id,
    displayName: 'Metro Appliance Care',
    phone: randPhone(),
    categories: ['APPLIANCE_REPAIR'],
    experienceYears: 6,
    bio: 'Reliable AC, fridge and washing machine repairs across the city.',
    priceHint: '₹400 visit',
    basePricePaise: 40000,
    serviceLocation: {
      type: 'Point',
      coordinates: [77.5946, 12.9716],
      city: 'Bengaluru',
      state: 'Karnataka',
      pincode: '560001',
    },
    radiusKm: 10,
    verificationStatus: 'VERIFIED',
    isAvailable: true,
    isHidden: false,
  });
  return { providerUser, helper };
};

beforeAll(async () => {
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
  await mongoose.connect(replSet.getUri());
  await Promise.all([Issue.init(), Helper.init(), Booking.init()]);
  await ensureDefaultSettings();
}, 300_000);

afterAll(async () => {
  await mongoose.disconnect();
  await replSet?.stop();
});

describe('Consumer & Provider roles normalization', () => {
  it('keeps legacy residents and the built-in preview administrator off the production site', () => {
    expect(isPreviewAccount({ email: 'consumer@samadhan.local' }, 'production')).toBe(true);
    expect(isPreviewAccount({ email: 'demo.admin@samadhan.local', role: 'ADMIN' }, 'production')).toBe(true);
    expect(isPreviewAccount({ email: 'consumer@samadhan.local' }, 'preview')).toBe(false);
    expect(isPreviewAccount({ email: 'member@school.test' }, 'production')).toBe(false);
  });

  it('registers CONSUMER/PROVIDER directly and maps legacy CITIZEN/HELPER cleanly', async () => {
    const consumerRes = await request(app).post('/api/auth/register').send({
      name: 'Demo Consumer User',
      email: randEmail(),
      password: 'Password@123',
      phone: randPhone(),
      role: 'CONSUMER',
    });
    expect(consumerRes.status).toBe(201);
    expect(consumerRes.body.data.user.role).toBe('CONSUMER');

    const legacyHelper = await User.create({
      name: 'Legacy Helper',
      email: randEmail(),
      password: 'Password@123',
      phone: randPhone(),
      role: 'HELPER',
    });
    expect(legacyHelper.role).toBe('PROVIDER');
  });
});

const tomorrow = () => getServiceDay().scheduledDate;
const appointment = (helper, more = {}) => ({
  helperId: String(helper._id), category: 'APPLIANCE_REPAIR',
  serviceTitle: 'Split AC jet servicing', scheduledDate: tomorrow(), timeSlot: '09:00 AM - 11:00 AM',
  serviceAddress: { address: '42 MG Road Indiranagar', city: 'Bengaluru', state: 'Karnataka', pincode: '560038' },
  idempotencyKey: `bk:${crypto.randomUUID()}`, ...more,
});
const auth = (user) => ({ Authorization: `Bearer ${tokenFor(user)}` });
const book = (user, body) => request(app).post('/api/bookings').set(auth(user)).send(body);
const change = (user, id, status) => request(app).post(`/api/bookings/${id}/transition`).set(auth(user)).send({ status });
const schedule = (user, helper) => request(app).get('/api/bookings/availability')
  .query({ helperId: String(helper._id) }).set(auth(user));

describe('Private booking tests', () => {
  it('keeps practice accounts, service searches, reviews and bookings separate', async () => {
    const accounts = practiceCredentials();
    expect(await provisionPractice(accounts)).toBe(4);
    expect(await provisionPractice(accounts)).toBe(0);
    const login = async ({ email, password }) => {
      const { body: { data } } = await request(app).post('/api/auth/login').send({ email, password }).expect(200);
      expect(data.user.isPractice).toBe(true);
      expect(data.user.phone).toBeUndefined();
      return data.user;
    };
    const [a, b, rides, repairs] = await Promise.all(accounts.map(login));
    const real = await makeFundedUser();
    const normal = await makeProviderListing();
    const directory = user => request(app).get('/api/helpers/search').set(auth(user));
    await request(app).post('/api/auth/register').send({
      email: 'member@try.samadhan.invalid', phone: randPhone(), password: 'Password@123', name: 'Cannot claim a test profile',
    }).expect(400);
    const results = await directory(a).expect(200);
    expect(results.body.data.items).toHaveLength(2);
    const repair = results.body.data.items.find(x => x.displayName === 'Test Repairs');
    expect(repair.isSample).toBe(true);
    expect((await directory(real)).body.data.items.every(x => !x.isPractice)).toBe(true);
    expect((await request(app).get('/api/helpers/search?isPractice=true')).body.data.items.every(x => !x.isPractice)).toBe(true);
    const path = '/api/helpers/' + repair._id;
    await request(app).get(path).expect(404);
    await request(app).get(path).set(auth(real)).expect(404);
    await request(app).get(path).set(auth(a)).expect(200);
    await request(app).post('/api/issues').set(auth(b)).send({}).expect(403);
    await request(app).post('/api/helpers').set(auth(b)).send({}).expect(403);
    await request(app).post(path + '/connect').set(auth(a)).expect(403);
    await request(app).patch('/api/helpers/me').set(auth(repairs)).send({ isAvailable: true }).expect(200);
    await book(a, appointment(normal.helper)).expect(409);
    const visit = () => appointment(repair, { serviceAddress: { address: 'Test Gate A', city: 'Ranchi', state: 'Jharkhand' } });
    await book(real, visit()).expect(409);
    const booking = (await book(a, visit()).expect(201)).body.data.booking;
    await book(b, visit()).expect(409);
    await change(rides, booking._id, 'ACCEPTED').expect(403);
    await change(repairs, booking._id, 'ACCEPTED').expect(200);
    const detail = '/api/bookings/' + booking._id;
    for (const actor of [repairs, a]) expect((await request(app).get(detail).set(auth(actor))).body.data.booking.contactPhone).toBeUndefined();
    await Booking.updateOne({ _id: booking._id }, { $set: { startsAt: new Date(Date.now() - 2000) } });
    await change(repairs, booking._id, 'IN_PROGRESS').expect(200);
    await change(repairs, booking._id, 'AWAITING_CONFIRMATION').expect(200);
    await change(a, booking._id, 'COMPLETED').expect(200);
    await request(app).post(path + '/review').set(auth(a)).send({ rating: 4, comment: 'Practice appointment' }).expect(201);
    expect((await directory(real)).body.data.items.some(x => x._id === repair._id)).toBe(false);
  }, 35000);
});

describe('Direct appointments', () => {
  it('uses Indian time, including local midnight and the start of each slot', () => {
    const now = Date.parse('2031-01-01T18:30:00Z');
    expect(getServiceDay(undefined, now)).toMatchObject({ today: '2031-01-02', scheduledDate: '2031-01-03' });
    expect(getServiceDay('2031-01-02', now + 7 * 3600_000).slots[0].available).toBe(false);
    expect(() => getServiceDay('2031-02-29', now)).toThrow();
    expect(() => getServiceDay('2031-04-04', now)).toThrow();
  });

  it('rejects invalid requests and treats the provider listing as the source of truth', async () => {
    const { providerUser, helper } = await makeProviderListing();
    const consumer = await makeFundedUser({ balancePaise: 0 });
    expect((await request(app).post('/api/bookings').send(appointment(helper))).status).toBe(401);
    expect((await book(providerUser, appointment(helper))).body.error.code).toBe('CANNOT_BOOK_SELF');
    for (const [patch, code] of [
      [{ amountPaise: 100 }, 'BOOKING_PRICE_CHANGED'],
      [{ category: 'PAINTER' }, 'BOOKING_CATEGORY_INVALID'],
      [{ timeSlot: 'tomorrow' }, 'BOOKING_SLOT_INVALID'],
      [{ serviceAddress: { city: 'Mumbai', address: 'Main Road' } }, 'BOOKING_AREA_INVALID'],
      [{ serviceTitle: '    ' }, 'VALIDATION_ERROR'],
    ]) {
      expect((await book(consumer, appointment(helper, patch))).body.error.code).toBe(code);
    }
    expect(await Booking.countDocuments({ helperId: helper._id })).toBe(0);
    const response = await book(consumer, appointment(helper));
    expect(response.status).toBe(201);
    expect(response.body.data.booking).toMatchObject({
      amountPaise: 40000, paymentStatus: 'DIRECT', commissionPaise: 0, providerPayoutPaise: 0,
    });
    expect(await WalletTxn.countDocuments({ bookingId: response.body.data.booking._id })).toBe(0);
  });

  it('keeps prices and working hours when availability is toggled, and enforces hours at submit', async () => {
    const { helper, providerUser } = await makeProviderListing();
    const customer = await makeFundedUser();
    const settings = { hours: [14], weekdays: [0, 1, 2, 3, 4, 5, 6] };
    const patch = (body) => request(app).patch('/api/helpers/me').set(auth(providerUser)).send(body);
    expect((await patch({ basePricePaise: 72400, radiusKm: 14, schedule: settings })).status).toBe(200);
    expect((await patch({ isAvailable: false })).status).toBe(200);
    const res = await patch({ isAvailable: true });
    expect(res.body.data.helper).toMatchObject({ basePricePaise: 72400, radiusKm: 14, schedule: settings });
    const day = (await schedule(customer, helper)).body.data;
    expect(day.slots.filter(slot => slot.available)).toHaveLength(1);
    expect((await book(customer, appointment(helper))).body.error.code).toBe('BOOKING_SLOT_INVALID');
    const slot = day.slots.find(s => s.available);
    const booked = await book(customer, appointment(helper, { scheduledDate: day.scheduledDate, timeSlot: slot.label }));
    expect(booked.body.data.booking.amountPaise).toBe(72400);
    expect(Date.parse(booked.body.data.booking.respondBy)).toBeLessThanOrEqual(Date.now() + 86400000);
    expect((await patch({ schedule: { hours: [3], weekdays: [8] } })).status).toBe(400);
  });

  it('returns one reservation across parallel retries and refuses a changed request', async () => {
    const { helper } = await makeProviderListing();
    const consumer = await makeFundedUser();
    const body = appointment(helper);
    const responses = await Promise.all([book(consumer, body), book(consumer, body)]);
    expect(responses.map((r) => r.status).sort()).toEqual([200, 201]);
    expect(responses[0].body.data.booking._id).toBe(responses[1].body.data.booking._id);
    expect((await book(consumer, { ...body, notes: 'Other task' })).body.error.code).toBe('IDEMPOTENCY_KEY_CONFLICT');
    expect((await book(await makeFundedUser(), body)).status).toBe(409);
  });

  it('serializes competing customers, releases cancelled slots, and expires unanswered requests once', async () => {
    const { helper, providerUser } = await makeProviderListing();
    const users = await Promise.all([makeFundedUser(), makeFundedUser(), makeFundedUser()]);
    const results = await Promise.all(users.map((u) => book(u, appointment(helper))));
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409]);
    const winner = results.findIndex((r) => r.status === 201);
    const { _id } = results[winner].body.data.booking;
    expect((await schedule(users[0], helper)).body.data.slots[1].available).toBe(false);
    expect((await change(providerUser, _id, 'ACCEPTED')).status).toBe(200);
    expect((await change(users[winner], _id, 'CANCELLED')).body.data.booking.paymentStatus).toBe('DIRECT');
    expect((await schedule(users[0], helper)).body.data.slots[1].available).toBe(true);
    const fresh = await book(users[0], appointment(helper));
    expect(fresh.status).toBe(201);
    const later = new Date(Date.parse(fresh.body.data.booking.startsAt) + 1000);
    const expired = await Promise.all([expireUnansweredBookings(later), expireUnansweredBookings(later)]);
    expect(expired.reduce((x, y) => x + y)).toBeGreaterThan(0);
    expect((await Booking.findById(fresh.body.data.booking._id)).status).toBe('EXPIRED');
    expect((await change(providerUser, fresh.body.data.booking._id, 'ACCEPTED')).status).toBe(409);
    expect(await WalletTxn.countDocuments({ bookingId: _id })).toBe(0);
  });

  it('prevents a customer from reserving two providers at once and frees expired requests on demand', async () => {
    const customer = await makeFundedUser();
    const providers = await Promise.all([makeProviderListing(), makeProviderListing()]);
    const results = await Promise.all(providers.map(p => book(customer, appointment(p.helper))));
    expect(results.map(r => r.status).sort()).toEqual([201, 409]);
    const loser = providers[results.findIndex(r => r.status === 409)].helper;
    expect((await schedule(customer, loser)).body.data.slots[1].available).toBe(false);
    const { _id } = results.find(r => r.status === 201).body.data.booking;
    await Booking.updateOne({ _id }, { $set: { respondBy: new Date(Date.now() - 1000) } });
    expect((await schedule(customer, loser)).body.data.slots[1].available).toBe(true);
    await book(customer, appointment(loser)).expect(201);
    expect((await Booking.findById(_id)).status).toBe('EXPIRED');
    expect(await Notification.countDocuments({ dedupeKey: 'booking:expired:' + _id })).toBe(1);
  });

  it('rechecks provider hours and service area on acceptance, preserving the original quoted amount', async () => {
    const customer = await makeFundedUser();
    const { helper, providerUser } = await makeProviderListing();
    const { _id } = (await book(customer, appointment(helper))).body.data.booking;
    const patch = fields => Helper.updateOne({ _id: helper._id }, { $set: fields });
    await patch({ 'schedule.hours': [14], basePricePaise: 80000 });
    expect((await change(providerUser, _id, 'ACCEPTED')).body.error.code).toBe('BOOKING_SLOT_INVALID');
    await patch({ 'schedule.hours': [9], 'serviceLocation.city': 'Mumbai' });
    expect((await change(providerUser, _id, 'ACCEPTED')).body.error.code).toBe('BOOKING_AREA_INVALID');
    await patch({ 'serviceLocation.city': 'Bengaluru' });
    expect((await change(providerUser, _id, 'ACCEPTED')).body.data.booking.amountPaise).toBe(40000);
  });

  it('restricts contact and actions by owner and requires customer confirmation before completion', async () => {
    const customer = await makeFundedUser();
    const { providerUser, helper } = await makeProviderListing();
    const response = await book(customer, appointment(helper));
    const id = response.body.data.booking._id;
    const detail = (u) => request(app).get(`/api/bookings/${id}`).set(auth(u));
    expect((await detail(await makeFundedUser())).status).toBe(403);
    const pending = (await request(app).get('/api/bookings/provider').set(auth(providerUser))).body.data.items[0];
    expect(pending.serviceAddress.address).toBeUndefined();
    expect(pending.contactPhone).toBeUndefined();
    expect(pending.idempotencyKey).toBeUndefined();
    expect((await change(customer, id, 'ACCEPTED')).status).toBe(409);
    expect((await change(providerUser, id, 'ACCEPTED')).status).toBe(200);
    expect((await detail(customer)).body.data.booking.contactPhone).toBe(helper.phone);
    expect((await detail(providerUser)).body.data.booking.contactPhone).toBe(customer.phone);
    expect((await change(providerUser, id, 'IN_PROGRESS')).body.error.code).toBe('BOOKING_NOT_STARTED');
    await Booking.updateOne({ _id: id }, { $set: { startsAt: new Date(Date.now() - 60_000) } });
    expect((await change(providerUser, id, 'IN_PROGRESS')).status).toBe(200);
    expect((await change(providerUser, id, 'COMPLETED')).status).toBe(409);
    expect((await change(providerUser, id, 'AWAITING_CONFIRMATION')).status).toBe(200);
    expect((await change(providerUser, id, 'COMPLETED')).status).toBe(409);
    expect((await change(customer, id, 'IN_PROGRESS')).status).toBe(200);
    expect((await change(providerUser, id, 'AWAITING_CONFIRMATION')).status).toBe(200);
    const done = await Promise.all([change(customer, id, 'COMPLETED'), change(customer, id, 'COMPLETED')]);
    expect(done.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await detail(providerUser)).body.data.booking.contactPhone).toBeUndefined();
    expect((await Helper.findById(helper._id)).bookingCount).toBe(1);
    expect(await WalletTxn.countDocuments({ bookingId: id })).toBe(0);
    expect(await AuditLog.countDocuments({ entityId: id, 'after.status': 'COMPLETED' })).toBe(1);
    expect((await request(app).get('/api/bookings/mine').set(auth(customer))).body.data.items[0].status).toBe('COMPLETED');
  });
});

describe('Global Mode: Dynamic importance limits, Pool Funds, Resolution & India States', () => {
  it('assigns SMALL/MEDIUM/LARGE thresholds dynamically and triggers EXPLOSION_TRIGGERED at limit', async () => {
    const reporter = await makeFundedUser({ balancePaise: 50000 });
    const resSmall = await request(app)
      .post('/api/issues')
      .set('Authorization', `Bearer ${tokenFor(reporter)}`)
      .send({
        title: 'Broken culvert cover near Sector 18 market',
        description: 'Open drain cover poses a daily hazard to pedestrians and two-wheelers.',
        category: 'BROKEN_ROADS',
        issueType: 'SOCIAL_EXPLOSION',
        importance: 'SMALL',
        location: { coordinates: [77.321, 28.57], address: 'Sector 18', city: 'Noida', state: 'Uttar Pradesh', pincode: '201301' },
        idempotencyKey: `exp:${Math.random().toString(36).slice(2)}`,
      });
    expect(resSmall.status).toBe(201);
    const defaultSmall = resSmall.body.data.issue;
    expect(defaultSmall.thresholdTarget).toBe(25);
    expect(defaultSmall.explosionTriggered).toBe(false);

    const resLarge = await request(app)
      .post('/api/issues')
      .set('Authorization', `Bearer ${tokenFor(reporter)}`)
      .send({
        title: 'Establish AIIMS satellite medical campus for Bundelkhand region',
        description: 'Citizens currently travel over 220 km for tertiary trauma and oncology care.',
        category: 'PUBLIC_FACILITIES',
        issueType: 'SOCIAL_EXPLOSION',
        importance: 'LARGE',
        location: { coordinates: [78.5685, 25.4484], address: 'Civil Lines', city: 'Jhansi', state: 'Uttar Pradesh', pincode: '284001' },
        idempotencyKey: `exp:${Math.random().toString(36).slice(2)}`,
      });
    expect(resLarge.status).toBe(201);
    expect(resLarge.body.data.issue.thresholdTarget).toBe(100);

    // Lower threshold via settings to 5 so 4 additional supporters hit the limit atomically
    await Settings.updateOne({ key: 'smallIssueThreshold' }, { $set: { value: 5 } });
    const quickSmallRes = await request(app)
      .post('/api/issues')
      .set('Authorization', `Bearer ${tokenFor(reporter)}`)
      .send({
        title: 'Broken park bench near Sector 19 playground',
        description: 'Three wooden benches are splintered and unsafe for seniors and school kids.',
        category: 'PUBLIC_FACILITIES',
        issueType: 'SOCIAL_EXPLOSION',
        importance: 'SMALL',
        location: { coordinates: [77.335, 28.58], address: 'Sector 19', city: 'Noida', state: 'Uttar Pradesh', pincode: '201301' },
        idempotencyKey: `exp:${Math.random().toString(36).slice(2)}`,
      });
    expect(quickSmallRes.status).toBe(201);
    const smallIssue = quickSmallRes.body.data.issue;
    expect(smallIssue.thresholdTarget).toBe(5);
    await Settings.updateOne({ key: 'smallIssueThreshold' }, { $set: { value: 25 } });

    // 4 additional supporters push supporterCount from 1 -> 5 == smallIssueThreshold
    const supporters = await Promise.all([1, 2, 3, 4].map(() => makeFundedUser({ balancePaise: 10000 })));
    let lastSupport;
    for (const s of supporters) {
      lastSupport = await request(app)
        .post(`/api/issues/${smallIssue._id}/support`)
        .set('Authorization', `Bearer ${tokenFor(s)}`)
        .send({ idempotencyKey: `sup:${Math.random().toString(36).slice(2)}` });
      expect(lastSupport.status).toBe(201);
    }
    expect(lastSupport.body.data.explosionTriggered).toBe(true);
    const reloaded = await Issue.findById(smallIssue._id).lean();
    expect(reloaded.explosionTriggered).toBe(true);
    expect(reloaded.supporterCount).toBe(5);
    expect(await AuditLog.countDocuments({ action: 'EXPLOSION_TRIGGERED', issueId: smallIssue._id })).toBe(1);
    let notifCount = 0;
    for (let attempt = 0; attempt < 20 && notifCount === 0; attempt++) {
      notifCount = await Notification.countDocuments({ userId: reporter._id, type: 'EXPLOSION_TRIGGERED' });
      if (notifCount === 0) await new Promise((r) => setTimeout(r, 50));
    }
    expect(notifCount).toBeGreaterThanOrEqual(1);
  });

  it('declines payments, records an NGO resolution without self-endorsement and lists 36 states and UTs', async () => {
    const reporter = await makeFundedUser({ balancePaise: 100000 });
    const contributor = await makeFundedUser({ balancePaise: 100000 });

    const report = {
      title: 'Street lighting for the hostel in Sikar',
      description: 'The college road has no working lights along the hostel approach.',
      category: 'EDUCATION_INFRA', importance: 'SMALL',
      location: { coordinates: [75.1398, 27.6094], address: 'College Link Rd', city: 'Sikar', state: 'Rajasthan', pincode: '332001' },
      idempotencyKey: crypto.randomUUID(),
    };
    const paid = await request(app).post('/api/issues').set(auth(reporter))
      .send({ ...report, issueType: 'POOL_FUNDS', fundingGoalPaise: 30000 });
    expect(paid.status).toBe(400);
    const create = await request(app).post('/api/issues').set(auth(reporter)).send(report);
    expect(create.status).toBe(201);
    const issue = create.body.data.issue;
    const paidSupport = await request(app).post(`/api/issues/${issue._id}/support`).set(auth(contributor))
      .send({ amountPaise: 30000, idempotencyKey: crypto.randomUUID() });
    expect(paidSupport.status).toBe(400);
    expect(await WalletTxn.countDocuments({ issueId: issue._id })).toBe(0);

    const resolveRes = await request(app)
      .post(`/api/issues/${issue._id}/resolve`)
      .set('Authorization', `Bearer ${tokenFor(reporter)}`)
      .send({
        solverType: 'NGO',
        organizationName: 'Gramin Jyoti Foundation',
        departmentOrLead: 'Clean Energy Wing',
        resolutionDetails: 'Installed and commissioned all six solar LED poles along the hostel stretch.',
        impactSummary: '450 students benefit from lit evening transit.',
        promotion: { enabled: true, tagline: 'Lighting rural India cleanly', badgeText: 'Verified NGO Partner', websiteUrl: 'https://example.org/gramin' },
      });
    expect(resolveRes.status).toBe(200);
    expect(resolveRes.body.data.issue.status).toBe('RESOLVED');
    expect(resolveRes.body.data.issue.resolution.organizationName).toBe('Gramin Jyoti Foundation');

    expect(resolveRes.body.data.issue.resolution.promotion.enabled).toBe(false);
    const timeline = await request(app).get(`/api/issues/${issue._id}`);
    expect(timeline.body.data.updates).toHaveLength(2);

    const partnersRes = await request(app).get('/api/issues/stats/partners');
    expect(partnersRes.status).toBe(200);
    expect(partnersRes.body.data.partners.some((p) => p.organizationName === 'Gramin Jyoti Foundation')).toBe(true);

    const locRes = await request(app).get('/api/issues/stats/locations?state=Rajasthan');
    expect(locRes.status).toBe(200);
    expect(locRes.body.data.overview.totalStatesAndUts).toBe(36);
    expect(locRes.body.data.states).toHaveLength(36);
    const raj = locRes.body.data.states.find((s) => s.state === 'Rajasthan');
    expect(raj.total).toBeGreaterThanOrEqual(1);
    expect(raj.resolved).toBeGreaterThanOrEqual(1);
  });

  it('enforces service-only Local categories, rejects past booking dates and unavailable providers', async () => {
    const meta = await request(app).get('/api/helpers/meta');
    expect(meta.status).toBe(200);
    expect(meta.body.data.categories).toEqual([
      'CAB_AUTO',
      'PLUMBER_ELECTRICIAN',
      'APPLIANCE_REPAIR',
      'GARAGE_MECHANIC',
      'HOUSE_CLEANING',
      'CARPENTER',
      'PAINTER',
      'PACKERS_MOVERS',
      'OTHER_LOCAL',
    ]);
    expect(meta.body.data.categories).not.toContain('GENERAL_STORE');
    expect(meta.body.data.categories).not.toContain('SWEETS_BAKERY');

    const consumer = await makeFundedUser({ balancePaise: 100000 });
    const { helper } = await makeProviderListing();

    const pastRes = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${tokenFor(consumer)}`)
      .send({
        helperId: String(helper._id),
        category: 'APPLIANCE_REPAIR',
        serviceTitle: 'AC gas refill check',
        scheduledDate: '2020-01-01',
        timeSlot: '09:00 AM - 11:00 AM',
        serviceAddress: { address: '12 Residency Road', city: 'Bengaluru', state: 'Karnataka', pincode: '560001' },
        idempotencyKey: `bk:${Math.random().toString(36).slice(2)}`,
      });
    expect(pastRes.status).toBe(400);
    expect(pastRes.body.error.code).toBe('BOOKING_DATE_INVALID');

    await Helper.updateOne({ _id: helper._id }, { $set: { isAvailable: false } });
    const unavailRes = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${tokenFor(consumer)}`)
      .send({
        helperId: String(helper._id),
        category: 'APPLIANCE_REPAIR',
        serviceTitle: 'AC gas refill check',
        scheduledDate: tomorrow(),
        timeSlot: '09:00 AM - 11:00 AM',
        serviceAddress: { address: '12 Residency Road', city: 'Bengaluru', state: 'Karnataka', pincode: '560001' },
        idempotencyKey: `bk:${Math.random().toString(36).slice(2)}`,
      });
    expect(unavailRes.status).toBe(409);
    expect(unavailRes.body.error.code).toBe('HELPER_UNAVAILABLE');
  });
});
