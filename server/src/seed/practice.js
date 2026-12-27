// The operator provisions one private set for the booking workflow.
// No public registration option can create a practice member or listing.
import { randomBytes } from 'node:crypto';
import bcrypt from 'bcrypt';
import mongoose from 'mongoose';
import User from '../modules/users/user.model.js';
import Helper from '../modules/helpers/helper.model.js';

const profiles = [
  { name: 'Test Consumer A', key: 'consumer.a' },
  { name: 'Test Consumer B', key: 'consumer.b' },
  { name: 'Test Rides', key: 'rides', categories: ['CAB_AUTO'], basePricePaise: 18000 },
  { name: 'Test Repairs', key: 'repairs', categories: ['APPLIANCE_REPAIR', 'PLUMBER_ELECTRICIAN'], basePricePaise: 25000 },
];

export function practiceCredentials() {
  const group = randomBytes(5).toString('hex');
  return profiles.map(({ name, key, categories }) => ({
    name, role: categories ? 'PROVIDER' : 'CONSUMER', email: key + '.' + group + '@try.samadhan.invalid',
    password: randomBytes(21).toString('base64url') + 'aA7!',
  }));
}

export async function provisionPractice(accounts) {
  if (!Array.isArray(accounts) || accounts.length !== profiles.length || profiles.some((profile, i) => {
    const account = accounts[i];
    return account?.name !== profile.name || account.role !== (profile.categories ? 'PROVIDER' : 'CONSUMER') ||
      !account.email.startsWith(profile.key + '.') || !/^[a-z.]+\.[0-9a-f]{10}@try\.samadhan\.invalid$/.test(account.email) ||
      typeof account.password !== 'string' || account.password.length < 24 || Buffer.byteLength(account.password) > 72;
  })) throw new Error('Invalid practice account file.');
  const hashes = await Promise.all(accounts.map(account => bcrypt.hash(account.password, 12)));
  return mongoose.connection.transaction(async session => {
    if (await User.exists({ isPractice: true, email: { $nin: accounts.map(a => a.email) } }).session(session)) {
      throw new Error('Another group already exists. Use its original account file.');
    }
    let created = 0;
    for (const [i, { name, role, email, password }] of accounts.entries()) {
      const { categories, basePricePaise } = profiles[i];
      let user = await User.findOne({ email }).select('+password').session(session);
      if (user) {
        if (!user.isPractice || user.role !== role || !user.isActive || !await bcrypt.compare(password, user.password)) {
          throw new Error('Existing account differs. No accounts were replaced.');
        }
      } else {
        [user] = await User.create([{
          isPractice: true, activeMode: 'LOCAL', name, email, role, password: hashes[i],
        }], { session });
        created++;
      }
      if (!categories) continue;
      const existing = await Helper.findOne({ userId: user._id }).session(session);
      if (existing && (!existing.isPractice || !existing.isSample)) throw new Error('Existing provider is not a test listing.');
      if (!existing) await Helper.create([{
        userId: user._id, isPractice: true, isSample: true, displayName: name, categories, basePricePaise,
        bio: 'Private booking test only. This service is fictional and no visit will take place.',
        servesBitMesra: true, verificationStatus: 'VERIFIED', radiusKm: 10,
        serviceLocation: { type: 'Point', coordinates: [85.43, 23.41], city: 'Ranchi', state: 'Jharkhand' },
      }], { session });
    }
    return created;
  });
}
