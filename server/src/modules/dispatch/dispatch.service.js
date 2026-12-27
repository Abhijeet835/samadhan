import nodemailer from 'nodemailer';
import { appropriateAuthority } from '../authorities/authority.service.js';
import { resendTransport } from './resend.transport.js';

import DispatchLog, { DISPATCH_STATUSES } from './dispatchLog.model.js';
import Issue from '../issues/issue.model.js';
import Authority from '../authorities/authority.model.js';
import SocialPost from '../social/socialPost.model.js';
import { renderEscalationEmail } from './dispatch.templates.js';
import { env } from '../../config/env.js';
import { outreachPolicy, isSampleAuthority } from '../tiers/outreach.service.js';
import { ApiError } from '../../utils/apiResponse.js';

const OPEN_STATUSES = ['ACTIVE', 'ACKNOWLEDGED', 'IN_PROGRESS'];
const MAX_ATTEMPTS = 5;

// ONE transport factory so tests can swap it — no real network in tests.
export const mailConfigured = () => Boolean(env.resendApiKey || env.smtpHost);
let transportFactory = () => env.resendApiKey ? resendTransport(env.resendApiKey) :
  nodemailer.createTransport({
    host: env.smtpHost,
    port: env.smtpPort,
    secure: env.smtpSecure,
    auth: env.smtpUser ? { user: env.smtpUser, pass: env.smtpPass } : undefined,
    connectionTimeout: 10_000,
    socketTimeout: 15_000,
    greetingTimeout: 10_000,
    disableFileAccess: true,
    disableUrlAccess: true,
  });
let cachedTransport = null;

export function setTransportFactory(factory) {
  transportFactory = factory;
  cachedTransport = null;
}

export function getTransport() {
  if (!cachedTransport) cachedTransport = transportFactory();
  return cachedTransport;
}

const truncate = (value) => String(value ?? '').slice(0, 500);

/** INSERT at claim time; the unique (issueId, tier, channel) index dedupes. */
export async function ensureDispatchRow({ issueId, tier, channel, authorityId = null }) {
  try {
    const [row] = await DispatchLog.create([{ issueId, tier, channel, authorityId, status: 'PENDING' }]);
    return row;
  } catch (error) {
    if (error?.code === 11000) {
      return DispatchLog.findOne({ issueId, tier, channel });
    }
    throw error;
  }
}

/**
 * Runner rule: before executing, the issue must still be open; otherwise the
 * row is CANCELLED (ISSUE_NOT_OPEN) and nothing is sent.
 */
export async function runDispatchRow(logId) {
  const log = await DispatchLog.findOneAndUpdate(
    { _id: logId, status: 'PENDING' },
    { $set: { status: 'SENDING' } }, { returnDocument: 'after' },
  );
  if (!log) return DispatchLog.findById(logId);

  const issue = await Issue.findById(log.issueId).lean();
  if (!issue || !OPEN_STATUSES.includes(issue.status)) {
    return DispatchLog.findByIdAndUpdate(
      logId,
      { $set: { status: 'CANCELLED', reason: 'ISSUE_NOT_OPEN' } },
      { returnDocument: 'after' },
    );
  }

  const policy = await outreachPolicy(issue, log.channel);
  if (policy === 'FLAGS_OPEN') {
    return DispatchLog.findByIdAndUpdate(logId, { $set: { status: 'SKIPPED', reason: policy } }, { returnDocument: 'after' });
  }
  return log.channel === 'EMAIL' ? executeEmail(log, issue, policy) : executeN8n(log, issue, policy);
}

