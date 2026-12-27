import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';

const { flags } = vi.hoisted(() => ({ flags: { enableMemberEmail: true, smtpHost: 'smtp.test', dispatchOverrideTo: '' } }));
vi.mock('../../config/env.js', async importOriginal => {
  const mod = await importOriginal();
  return { ...mod, env: { ...mod.env, ...flags, clientUrl: 'https://civic.test' } };
});

import app from '../../app.js';
import { env } from '../../config/env.js';
import { ensureDefaultSettings } from '../wallet/wallet.service.js';
import { setTransportFactory } from '../dispatch/dispatch.service.js';
import { deliverUpdates } from '../notifications/notification.email.service.js';
import { notifyUsers } from '../notifications/notification.service.js';
import Notification from '../notifications/notification.model.js';
import User from './user.model.js';
import AccountCode from './accountCode.model.js';

let replica;
const send = vi.fn();
const password = 'Example!2345';
const auth = token => ({ Authorization: 'Bearer ' + token });
const signUp = async (language = 'en') => {
  const data = {
    name: 'Example Local', password, language, email: crypto.randomUUID() + '@civic.test',
    phone: '9' + String(Math.random()).slice(2, 11).padStart(9, '1'),
  };
  const res = await request(app).post('/api/auth/register').send(data);
  expect(res.status).toBe(201);
  return res.body.data;
};
const getCode = () => send.mock.lastCall[0].text.match(/\d{6}/)[0];
const verify = async account => {
  const headers = auth(account.accessToken);
  const codeResponse = await request(app).post('/api/auth/email/request').set(headers);
  expect(codeResponse.body.data).toEqual({ requested: true });
  const body = { code: getCode() };
  const res = await request(app).post('/api/auth/email/verify').set(headers).send(body);
  expect(res.body.data.user).toMatchObject({ isEmailVerified: true, emailUpdates: true });
  return body;
};

beforeAll(async () => {
  replica = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(replica.getUri());
  await Promise.all([AccountCode.init(), User.init(), Notification.init(), ensureDefaultSettings()]);
});
afterAll(async () => { await mongoose.disconnect(); await replica.stop(); });
beforeEach(async () => {
  env.enableMemberEmail = true;
  send.mockReset().mockResolvedValue({ messageId: 'local-test' });
  setTransportFactory(() => ({ sendMail: send }));
  await Notification.deleteMany({});
});

