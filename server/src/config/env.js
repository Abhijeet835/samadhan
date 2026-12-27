import { randomBytes } from 'node:crypto';
import dotenv from 'dotenv';

// Integration tests use a disposable replica set and must not pick up live services.
if (!['test', 'preview'].includes(process.env.NODE_ENV)) dotenv.config({ quiet: true });

const toPort = (value, fallback) => {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
};

const renderOrigin = process.env.RENDER_EXTERNAL_URL?.trim() || '';
const rawClientUrl = (process.env.CLIENT_URL ?? 'http://localhost:5173').trim();
const clientOrigins = rawClientUrl
  .split(',')
  .map((origin) => origin.trim().replace(/\/+$/, ''))
  .filter(Boolean);

export const env = Object.freeze({
  nodeEnv: process.env.NODE_ENV?.trim() || 'development',
  port: toPort(process.env.PORT, 5000),
  proxyHops: /^\d$/.test(process.env.TRUST_PROXY_HOPS ?? '') ? Number(process.env.TRUST_PROXY_HOPS) : (renderOrigin ? 1 : 0),
  mongoUri: (process.env.MONGO_URI ?? '').trim(),
  clientUrl: clientOrigins[0] ?? 'http://localhost:5173',
  clientOrigins: Object.freeze(clientOrigins),
  jwtSecret: process.env.JWT_SECRET || (process.env.NODE_ENV === 'production' ? '' : randomBytes(48).toString('hex')),
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '20m',
  adminEmail: (process.env.ADMIN_EMAIL ?? '').trim(),
  adminPhone: (process.env.ADMIN_PHONE ?? '').trim(),
  adminPassword: process.env.ADMIN_PASSWORD || '',
  cloudinaryCloudName: (process.env.CLOUDINARY_CLOUD_NAME ?? '').trim(),
  cloudinaryApiKey: (process.env.CLOUDINARY_API_KEY ?? '').trim(),
  cloudinaryApiSecret: (process.env.CLOUDINARY_API_SECRET ?? '').trim(),
  enableMemberEmail: process.env.ENABLE_MEMBER_EMAIL === 'true',
  enableLiveOutreach: process.env.ENABLE_LIVE_OUTREACH === 'true',
  bufferImageAssetId: (process.env.BUFFER_IMAGE_ASSET_ID ?? '').trim(),
  resendApiKey: (process.env.RESEND_API_KEY ?? '').trim(),
  smtpHost: (process.env.SMTP_HOST ?? '').trim(),
  smtpPort: toPort(process.env.SMTP_PORT, 587),
  smtpSecure: (process.env.SMTP_SECURE ?? '').trim() === 'true',
  smtpUser: (process.env.SMTP_USER ?? '').trim(),
  smtpPass: process.env.SMTP_PASS ?? '',
  smtpFrom: (process.env.SMTP_FROM ?? 'Samadhan <no-reply@samadhan.local>').trim(),
  dispatchOverrideTo: (process.env.DISPATCH_OVERRIDE_TO ?? '').trim(),
  n8nWebhookUrl: (process.env.N8N_WEBHOOK_URL ?? '').trim(),
  n8nWebhookSecret: process.env.N8N_WEBHOOK_SECRET ?? '',
  enableCron: (process.env.ENABLE_CRON ?? 'true').trim() !== 'false',
  publicShareBaseUrl: (process.env.PUBLIC_SHARE_BASE_URL?.trim() || renderOrigin || 'http://localhost:5000').replace(/\/+$/, ''),
  defaultSocialImageUrl: (process.env.DEFAULT_SOCIAL_IMAGE_URL ?? '').trim(),
  geminiApiKey: process.env.GEMINI_API_KEY ?? '',
  aiChatDailyLimit: process.env.AI_CHAT_DAILY_LIMIT === '0' ? 0 : toPort(process.env.AI_CHAT_DAILY_LIMIT, 60),
  aiDailyLimit: process.env.AI_DAILY_LIMIT === '0' ? 0 : toPort(process.env.AI_DAILY_LIMIT, 100),
  geminiModel: (process.env.GEMINI_MODEL ?? 'gemini-3.5-flash-lite').trim(),
  bufferApiKey: process.env.BUFFER_API_KEY ?? '',
  bufferChannelX: (process.env.BUFFER_CHANNEL_X ?? '').trim(),
  bufferChannelFb: (process.env.BUFFER_CHANNEL_FB ?? '').trim(),
  bufferChannelIg: (process.env.BUFFER_CHANNEL_IG ?? '').trim(),
  bufferPostMode: (process.env.BUFFER_POST_MODE ?? 'shareNow').trim() === 'addToQueue' ? 'addToQueue' : 'shareNow',
  telegramBotToken: process.env.TELEGRAM_BOT_TOKEN ?? '',
  telegramChatId: (process.env.TELEGRAM_CHAT_ID ?? '').trim(),
  redditSubreddit: (process.env.REDDIT_SUBREDDIT ?? '').trim(),
  redditClientId: process.env.REDDIT_CLIENT_ID ?? '',
  redditClientSecret: process.env.REDDIT_CLIENT_SECRET ?? '',
  redditRefreshToken: process.env.REDDIT_REFRESH_TOKEN ?? '',
  redditUserAgent: (process.env.REDDIT_USER_AGENT ?? '').trim(),
  cronSecret: process.env.CRON_SECRET ?? '',
  allowDemoSeed: (process.env.ALLOW_DEMO_SEED ?? '').trim() === 'true',
  renderGitCommit: process.env.RENDER_GIT_COMMIT ?? null,
});

export const isProduction = env.nodeEnv === 'production';

// Boot-time validation in production: fail fast listing ALL problems, never
// printing secret values. Development keeps current leniency.
export function validateProductionEnv() {
  if (!isProduction) return [];
  const problems = [];
  if (!env.mongoUri) problems.push('MONGO_URI is required');
  if (!env.jwtSecret || env.jwtSecret.length < 32 || /example|dev_jwt|samadhan_dev/i.test(env.jwtSecret)) {
    problems.push('JWT_SECRET must be ≥32 chars and not an example/default value');
  }
  for (const url of [...env.clientOrigins, env.publicShareBaseUrl]) {
    try {
      const origin = new URL(url);
      if (origin.protocol !== 'https:' || origin.origin !== url) throw new Error();
    } catch { problems.push('CLIENT_URL and PUBLIC_SHARE_BASE_URL must be HTTPS origins without paths or credentials'); }
  }
  const mail = env.resendApiKey || env.smtpHost;
  if (env.enableMemberEmail && (!mail || env.dispatchOverrideTo)) {
    problems.push('Member email requires RESEND_API_KEY or SMTP_HOST and no DISPATCH_OVERRIDE_TO');
  }
  if ((env.enableMemberEmail || env.enableLiveOutreach) && mail &&
      (!env.smtpFrom.includes('@') || /@samadhan\.local|[\r\n]/i.test(env.smtpFrom))) {
    problems.push('Configure a verified SMTP_FROM address');
  }
  if (!env.clientOrigins.length) problems.push('CLIENT_URL is required');
  if (!env.publicShareBaseUrl) problems.push('PUBLIC_SHARE_BASE_URL is required');
  return problems;
}
