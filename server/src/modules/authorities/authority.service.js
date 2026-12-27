import { env } from '../../config/env.js';
import { isSampleAuthority } from '../tiers/outreach.service.js';
import Authority from './authority.model.js';
import { normalizeIssueCategory } from '../issues/issue.model.js';
import { ApiError } from '../../utils/apiResponse.js';

/** trim → lowercase → strip diacritics → collapse spaces. */
export function normaliseCity(value) {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

// Leave fixtures visible to administrators for cleanup, never route a public
// report to one. Local preview/test databases still exercise simulated sends.
function unavailableInbox(contact) {
  return env.nodeEnv === 'production' && isSampleAuthority(contact);
}

export async function listAuthorities() {
  const contacts = await Authority.find().sort({ isFallback: 1, nameEn: 1 }).lean();
  return contacts.map(item => unavailableInbox(item) ? { ...item, sampleInbox: true } : item);
}

export function appropriateAuthority(issue, authority) {
  if (!authority?.isActive || authority.isFallback || unavailableInbox(authority)) return false;
  if (issue.scope !== 'GENERAL') return authority.scope !== 'GENERAL';
  return authority.scope === 'GENERAL' &&
    (authority.categories.includes(issue.category) || authority.categories.includes('*'));
}

function checkScope(data) {
  const general = data.scope === 'GENERAL';
  if (general ? data.isFallback || data.cityKeys?.length : !data.cityKeys?.length) {
    throw new ApiError('Use city names only for local contacts.', 400, 'AUTHORITY_SCOPE_INVALID');
  }
}

export async function createAuthority(data) {
  checkScope(data);
  const authority = await Authority.create({
    ...data,
    cityKeys: (data.cityKeys ?? []).map(normaliseCity),
  });
  return authority.toObject();
}

export async function updateAuthority(id, data) {
  const current = await Authority.findById(id).lean();
  if (!current) throw new ApiError('Authority not found.', 404, 'AUTHORITY_NOT_FOUND');
  if (data.scope && data.scope !== (current.scope || 'LOCAL')) {
    throw new ApiError('Create a new contact for another scope.', 400, 'AUTHORITY_SCOPE_INVALID');
  }
  const patch = { ...data };
  checkScope({ ...current, ...patch });
  if (current.scope === 'GENERAL') delete patch.cityKeys;
  if (patch.cityKeys) patch.cityKeys = patch.cityKeys.map(normaliseCity);
  const authority = await Authority.findByIdAndUpdate(id, { $set: patch }, { returnDocument: 'after', runValidators: true });
  if (!authority) {
    throw new ApiError('Authority not found.', 404, 'AUTHORITY_NOT_FOUND');
  }
  return authority.toObject();
}

/**
 * EXACT match priority (isActive only):
 * 1) same city + exact category  2) same city + '*'
 * 3) fallback + exact category  4) fallback + '*'  5) null.
 * Never throws — callers handle null explicitly.
 */
export async function matchAuthority(issue) {
  if (issue?.scope === 'GENERAL') return null;
  const cityKey = normaliseCity(issue?.location?.city);
  const category = normalizeIssueCategory(issue?.category);
  const contacts = await Authority.find({
    scope: { $ne: 'GENERAL' }, isActive: true, categories: { $in: [category, '*'] },
    $or: [{ isFallback: true }, ...(cityKey ? [{ cityKeys: cityKey }] : [])],
  }).sort({ _id: 1 }).lean();

  const active = contacts.filter(a => !unavailableInbox(a));
  const cityMatch = (a) => cityKey && a.cityKeys.includes(cityKey);
  const catMatch = (a) => a.categories.includes(category);
  const wildcard = (a) => a.categories.includes('*');

  return (
    active.find((a) => !a.isFallback && cityMatch(a) && catMatch(a)) ??
    active.find((a) => !a.isFallback && cityMatch(a) && wildcard(a)) ??
    active.find((a) => a.isFallback && catMatch(a)) ??
    active.find((a) => a.isFallback && wildcard(a)) ??
    null
  );
}
