import { env } from '../../../config/env.js';

const channel = platform => ({
  X: env.bufferChannelX, FACEBOOK: env.bufferChannelFb, INSTAGRAM: env.bufferChannelIg,
})[platform];

export function isConfigured(platform) {
  return Boolean(env.bufferApiKey && channel(platform) && (platform !== 'INSTAGRAM' || env.bufferImageAssetId));
}

async function graphql(query, variables) {
  const response = await fetch('https://api.buffer.com', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + env.bufferApiKey, 'Content-Type': 'application/json' },
    redirect: 'error', body: JSON.stringify({ query, variables }), signal: AbortSignal.timeout(12_000),
  });
  if (response.status >= 500) throw new TypeError('Buffer delivery not confirmed');
  if (!response.ok) throw new Error('Buffer HTTP ' + response.status);
  const result = await response.json();
  if (result.errors?.length || !result.data) throw new Error('Buffer could not process the request');
  return result.data;
}

function outcome(post) {
  if (!post?.id) throw new TypeError('Buffer delivery not confirmed');
  if (post.status === 'error') throw new Error('Buffer did not accept this post');
  return {
    externalId: post.id,
    externalUrl: /^https:\/\//.test(post.externalLink) ? post.externalLink : '',
    queued: post.status !== 'sent',
  };
}

export async function publish(post) {
  if (!isConfigured(post.platform)) throw new Error('Buffer channel is not connected');
  const bilingual = post.captionEn + '\n\n' + post.captionHi;
  const text = post.platform === 'X' || bilingual.length > 2200 ? post.captionEn : bilingual;
  if (text.length > (post.platform === 'X' ? 280 : 2200)) throw new Error('Caption exceeds platform limit');
  const instagram = post.platform === 'INSTAGRAM';
  const input = {
    channelId: channel(post.platform), schedulingType: 'automatic', mode: env.bufferPostMode || 'shareNow', text,
    assets: env.bufferImageAssetId ? [{ image: { id: env.bufferImageAssetId } }] : [],
    ...(instagram ? { metadata: { instagram: { type: 'post', shouldShareToFeed: true } } } : {}),
  };
  const { createPost } = await graphql(`
    mutation CreatePost($input: CreatePostInput!) {
      createPost(input: $input) {
        ... on PostActionSuccess { post { id status externalLink } }
        ... on MutationError { message }
      }
    }`, { input });
  if (createPost?.message) throw new Error('Buffer rejected the post. Check the channel and media.');
  return outcome(createPost?.post);
}

export async function readStatus(externalId) {
  const { post } = await graphql(`
    query Post($input: PostInput!) {
      post(input: $input) { id status externalLink }
    }`, { input: { id: externalId } });
  if (post?.status === 'error') return { failed: true };
  return outcome(post);
}

export async function remove(post) {
  if (!env.bufferApiKey || !post.externalId) return { removed: false };
  const { deletePost } = await graphql(`
    mutation DeletePost($input: DeletePostInput!) {
      deletePost(input: $input) { __typename ... on MutationError { message } }
    }`, { input: { id: post.externalId } });
  return { removed: deletePost?.__typename === 'DeletePostSuccess' };
}
