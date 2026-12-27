import { env } from '../../config/env.js';
import IssueFlag from '../admin/issueFlag.model.js';
import { getSetting } from '../wallet/wallet.service.js';

export const REVIEWED = ['ACKNOWLEDGED', 'IN_PROGRESS'];

export function meetsTarget(issue) {
  return issue.explosionTriggered && issue.thresholdTarget > 0 && issue.supporterCount >= issue.thresholdTarget;
}

export function isSampleAuthority(authority) {
  return !authority?.email || /@(?:[^@.]+\.)*example\.(?:com|org|net)$|\.(?:invalid|local)$/i.test(authority.email)
    || /\(sample\)/i.test(authority.nameEn);
}

// Recheck immediately before each external operation, even on a manual retry.
// Reports created in demo mode stay previews after the site goes live.
export function evaluateOutreach(issue, { flagged, demo }) {
  if (!issue || !REVIEWED.includes(issue.status)) return 'REVIEW_REQUIRED';
  // A historical payment or fundraising goal cannot authorize public distribution.
  if (issue.issueType === 'POOL_FUNDS' || !meetsTarget(issue)) return 'TARGET_PENDING';
  if (flagged) return 'FLAGS_OPEN';
  if (issue.outreachDemo || demo) return 'DEMO_MODE';
  return env.enableLiveOutreach ? 'LIVE' : 'PREVIEW';
}

export async function outreachPolicy(issue) {
  if (!issue) return 'REVIEW_REQUIRED';
  const [flagged, demo] = await Promise.all([
    IssueFlag.exists({ issueId: issue._id, dismissed: false }), getSetting('demoMode'),
  ]);
  return evaluateOutreach(issue, { flagged, demo });
}