async function executeEmail(log, issue, policy) {
  const authority = log.authorityId ? await Authority.findById(log.authorityId).lean() : null;
  const { subject, bodyText, bodyHtml } = renderEscalationEmail({
    issue,
    authority,
    clientUrl: env.clientUrl,
  });
  const preview = { subject, bodyText, bodyHtml, authorityId: authority?._id ?? null };

  if (!appropriateAuthority(issue, authority) ||
      String(issue.authorityId) !== String(log.authorityId)) {
    return DispatchLog.findByIdAndUpdate(
      log._id,
      { $set: { ...preview, status: 'SKIPPED', reason: 'NO_AUTHORITY' } },
      { returnDocument: 'after' },
    );
  }

  if (!mailConfigured() || policy !== 'LIVE' || (isSampleAuthority(authority) && !env.dispatchOverrideTo)) {
    const reason = policy !== 'LIVE' ? policy : !mailConfigured() ? 'SMTP_NOT_CONFIGURED' : 'SAMPLE_AUTHORITY';
    return DispatchLog.findByIdAndUpdate(
      log._id,
      { $set: { ...preview, to: authority.email, status: 'SIMULATED', reason, sentAt: null } },
      { returnDocument: 'after' },
    );
  }

  const intended = authority.email;
  const to = env.dispatchOverrideTo || intended;
  const finalSubject = env.dispatchOverrideTo ? `[TEST → ${intended}] ${subject}` : subject;

  try {
    const info = await getTransport().sendMail({
      from: env.smtpFrom,
      messageId: '<samadhan.issue.' + log._id + '@' + new URL(env.clientUrl).hostname + '>',
      to,
      subject: finalSubject,
      text: bodyText,
      html: bodyHtml,
    });
    if (info?.rejected?.length) throw Object.assign(new Error('Recipient rejected by mail server.'), { code: 'EENVELOPE' });
    return DispatchLog.findByIdAndUpdate(
      log._id,
      {
        $set: {
          ...preview,
          to: intended,
          subject: finalSubject,
          status: env.dispatchOverrideTo ? 'SIMULATED' : 'SENT',
          reason: env.dispatchOverrideTo ? 'OVERRIDE' : '',
          messageId: info?.messageId ?? '',
          sentAt: env.dispatchOverrideTo ? null : new Date(),
          lastError: '',
        },
      },
      { returnDocument: 'after' },
    );
  } catch (error) {
    const rejected = error.responseCode || ['EENVELOPE', 'EAUTH', 'ECONNECTION', 'EDNS'].includes(error.code);
    return DispatchLog.findByIdAndUpdate(
      log._id,
      { $set: {
        ...preview, to: intended, subject: finalSubject,
        status: rejected ? 'FAILED' : 'UNCERTAIN', reason: rejected ? 'SMTP_REJECTED' : 'CHECK_DELIVERY',
        lastError: rejected ? 'Email request rejected' : 'Delivery not confirmed',
      } },
      { returnDocument: 'after' },
    );
  }
}

