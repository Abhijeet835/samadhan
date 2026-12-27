import { randomBytes } from 'node:crypto';
import bcrypt from 'bcrypt';
import { env } from '../config/env.js';
import { connectDB, disconnectDB } from '../config/db.js';
import User from '../modules/users/user.model.js';
import IssueSupport from '../modules/issues/issueSupport.model.js';
import Settings from '../modules/wallet/settings.model.js';
import { ensureDefaultSettings } from '../modules/wallet/wallet.service.js';
import { createIssue, supportIssue, transitionIssue, recordResolution } from '../modules/issues/issue.service.js';
import { createIssueSchema } from '../modules/issues/issue.schema.js';
import { guardDemoSeed } from './seedGuard.util.js';
import { DEMO_ISSUES } from './demoIssues.js';

// Reseeding never deletes existing records or grants privileges to an existing user.
export async function seedReports() {
  guardDemoSeed();
  await ensureDefaultSettings();
  await Settings.updateOne({ key: 'demoMode' }, { $set: { value: true } });
  const password = await bcrypt.hash(env.nodeEnv === 'preview' ? 'Demo@12345' : randomBytes(32).toString('hex'), 10);
  const ensureAccount = async (name, local, role, i) => {
    const email = local + '@samadhan.local';
    const user = await User.findOneAndUpdate({ email }, { $setOnInsert: {
      email, name, phone: String(9800000000 + i), role, password, language: 'en',
    } }, { upsert: true, returnDocument: 'after' });
    if (user.role !== role) throw new Error('Sample account already in use');
    return user._id;
  };
  const actor = { role: 'ADMIN', userId: await ensureAccount('Community team', 'demo.admin', 'ADMIN', 0) };
  const reporters = await Promise.all(['Aanya Sharma', 'Dev Kumar', 'Isha Shah', 'Rahul Das'].map(
    (name, i) => ensureAccount(name, i ? 'demo.reporter' + i : 'consumer', 'CONSUMER', i + 1),
  ));
  const neighbours = await Promise.all(Array.from({ length: 12 }, (_, i) =>
    ensureAccount('Neighbour ' + (i + 1), 'demo.neighbour' + i, 'CONSUMER', i + 10)));
  for (const [index, { status, resolution, supporters, ...fields }] of DEMO_ISSUES.entries()) {
    const idempotencyKey = 'sample-report-v4-' + index;
    if (await IssueSupport.exists({ requestKey: idempotencyKey })) continue;
    const { issue } = await createIssue({
      reporterId: reporters[index % reporters.length],
      data: createIssueSchema.parse({ ...fields, idempotencyKey, language: 'en', force: true }),
    });
    for (const userId of neighbours.slice(0, supporters - 1)) {
      await supportIssue({ userId, issueId: issue._id, idempotencyKey: idempotencyKey + '-' + userId });
    }
    if (resolution) await recordResolution({ issueId: issue._id, actor, data: resolution });
    else if (status !== 'ACTIVE') await transitionIssue(issue._id, status, actor, 'Sample status update');
  }
}

if (import.meta.main) {
  guardDemoSeed();
  try {
    await connectDB();
    await seedReports();
    console.log('[seed] Community reports ready.');
  } finally {
    await disconnectDB();
  }
}
