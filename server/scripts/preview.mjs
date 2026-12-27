// Fully isolated, loopback-only preview. Never loads project credentials.
import { randomBytes } from 'node:crypto';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';

const port = Number(process.argv[2] || 5000);
const clientPort = Number(process.argv[3] || 5173);
const replica = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
for (const key of Object.keys(process.env)) {
  if (/^(SMTP|CLOUDINARY|N8N|GEMINI|TELEGRAM|BUFFER|REDDIT|UPLOAD_POST|DISPATCH|ENABLE_LIVE|CRON)_/i.test(key)) delete process.env[key];
}
Object.assign(process.env, {
  NODE_ENV: 'preview', ENABLE_LIVE_OUTREACH: 'false', ENABLE_MEMBER_EMAIL: 'false', ENABLE_CRON: 'false', MONGO_URI: replica.getUri('preview'), JWT_SECRET: randomBytes(48).toString('hex'),
  CLIENT_URL: 'http://localhost:' + clientPort + ',http://127.0.0.1:' + clientPort,
  PUBLIC_SHARE_BASE_URL: 'http://localhost:' + port,
});
let server;
async function shutdown() {
  server?.close();
  await mongoose.disconnect();
  await replica.stop();
}
try {
  const { default: app } = await import('../src/app.js');
  const { seedReports } = await import('../src/seed/seedDemo.js');
  const { seedProviders } = await import('../src/seed/seedHelpers.js');
  const { seedAuthorities } = await import('../src/seed/authorities.seed.js');
  const { verifyData } = await import('../src/scripts/verify-data.js');
  await mongoose.connect(process.env.MONGO_URI);
  await Promise.all(Object.values(mongoose.models).map(model => model.init()));
  await seedAuthorities();
  await seedProviders();
  await seedReports();
  const check = await verifyData();
  if (!check.ok) throw new Error(check.violations.join('\n'));
  console.log('[preview] Integrity checks passed', check.summary);
  await new Promise((resolve, reject) => {
    server = app.listen(port, '127.0.0.1', resolve);
    server.once('error', reject);
  });
  console.log('[preview] Temporary replica set ready at http://127.0.0.1:' + port);
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
} catch (error) {
  await shutdown();
  throw error;
}
