import Notification from './notification.model.js';
import User from '../users/user.model.js';
import { memberEmailEnabled } from '../users/user.email.service.js';
import { getTransport } from '../dispatch/dispatch.service.js';
import { env } from '../../config/env.js';

const subjects = {
  BOOKING_CREATED: ['You have a new service request', 'सेवा का नया अनुरोध मिला है'],
  BOOKING_UPDATED: ['Your booking has changed', 'आपकी बुकिंग में बदलाव हुआ है'],
  ISSUE_REVIEW_REQUESTED: ['A complaint needs review', 'शिकायत की समीक्षा आवश्यक है'],
  ISSUE_STATUS_CHANGED: ['A report you follow has an update', 'आपकी समर्थित रिपोर्ट की स्थिति बदली है'],
  ISSUE_REJECTED: ['A report was declined after review', 'समीक्षा के बाद रिपोर्ट अस्वीकृत हुई'],
  ISSUE_AUTHORITY_REPLY: ['A department response was recorded', 'विभाग का जवाब दर्ज हुआ'],
  EXPLOSION_TRIGGERED: ['A report reached its support target', 'रिपोर्ट का समर्थन लक्ष्य पूरा हुआ'],
  HELPER_VERIFIED: ['Your service listing was approved', 'आपकी सेवा प्रोफ़ाइल स्वीकृत हुई'],
  HELPER_REJECTED: ['Your service listing needs changes', 'आपकी सेवा प्रोफ़ाइल में बदलाव चाहिए'],
};
const statusLabels = {
  PENDING: ['Pending', 'प्रतीक्षा में'], ACCEPTED: ['Accepted', 'स्वीकृत'],
  IN_PROGRESS: ['In progress', 'काम जारी है'], AWAITING_CONFIRMATION: ['Awaiting confirmation', 'पुष्टि बाकी है'],
  COMPLETED: ['Completed', 'पूरा हुआ'], CANCELLED: ['Cancelled', 'रद्द'], EXPIRED: ['Expired', 'समय समाप्त'],
  REJECTED: ['Declined', 'अस्वीकृत'], ACKNOWLEDGED: ['Acknowledged', 'संज्ञान लिया गया'],
  ACTIVE: ['Open', 'खुली'], RESOLVED: ['Resolved', 'समाधान हुआ'], CLOSED: ['Closed', 'बंद'],
};
const optedIn = { isActive: true, isEmailVerified: true, emailUpdates: true };

export async function mailRecipients(ids, type) {
  if (!Object.hasOwn(subjects, type) || !await memberEmailEnabled()) return new Set();
  const recipients = await User.find({ _id: { $in: ids }, ...optedIn }).select('_id').lean();
  return new Set(recipients.map(u => String(u._id)));
}

function render(row, language) {
  const hi = language === 'hi' ? 1 : 0;
  const { type, payload = {} } = row;
  const subject = subjects[type][hi];
  const status = statusLabels[payload.status || payload.toStatus]?.[hi];
  const path = type.startsWith('BOOKING')
    ? (type === 'BOOKING_CREATED' || payload.forProvider ? '/local/dashboard?tab=bookings' : '/my-activity?tab=bookings')
    : type.startsWith('HELPER') ? '/local/dashboard'
    : type === 'ISSUE_REVIEW_REQUESTED' ? '/admin/issues/' + payload.issueId
    : type === 'ISSUE_REJECTED' ? '/notifications' : '/issues/' + payload.issueId;
  // Keep private addresses, personal details and free-form notes out of email.
  const body = [
    subject + (status ? ' · ' + status : ''), '',
    hi ? 'विवरण के लिए समाधान खोलें' : 'View details on Samadhan', env.clientUrl + path, '',
    hi ? 'आपने ईमेल अपडेट चुने हैं। इन्हें अपनी प्रोफ़ाइल में कभी भी बंद करें।' :
      'You opted in to email updates. You can turn these off at any time in your profile.',
    env.clientUrl + '/profile#email',
  ];
  return { subject: 'Samadhan · ' + subject, text: body.join('\n') };
}

async function deliverOne() {
  // Atomically reserve one item, rechecking consent at the moment of delivery.
  const row = await Notification.findOneAndUpdate(
    { emailState: 'QUEUED', emailDueAt: { $lte: new Date() } },
    { $set: { emailState: 'SENDING', emailDueAt: new Date(Date.now() + 10 * 60_000) }, $inc: { emailAttempts: 1 } },
    { sort: { emailDueAt: 1 }, returnDocument: 'after' },
  ).select('+emailAttempts').lean();
  if (!row) return false;
  const owner = await User.findOne({ _id: row.userId, ...optedIn }).select('email language').lean();
  const filter = { _id: row._id, emailState: 'SENDING' };
  const finish = emailState => Notification.updateOne(filter, { $set: { emailState }, $unset: { emailDueAt: 1 } });
  if (!owner || !subjects[row.type] || Date.now() - row.createdAt.getTime() > 86_400_000) {
    await finish('SKIPPED');
    return true;
  }
  try {
    const info = await getTransport().sendMail({
      from: env.smtpFrom, to: owner.email, ...render(row, owner.language),
      messageId: '<samadhan.update.' + row._id + '@' + new URL(env.clientUrl).hostname + '>',
    });
    await finish(info?.rejected?.length ? 'FAILED' : 'SENT');
  } catch (err) {
    const transient = err.retryable ?? (['ECONNECTION', 'EDNS'].includes(err.code) || (err.responseCode >= 400 && err.responseCode < 500));
    if (transient && row.emailAttempts < 4) {
      await Notification.updateOne(filter, { $set: {
        emailState: 'QUEUED', emailDueAt: new Date(Date.now() + 60_000 * 4 ** (row.emailAttempts - 1)),
      } });
    } else await finish(err.responseCode || transient ? 'FAILED' : 'UNCERTAIN');
  }
  return true;
}

export async function deliverUpdates() {
  if (!await memberEmailEnabled()) return 0;
  await Notification.updateMany({ emailState: 'SENDING', emailDueAt: { $lte: new Date() } },
    { $set: { emailState: 'UNCERTAIN' }, $unset: { emailDueAt: 1 } });
  const work = async () => {
    let count = 0;
    while (count < 20 && await deliverOne()) count++;
    return count;
  };
  const batches = await Promise.all([work(), work(), work()]);
  return batches.reduce((sum, n) => sum + n, 0);
}
