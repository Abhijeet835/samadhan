// Fully isolated, loopback-only preview. Never loads project credentials.
import { randomBytes } from 'node:crypto';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';

const port = Number(process.argv[2] || 5000);
const clientPort = Number(process.argv[3] || 5173);
const replica = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
for (const key of Object.keys(process.env)) {
  if (/^(SMTP|RESEND|CLOUDINARY|N8N|GEMINI|TELEGRAM|BUFFER|REDDIT|UPLOAD_POST|DISPATCH|ENABLE_LIVE|CRON)_/i.test(key)) delete process.env[key];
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
  const { practiceCredentials, provisionPractice } = await import('../src/seed/practice.js');
  const { provisionComplaintExamples } = await import('../src/seed/complaintExamples.js');
  await provisionPractice(practiceCredentials());
  await provisionComplaintExamples();
  // Only the isolated browser suite needs a visit whose time has already arrived.
  if (process.argv.includes('--accepted-visit')) {
    const provider = await mongoose.model('User').findOne({ email: 'provider@samadhan.local' });
    const consumer = await mongoose.model('User').findOne({ email: 'demo.neighbour1@samadhan.local' });
    const listing = await mongoose.model('Helper').findOne({ userId: provider._id });
    const day = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    await mongoose.model('Booking').create({
      consumerId: consumer._id, providerUserId: provider._id, helperId: listing._id,
      category: listing.categories[0], serviceTitle: 'Preview visit', serviceAddress: { address: 'Preview library entrance' },
      amountPaise: listing.basePricePaise, paymentStatus: 'DIRECT', commissionPaise: 0, commissionRatePercent: 0,
      providerPayoutPaise: 0, status: 'ACCEPTED', acceptedAt: new Date(day + 'T06:00:00+05:30'),
      scheduledDate: day, startsAt: new Date(day + 'T07:00:00+05:30'), timeSlot: '07:00 AM - 09:00 AM',
      idempotencyKey: 'preview:accepted-visit',
    });
  }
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
