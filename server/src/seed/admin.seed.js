import bcrypt from 'bcrypt';
import { env } from '../config/env.js';
import { connectDB, disconnectDB } from '../config/db.js';
import User from '../modules/users/user.model.js';
import { guardAdminSeed } from './seedGuard.util.js';

guardAdminSeed();

async function seedAdmin() {
  const { adminEmail, adminPassword, adminPhone } = env;
  if (!adminEmail || !adminPassword || !/^[6-9]\d{9}$/.test(adminPhone)) {
    throw new Error('Configure ADMIN_EMAIL, ADMIN_PASSWORD and ADMIN_PHONE.');
  }
  if (!(await connectDB())) throw new Error('No database connection.');
  await User.init();
  const existing = await User.findOne({ email: adminEmail });
  if (existing && (existing.role !== 'ADMIN' || existing.phone !== adminPhone || !existing.isActive)) {
    throw new Error('Account already exists. Refusing to promote, reactivate or change identity.');
  }
  const password = await bcrypt.hash(adminPassword, 12);
  if (existing) {
    await User.updateOne({ _id: existing._id, role: 'ADMIN' }, { $set: { password }, $inc: { sessionVersion: 1 } });
    console.log('[seed] Admin password updated. Previous sessions invalidated.');
  } else {
    if (await User.exists({ phone: adminPhone })) throw new Error('Phone number already registered.');
    await User.create({ name: 'Admin', role: 'ADMIN', email: adminEmail, phone: adminPhone, password });
    console.log('[seed] Admin created.');
  }
}

try {
  await seedAdmin();
} catch (error) {
  console.error('[seed] Admin setup failed.', error.constructor === Error ? error.message : error.name);
  process.exitCode = 1;
} finally {
  await disconnectDB();
}
