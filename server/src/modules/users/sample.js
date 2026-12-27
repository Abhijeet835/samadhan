import { env } from '../../config/env.js';

// Reserved demo domains used by the early prototype. Never infer that a
// resident is a sample user from their display name, phone or location.
export const SAMPLE_DOMAIN = /@(?:samadhan\.local|example\.(?:org|net|com))$/i;

// Keep legacy example accounts out of public workflows. The provisioned
// operator account may have a local-only login name on older installations.
export function isPreviewAccount(user, mode = env.nodeEnv) {
  if (mode !== 'production' || !SAMPLE_DOMAIN.test(user.email)) return false;
  return user.role !== 'ADMIN' || user.email === 'demo.admin@samadhan.local';
}
