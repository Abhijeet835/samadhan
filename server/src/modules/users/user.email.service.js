import { randomInt } from 'node:crypto';
import bcrypt from 'bcrypt';
import mongoose from 'mongoose';

import { env } from '../../config/env.js';
import { ApiError } from '../../utils/apiResponse.js';
import { getTransport, mailConfigured } from '../dispatch/dispatch.service.js';
import { getSetting } from '../wallet/wallet.service.js';
import User from './user.model.js';
import AccountCode from './accountCode.model.js';

export async function memberEmailEnabled() {
  return Boolean(env.enableMemberEmail && mailConfigured() && !env.dispatchOverrideTo && !(await getSetting('demoMode')));
}

const invalid = () => new ApiError('The code is incorrect or expired.', 400, 'EMAIL_CODE_INVALID');
const unavailable = () => new ApiError('Account email is unavailable.', 503, 'MEMBER_EMAIL_UNAVAILABLE');

async function sendCode(user, purpose) {
  const code = String(randomInt(100000, 1000000));
  const hash = await bcrypt.hash(code, 10);
  const now = Date.now();
  const filter = { userId: user._id, purpose };
  try {
    await AccountCode.findOneAndUpdate({ ...filter, sentAt: { $lt: new Date(now - 60_000) } }, {
      $set: { hash, sentAt: new Date(now), expiresAt: new Date(now + 600_000), version: user.sessionVersion ?? 0, attempts: 0 },
    }, { upsert: true, returnDocument: 'after' });
  } catch (err) {
    if (err.code === 11000) throw new ApiError('Wait one minute before requesting another code.', 429, 'EMAIL_CODE_WAIT');
    throw err;
  }
  const hi = user.language === 'hi';
  const verify = purpose === 'VERIFY';
  const subject = hi
    ? verify ? 'समाधान पर अपना ईमेल सत्यापित करें' : 'समाधान पासवर्ड रीसेट कोड'
    : verify ? 'Verify your email on Samadhan' : 'Reset your Samadhan password';
  const text = hi
    ? subject + '\n\nआपका कोड ' + code + ' है। यह 10 मिनट तक मान्य है। इसे किसी से साझा न करें। यदि आपने अनुरोध नहीं किया है तो इस ईमेल को अनदेखा करें।'
    : subject + '\n\nYour code is ' + code + '. It expires in 10 minutes. Keep it private. If you did not request this, you can ignore this email.';
  try {
    const info = await getTransport().sendMail({ from: env.smtpFrom, to: user.email, subject, text });
    if (info?.rejected?.length) throw unavailable();
  } catch {
    await AccountCode.deleteOne({ ...filter, hash });
    throw unavailable();
  }
}

async function consume(user, purpose, code, changes) {
  const now = new Date();
  const row = user && await AccountCode.findOneAndUpdate({
    userId: user._id, version: user.sessionVersion ?? 0, purpose,
    attempts: { $lt: 5 }, expiresAt: { $gt: now },
  }, { $inc: { attempts: 1 } }, { returnDocument: 'after' }).select('+hash');
  if (!row || !await bcrypt.compare(code, row.hash)) throw invalid();

  await mongoose.connection.transaction(async session => {
    const removed = await AccountCode.deleteOne({
      _id: row._id, hash: row.hash, expiresAt: { $gt: new Date() },
    }, { session });
    if (!removed.deletedCount) throw invalid();
    const current = await User.findById(user._id).session(session);
    if (!current?.isActive || current.sessionVersion !== row.version || current.email !== user.email) throw invalid();
    Object.assign(current, changes);
    await current.save({ session });
  });
}

export async function requestVerification(userId) {
  if (!await memberEmailEnabled()) throw unavailable();
  const user = await User.findById(userId);
  if (!user?.isActive || user.isEmailVerified) throw invalid();
  await sendCode(user, 'VERIFY');
}

export async function confirmVerification(userId, code) {
  if (!await memberEmailEnabled()) throw unavailable();
  const user = await User.findById(userId);
  await consume(user, 'VERIFY', code, { isEmailVerified: true, emailUpdates: true });
}

// Always return the same response for a recovery request, including unknown
// addresses. Do not log the code, address or mail transport error.
export async function requestRecovery(email) {
  if (!await memberEmailEnabled()) throw unavailable();
  const user = await User.findOne({ email, isActive: true, isEmailVerified: true });
  if (user) void sendCode(user, 'RESET').catch(() => {});
}

export async function resetPassword({ email, code, newPassword }) {
  if (!await memberEmailEnabled()) throw unavailable();
  const user = await User.findOne({ email, isActive: true, isEmailVerified: true });
  const password = await bcrypt.hash(newPassword, 10);
  await consume(user, 'RESET', code, { password, sessionVersion: (user?.sessionVersion ?? 0) + 1 });
}