describe('Account and email lifecycle', () => {
  it('distinguishes access from refresh and revokes old tokens on password change', async () => {
    const { accessToken, refreshToken } = await signUp();
    const me = token => request(app).get('/api/auth/me').set(auth(token));
    const refresh = token => request(app).post('/api/auth/refresh').set(auth(token));
    expect((await me(refreshToken)).status).toBe(401);
    expect((await refresh(accessToken)).status).toBe(401);
    expect((await refresh(refreshToken)).status).toBe(200);
    const changed = await request(app).post('/api/auth/change-password').set(auth(accessToken))
      .send({ currentPassword: password, newPassword: 'Next#word245' });
    expect(changed.status).toBe(200);
    expect((await me(accessToken)).status).toBe(401);
    expect((await refresh(refreshToken)).status).toBe(401);
    expect((await me(changed.body.data.accessToken)).status).toBe(200);
    expect((await me(changed.body.data.accessToken)).body.data.user).not.toHaveProperty('sessionVersion');
  });

  it('does not enable alerts until verification and consumes a code only once', async () => {
    const account = await signUp();
    const headers = auth(account.accessToken);
    const update = await request(app).patch('/api/auth/profile').set(headers).send({ emailUpdates: true });
    expect(update.body.error.code).toBe('EMAIL_NOT_VERIFIED');
    const body = await verify(account);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.lastCall[0].to).toBe(account.user.email);
    const replay = await request(app).post('/api/auth/email/verify').set(headers).send(body);
    expect(replay.body.error.code).toBe('EMAIL_CODE_INVALID');
  });

  it('limits resends and expires codes without exposing them through profile responses', async () => {
    const account = await signUp();
    const headers = auth(account.accessToken);
    const ask = () => request(app).post('/api/auth/email/request').set(headers);
    expect((await ask()).status).toBe(200);
    expect((await ask()).status).toBe(429);
    const code = getCode();
    const me = await request(app).get('/api/auth/me').set(headers);
    expect(me.body.data.user).not.toHaveProperty('hash');
    await AccountCode.updateOne({ userId: account.user._id }, { $set: { expiresAt: new Date(0) } });
    expect((await request(app).post('/api/auth/email/verify').set(headers).send({ code })).status).toBe(400);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('keeps recovery private and rotates credentials without accepting verification codes', async () => {
    const account = await signUp();
    const { email } = account.user;
    const old = await verify(account);
    const reset = code => request(app).post('/api/auth/password/reset').send({ email, code, newPassword: 'Changed!12345' });
    expect((await reset(old.code)).status).toBe(400);
    const ask = address => request(app).post('/api/auth/password/request').send({ email: address });
    expect((await ask('unknown@civic.test')).body).toEqual((await ask(email)).body);
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(2), { timeout: 3000 });
    const code = getCode();
    expect((await reset(code)).status).toBe(200);
    expect((await reset(code)).status).toBe(400);
    expect((await request(app).post('/api/auth/login').send({ email, password })).status).toBe(401);
    expect((await request(app).post('/api/auth/login').send({ email, password: 'Changed!12345' })).status).toBe(200);
    expect((await request(app).get('/api/auth/me').set(auth(account.accessToken))).status).toBe(401);
  });

  it('sends a single Hindi booking email across workers and checks consent again before delivery', async () => {
    const account = await signUp('hi');
    await verify(account);
    send.mockClear();
    const other = await signUp();
    const notify = dedupeKey => notifyUsers({
      userIds: [account.user._id, other.user._id], type: 'BOOKING_UPDATED', dedupeKey,
      payload: { status: 'ACCEPTED', forProvider: true, notes: 'private text', address: 'private address' },
    });
    await Promise.all([notify('job1'), notify('job1')]);
    await Promise.all([deliverUpdates(), deliverUpdates()]);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.lastCall[0].text).toContain('स्वीकृत');
    expect(send.mock.lastCall[0].text).toContain('/local/dashboard?tab=bookings');
    expect(send.mock.lastCall[0].text).not.toContain('private');
    await notify('job2');
    const response = await request(app).patch('/api/auth/profile').set(auth(account.accessToken)).send({ emailUpdates: false });
    expect(response.status).toBe(200);
    await deliverUpdates();
    expect(send).toHaveBeenCalledTimes(1);
    expect(await Notification.countDocuments({ emailState: 'SKIPPED' })).toBe(1);
  });

  it('retries only known temporary failures and remains usable with SMTP disabled', async () => {
    const account = await signUp();
    await verify(account);
    send.mockRejectedValueOnce(Object.assign(new Error('try again'), { responseCode: 450 }));
    await notifyUsers({ userIds: [account.user._id], type: 'BOOKING_CREATED', payload: {}, dedupeKey: 'job3' });
    await deliverUpdates();
    expect(await Notification.countDocuments({ emailState: 'QUEUED' })).toBe(1);
    await Notification.updateOne({ emailState: 'QUEUED' }, { $set: { emailDueAt: new Date(0) } });
    await deliverUpdates();
    expect(await Notification.countDocuments({ emailState: 'SENT' })).toBe(1);
    env.enableMemberEmail = false;
    expect((await request(app).get('/api/auth/email/options')).body.data.available).toBe(false);
    await notifyUsers({ userIds: [account.user._id], type: 'BOOKING_CREATED', payload: {}, dedupeKey: 'job4' });
    expect(await deliverUpdates()).toBe(0);
    expect(await Notification.countDocuments({ dedupeKey: 'job4' })).toBe(1);
  });
});
