import { env } from '../../config/env.js';
import Issue from '../issues/issue.model.js';
import IssueFlag from './issueFlag.model.js';
import User from '../users/user.model.js';
import { SAMPLE_DOMAIN } from '../users/sample.js';
import Helper from '../helpers/helper.model.js';
import DispatchLog from '../dispatch/dispatchLog.model.js';
import SocialPost from '../social/socialPost.model.js';
import Booking from '../bookings/booking.model.js';
import Notification from '../notifications/notification.model.js';
import { publisherReadiness } from '../social/social.service.js';
import { memberEmailEnabled } from '../users/user.email.service.js';
import { getSetting } from '../wallet/wallet.service.js';
import { aiCapacity } from '../issues/structuredAi.service.js';
import { isCloudinaryConfigured } from '../../config/cloudinary.js';

const DAY = 86_400_000;
const IST = 330 * 60_000;
const total = rows => rows.reduce((sum, row) => sum + row.n, 0);
const counts = rows => Object.fromEntries(rows.map(row => [row._id, row.n]));
const countIf = condition => ({ $sum: { $cond: [condition, 1, 0] } });

// Historical demo bookings retain their original financial records.
const excludeSampleBookings = [
  { $lookup: { from: Helper.collection.name, localField: 'helperId', foreignField: '_id', as: 'listing',
    pipeline: [{ $project: { isSample: 1 } }] } },
  { $match: { 'listing.isSample': { $ne: true } } },
];

function byDate(Model, since) {
  return Model.aggregate([
    { $match: { createdAt: { $gte: since }, isSample: { $ne: true } } },
    ...(Model === Booking ? excludeSampleBookings : []),
    { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: 'Asia/Kolkata' } }, n: { $sum: 1 } } },
  ]);
}

async function integrations() {
  const [demo, socialMode, memberEmail, ai, emailStates] = await Promise.all([
    getSetting('demoMode'), getSetting('socialPublishMode'), memberEmailEnabled(), aiCapacity(),
    Notification.aggregate([
      { $match: { emailState: { $in: ['QUEUED', 'SENDING', 'UNCERTAIN', 'FAILED'] } } },
      { $group: { _id: '$emailState', n: { $sum: 1 } } },
    ]),
  ]);
  // Configuration presence is not proof of successful delivery. Never send
  // credentials, inboxes, API keys or channel identifiers to the browser.
  return {
    demo, live: Boolean(!demo && env.enableLiveOutreach), socialMode, ai,
    smtp: !!env.smtpHost, resend: !!env.resendApiKey, override: !!env.dispatchOverrideTo, memberEmail, emailStates: counts(emailStates),
    scheduler: !!env.enableCron, photos: isCloudinaryConfigured, webhook: !!env.n8nWebhookUrl,
    channels: publisherReadiness(),
  };
}

export async function getDashboard(days = 30) {
  const midnight = Math.floor((Date.now() + IST) / DAY) * DAY;
  const start = midnight - (days - 1) * DAY;
  const since = new Date(start - IST);
  const dates = Array.from({ length: days }, (_, i) => new Date(start + i * DAY).toISOString().slice(0, 10));
  const series = rows => {
    const byDay = counts(rows);
    return Object.fromEntries(dates.map(day => [day, byDay[day] || 0]));
  };

  const [users, helpers, issues, bookings, flags, dispatch, social, reports, requests, services] = await Promise.all([
    User.aggregate([{ $match: { email: { $not: SAMPLE_DOMAIN }, isPractice: { $ne: true } } }, { $group: {
      _id: '$role', n: { $sum: 1 }, recent: countIf({ $gte: ['$createdAt', since] }),
      active: countIf('$isActive'),
    } }]),
    Helper.aggregate([{ $match: { isSample: false } }, { $group: {
      _id: '$verificationStatus', n: { $sum: 1 }, hidden: countIf('$isHidden'),
      available: countIf({ $and: ['$isAvailable', { $not: ['$isHidden'] }] }),
    } }]),
    Issue.aggregate([{ $match: { isSample: { $ne: true } } }, { $group: {
      _id: '$status', n: { $sum: 1 }, referrals: countIf('$reviewRequestedAt'), supporters: { $sum: '$supporterCount' },
      reached: countIf({ $or: ['$explosionTriggered', { $and: [{ $ne: ['$scope', 'GENERAL'] }, { $gte: ['$tier', 1] }] }] }),
    } }]),
    Booking.aggregate([...excludeSampleBookings, { $group: { _id: '$status', n: { $sum: 1 } } }]),
    IssueFlag.aggregate([{ $match: { dismissed: false } }, { $group: { _id: '$issueId' } }, { $count: 'n' }]),
    DispatchLog.countDocuments({ status: { $in: ['FAILED', 'UNCERTAIN'] } }),
    SocialPost.countDocuments({ status: { $in: ['FAILED', 'UNCERTAIN'] } }),
    byDate(Issue, since), byDate(Booking, since), integrations(),
  ]);

  const status = counts(issues);
  const verification = counts(helpers);
  const jobs = counts(bookings);
  const hidden = helpers.reduce((n, row) => n + row.hidden, 0);
  return {
    days,
    users: {
      total: total(users), byRole: counts(users),
      active: users.reduce((n, row) => n + row.active, 0),
      newInRange: users.reduce((n, row) => n + row.recent, 0),
    },
    helpers: {
      total: total(helpers), verified: verification.VERIFIED || 0, pending: verification.PENDING || 0,
      available: helpers.find(row => row._id === 'VERIFIED')?.available || 0, hidden,
    },
    issues: {
      total: total(issues), byStatus: status, newInRange: total(reports),
      open: (status.ACTIVE || 0) + (status.ACKNOWLEDGED || 0) + (status.IN_PROGRESS || 0),
      resolved: (status.RESOLVED || 0) + (status.CLOSED || 0),
      supporters: issues.reduce((n, row) => n + row.supporters, 0),
    },
    local: { totalBookings: total(bookings), completedBookings: jobs.COMPLETED || 0, newInRange: total(requests), byStatus: jobs },
    attention: {
      reviewRequests: issues.filter(row => ['ACTIVE', 'ACKNOWLEDGED', 'IN_PROGRESS'].includes(row._id)).reduce((n, row) => n + row.referrals, 0),
      pendingHelperVerifications: verification.PENDING || 0,
      hiddenHelpers: hidden, failedDispatch: dispatch, failedSocial: social, flaggedIssues: flags[0]?.n || 0,
      tier1PlusStillActive: issues.find(row => row._id === 'ACTIVE')?.reached || 0,
    },
    series: { issuesPerDay: series(reports), bookingsPerDay: series(requests) },
    integrations: services,
  };
}
