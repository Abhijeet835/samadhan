// One-time classification of pre-release fixture reports. This never removes
// history, changes statuses or touches bookings, balances or account records.
import mongoose from 'mongoose';
import { env } from '../src/config/env.js';
import { SAMPLE_DOMAIN } from '../src/modules/users/sample.js';

try {
  await mongoose.connect(env.mongoUri, { autoIndex: false, autoCreate: false, serverSelectionTimeoutMS: 10000 });
  const db = mongoose.connection.db;
  const beforeLaunch = new Date('2026-12-27T07:20:00Z');
  const owners = await db.collection('users').distinct('_id', { email: SAMPLE_DOMAIN, createdAt: { $lt: beforeLaunch } });
  const query = {
    reporterId: { $in: owners }, createdAt: { $lt: beforeLaunch },
    isSample: { $exists: false }, outreachDemo: { $exists: false },
  };
  const issues = db.collection('issues');
  const matches = await issues.countDocuments(query);
  console.log('Legacy sample reports without a marker:', matches);
  if (matches && process.argv.includes('--apply')) {
    const result = await issues.updateMany(query, { $set: { isSample: true } });
    console.log('Classified sample reports:', result.modifiedCount);
  }
} catch (err) {
  console.error('Sample classification failed.', err.name);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
