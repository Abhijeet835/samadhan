import { sweepCampaigns } from '../modules/tiers/campaign.service.js';
import { reconcileSubmissions } from '../modules/social/social.service.js';
import { expireUnansweredBookings } from '../modules/bookings/booking.service.js';
import { deliverUpdates } from '../modules/notifications/notification.email.service.js';

export async function runActivityOnce() {
  const results = await Promise.allSettled([
    sweepCampaigns(), expireUnansweredBookings(), reconcileSubmissions(), deliverUpdates(),
  ]);
  const failed = results.filter(r => r.status === 'rejected');
  if (failed.length) throw new AggregateError(failed.map(r => r.reason), 'Background activity failed');
  return { affected: results.reduce((n, r) => n + r.value, 0) };
}
