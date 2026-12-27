import { createHash } from 'node:crypto';
import mongoose from 'mongoose';
import Issue from './issue.model.js';
import IssueUpdate from './issueUpdate.model.js';
import User from '../users/user.model.js';
import { notifyUsers } from '../notifications/notification.service.js';
import { processCampaign } from '../tiers/campaign.service.js';
import { ApiError } from '../../utils/apiResponse.js';

const normalize = text => text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '');

export function generalKey({ topic, title, category }) {
  return createHash('sha256').update(JSON.stringify([category, normalize(topic), normalize(title)])).digest('hex');
}

export async function requestReview(issueId, actor) {
  const result = await mongoose.connection.transaction(async session => {
    const issue = await Issue.findOne({ _id: issueId, isSample: { $ne: true } }).session(session);
    if (!issue) throw new ApiError('Issue not found.', 404, 'ISSUE_NOT_FOUND');
    if (String(issue.reporterId) !== actor.userId) throw new ApiError('Only the reporter can request review.', 403, 'FORBIDDEN');
    if (issue.scope !== 'GENERAL' || !['ACTIVE', 'ACKNOWLEDGED', 'IN_PROGRESS'].includes(issue.status)) {
      throw new ApiError('Review is unavailable for this report.', 409, 'REVIEW_UNAVAILABLE');
    }
    if (issue.reviewRequestedAt) return { requestedAt: issue.reviewRequestedAt, idempotent: true };
    const requestedAt = new Date();
    // This is an audit event, not a lifecycle transition or a vote.
    await Issue.updateOne({ _id: issueId }, { $set: { reviewRequestedAt: requestedAt, campaignDueAt: requestedAt } }, { session });
    await IssueUpdate.create([{
      issueId, kind: 'REVIEW_REQUESTED', actorId: actor.userId, actorRole: actor.role,
    }], { session });
    return { requestedAt, idempotent: false };
  });
  if (!result.idempotent) {
    const admins = await User.distinct('_id', { role: 'ADMIN', isActive: true });
    await notifyUsers({
      userIds: admins, type: 'ISSUE_REVIEW_REQUESTED', payload: { issueId },
      dedupeKey: 'review-requested:' + issueId,
    });
    void processCampaign(issueId);
  }
  return result;
}
