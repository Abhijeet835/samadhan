import cron from 'node-cron';
import { runActivityOnce } from './activity.job.js';

import { env } from '../config/env.js';
import { runAutoCloseOnce } from './autoClose.job.js';
import { runDispatchSweepOnce } from './dispatchSweep.job.js';

export { runAutoCloseOnce } from './autoClose.job.js';
export { runDispatchSweepOnce } from './dispatchSweep.job.js';

/** Register cron jobs AFTER the DB is connected. Skipped in tests / when disabled. */
export function registerJobs() {
  if (env.nodeEnv === 'test' || !env.enableCron) {
    console.log('[jobs] Cron disabled (test env or ENABLE_CRON=false).');
    return;
  }
  cron.schedule('* * * * *', async () => {
    await runActivityOnce().catch(error => console.error('[jobs] activity failed:', error.message));
  }, { noOverlap: true });
  cron.schedule('0 * * * *', () => {
    runAutoCloseOnce().catch((error) => console.error('[jobs] autoclose run failed:', error.message));
  });
  cron.schedule('*/10 * * * *', () => {
    runDispatchSweepOnce().catch((error) => console.error('[jobs] dispatch sweep failed:', error.message));
  });
  console.log('[jobs] Registered: campaigns, booking expiry and member mail (every minute), autoClose (hourly), dispatchSweep (every 10 min).');
}
