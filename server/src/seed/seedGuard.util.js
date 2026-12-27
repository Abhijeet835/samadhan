import { env, isProduction } from '../config/env.js';

// Only an explicitly selected development database may receive sample data.
export function guardDemoSeed() {
  if (isProduction || (env.nodeEnv !== 'preview' && !env.allowDemoSeed)) {
    throw new Error('Use npm run preview:local or set ALLOW_DEMO_SEED=true on a dedicated development database.');
  }
}

// Admin seed is exempt but requires a strong password in production.
export function guardAdminSeed() {
  if (isProduction && String(env.adminPassword).length < 12) {
    console.error('[seed:admin] Production requires a strong ADMIN_PASSWORD (≥ 12 chars).');
    process.exit(1);
  }
}