async function executeN8n(log, issue, policy) {
  if (!env.n8nWebhookUrl || policy !== 'LIVE') {
    return DispatchLog.findByIdAndUpdate(
      log._id,
      { $set: { status: 'SKIPPED', reason: env.n8nWebhookUrl ? policy : 'N8N_NOT_CONFIGURED' } },
      { returnDocument: 'after' },
    );
  }

  const authority = log.authorityId ? await Authority.findById(log.authorityId).lean() : null;
  if (log.authorityId && (!authority?.isActive || authority.isFallback || String(issue.authorityId) !== String(log.authorityId))) {
    return DispatchLog.findByIdAndUpdate(
      log._id, { $set: { status: 'SKIPPED', reason: 'NO_AUTHORITY' } }, { returnDocument: 'after' },
    );
  }
  // Never secrets or personal data — public issue facts only.
  const payload = {
    event: 'TIER_REACHED',
    tier: log.tier,
    issue: {
      id: String(issue._id),
      title: issue.title,
      category: issue.category,
      city: issue.location?.city ?? '',
      status: issue.status,
      supporterCount: issue.supporterCount,
      url: `${env.clientUrl}/issues/${issue._id}`,
    },
    authority: authority ? { name: authority.nameEn, handles: authority.handles } : null,
  };

  // Additive Phase 6 extension: the official campaign bundle for this tier.
  const socialPosts = await SocialPost.find({ issueId: log.issueId, tier: log.tier })
    .select('platform captionEn captionHi imageUrl generationSource')
    .lean();
  if (socialPosts.length) {
    payload.social = {
      generationSource: socialPosts[0].generationSource,
      captionsByPlatform: Object.fromEntries(
        socialPosts.map((p) => [p.platform, { en: p.captionEn, hi: p.captionHi }]),
      ),
      imageUrl: socialPosts[0].imageUrl,
      shareUrl: `${env.publicShareBaseUrl}/i/${log.issueId}?s=tg`,
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5_000);
  try {
    const response = await fetch(env.n8nWebhookUrl, {
      method: 'POST',
      redirect: 'error',
      headers: {
        'Idempotency-Key': String(log._id),
        'Content-Type': 'application/json',
        ...(env.n8nWebhookSecret ? { 'X-Samadhan-Secret': env.n8nWebhookSecret } : {}),
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    if (!response.ok) {
      return DispatchLog.findByIdAndUpdate(
        log._id,
        { $set: { status: response.status >= 500 ? 'UNCERTAIN' : 'FAILED', lastError: truncate(`Webhook responded HTTP ${response.status}`) } },
        { returnDocument: 'after' },
      );
    }
    return DispatchLog.findByIdAndUpdate(
      log._id,
      { $set: { status: 'SENT', sentAt: new Date(), lastError: '' } },
      { returnDocument: 'after' },
    );
  } catch (error) {
    return DispatchLog.findByIdAndUpdate(
      log._id,
      { $set: { status: 'UNCERTAIN', reason: 'CHECK_DELIVERY', lastError: 'Webhook delivery not confirmed' } },
      { returnDocument: 'after' },
    );
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Admin retry: only FAILED rows with attempts < 5. The conditional update
 * guarantees two concurrent retries produce exactly one execution.
 */
export async function retryDispatch(logId) {
  const existing = await DispatchLog.findById(logId);
  if (!existing) {
    throw new ApiError('Dispatch row not found.', 404, 'DISPATCH_NOT_FOUND');
  }
  const winner = await DispatchLog.findOneAndUpdate(
    { _id: logId, status: { $in: ['FAILED'] }, attempts: { $lt: MAX_ATTEMPTS } },
    { $set: { status: 'PENDING' }, $inc: { attempts: 1 } },
    { returnDocument: 'after' },
  );
  if (!winner) {
    throw new ApiError('This dispatch row cannot be retried.', 409, 'DISPATCH_NOT_RETRYABLE');
  }
  return runDispatchRow(logId);
}

export async function listDispatch({ page = 1, limit = 20, status, issueId } = {}) {
  const filter = {};
  if (status) filter.status = status;
  if (issueId) filter.issueId = issueId;
  const [rows, total] = await Promise.all([
    DispatchLog.find(filter)
      .sort({ updatedAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate('issueId', 'title')
      .lean(),
    DispatchLog.countDocuments(filter),
  ]);
  return {
    rows,
    pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
  };
}

/** Called inside the rejection transaction — refunds are untouched. */
export async function cancelOpenDispatchForIssue(issueId, session) {
  await DispatchLog.updateMany(
    { issueId, status: { $in: ['PENDING', 'FAILED'] } },
    { $set: { status: 'CANCELLED', reason: 'ISSUE_REJECTED' } },
    { session },
  );
}

/** Public-safe tier-2 summary: NEVER email address, subject or body. */
export async function getEscalationSummary(issueId) {
  const row = await DispatchLog.findOne({ issueId, tier: 2, channel: 'EMAIL' })
    .populate('authorityId', 'nameEn')
    .lean();
  if (!row) return null;
  return {
    status: row.status,
    authorityName: row.authorityId?.nameEn ?? null,
    sentAt: row.sentAt,
  };
}

export { DISPATCH_STATUSES };
