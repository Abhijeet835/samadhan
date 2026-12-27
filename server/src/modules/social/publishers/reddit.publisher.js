import { env } from '../../../config/env.js';

export function isConfigured() {
  return Boolean(env.redditClientId && env.redditClientSecret && env.redditRefreshToken &&
    env.redditUserAgent && /^[a-z0-9_]+$/i.test(env.redditSubreddit));
}

async function request(path, values) {
  if (!isConfigured()) throw new Error('Reddit is not configured');
  const credentials = Buffer.from(env.redditClientId + ':' + env.redditClientSecret).toString('base64');
  const base = { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': env.redditUserAgent };
  const auth = await fetch('https://www.reddit.com/api/v1/access_token', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10_000),
    headers: { ...base, Authorization: 'Basic ' + credentials },
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: env.redditRefreshToken }),
  });
  if (!auth.ok) throw new Error('Reddit authorization failed');
  const token = (await auth.json()).access_token;
  if (!token) throw new Error('Reddit authorization failed');

  const response = await fetch('https://oauth.reddit.com/api/' + path, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15_000),
    headers: { ...base, Authorization: 'Bearer ' + token },
    body: new URLSearchParams({ ...values, api_type: 'json' }),
  });
  if (response.status >= 500) throw new TypeError('Reddit delivery not confirmed');
  if (!response.ok) throw new Error('Reddit declined this request');
  const result = await response.json();
  if (result.json?.errors?.length || result.error) throw new Error('Reddit declined this request');
  return result.json?.data;
}

export async function publish(post) {
  const title = [post.titleEn, post.titleHi].filter(Boolean).join(' / ');
  const data = await request('submit', {
    sr: env.redditSubreddit, kind: 'self', title: Array.from(title).slice(0, 300).join(''),
    text: post.captionEn + '\n\n---\n\n' + post.captionHi,
  });
  if (!data?.id) throw new TypeError('Reddit delivery not confirmed');
  return {
    externalId: data.id,
    externalUrl: /^https:\/\/(?:www\.)?reddit\.com\//.test(data.url) ? data.url : '',
  };
}

export async function remove(post) {
  if (!post.externalId || !isConfigured()) return { removed: false };
  // Reddit requires the full submission name, including the t3_ prefix.
  await request('del', { id: 't3_' + post.externalId.replace(/^t3_/, '') });
  return { removed: true };
}
