import { env } from '../../config/env.js';
import IssueFlag from '../admin/issueFlag.model.js';
import { getSetting } from '../wallet/wallet.service.js';

export const REVIEWED = ['ACKNOWLEDGED', 'IN_PROGRESS'];

export function meetsTarget(issue) {
  return !issue.isSample && issue.explosionTriggered && issue.thresholdTarget > 0 && issue.supporterCount >= issue.thresholdTarget;
}

// A requested referral is private delivery to one manually selected inbox.
// It never authorizes public social posts or a webhook.
export function mayRefer(issue) {
  if (issue.scope !== 'GENERAL') return meetsTarget(issue);
  return Boolean(!issue.isSample && issue.reviewRequestedAt && issue.authorityManuallySet && issue.authorityId);
}

export function isSampleAuthority(authority) {
  return !authority?.email || /@(?:[^@.]+\.)*example\.(?:com|org|net)$|\.(?:invalid|local)$/i.test(authority.email)
    || /\(sample\)/i.test(authority.nameEn);
}

// Recheck immediately before each external operation, even on a manual retry.
// Reports created in demo mode stay previews after the site goes live.
export function evaluateOutreach(issue, { flagged, demo, channel }) {
  if (!issue || !REVIEWED.includes(issue.status)) return 'REVIEW_REQUIRED';
  // A historical payment or fundraising goal cannot authorize public distribution.
  const eligible = channel === 'EMAIL' ? mayRefer(issue) : meetsTarget(issue);
  if (issue.issueType === 'POOL_FUNDS' || !eligible) return 'TARGET_PENDING';
  if (issue.scope === 'GENERAL' && channel !== 'EMAIL' && (!issue.allowSocial || channel === 'N8N_WEBHOOK')) return 'REVIEW_REQUIRED';
  if (flagged) return 'FLAGS_OPEN';
  if (issue.outreachDemo || demo) return 'DEMO_MODE';
  return env.enableLiveOutreach ? 'LIVE' : 'PREVIEW';
}

export async function outreachPolicy(issue, channel) {
  if (!issue) return 'REVIEW_REQUIRED';
  const [flagged, demo] = await Promise.all([
    IssueFlag.exists({ issueId: issue._id, dismissed: false }), getSetting('demoMode'),
  ]);
  return evaluateOutreach(issue, { flagged, demo, channel });
}
