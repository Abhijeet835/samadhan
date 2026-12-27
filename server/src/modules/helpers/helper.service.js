// Local Mode business rules. FREE directory — no wallet fees.
// Safety: only VERIFIED non-hidden helpers in search; phone revealed ONLY
// after Connect (rolling 24 h, max 10); seeker PII never exposed to helpers.

import mongoose from 'mongoose';
import { requireOwnedImages } from '../uploads/uploads.service.js';
import { isCloudinaryConfigured } from '../../config/cloudinary.js';
import Helper from './helper.model.js';
import { mentionsMesra, stripMesra, checkCampusClaim } from './coverage.service.js';
import Connection from './connection.model.js';
import Review from './review.model.js';
import HelperFlag from './helperFlag.model.js';
import { SERVICE_SLOTS } from '../bookings/booking.slots.js';
import Booking from '../bookings/booking.model.js';
import { INDIA_STATES_AND_UTS, normalizeIndianState } from '../../constants/indiaLocations.js';
import User from '../users/user.model.js';
import AuditLog from '../tiers/auditLog.model.js';
import { notifyUsers } from '../notifications/notification.service.js';
import { getSetting } from '../wallet/wallet.service.js';
import { ApiError } from '../../utils/apiResponse.js';
import {
  AUTO_HIDE_FLAG_THRESHOLD,
  CONNECT_WINDOW_MS,
  DAILY_CONNECT_LIMIT,
  LOCAL_CATEGORIES,
  REVERIFY_FIELDS,
  SEARCH_RADII_KM,
} from './helper.constants.js';

// Override #7 / Phase 8B B6: contact guard lives in a shared util now.
import { assertNoContactInfo } from '../../utils/contactGuard.util.js';
export { assertNoContactInfo };

function toDisplayName(name) {
  const parts = String(name ?? '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'Anonymous';
  if (parts.length === 1) return parts[0];
  return `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.`;
}

const OWNER_FIELDS = ['displayName', 'photoUrl', 'phone', 'categories', 'experienceYears', 'bio', 'priceHint', 'basePricePaise', 'serviceLocation', 'radiusKm', 'servesBitMesra', 'isAvailable', 'schedule'];

function pickOwnerFields(data) {
  const patch = {};
  for (const field of OWNER_FIELDS) {
    if (data[field] !== undefined) patch[field] = data[field];
  }
  if (patch.serviceLocation) {
    patch.serviceLocation = { type: 'Point', ...patch.serviceLocation };
  }
  return patch;
}

export async function getHelperMeta() {
  const disabled = await getSetting('disabledHelperCategories');
  const disabledSet = new Set(disabled ?? []);
  return {
    categories: LOCAL_CATEGORIES.filter((c) => !disabledSet.has(c)),
    radii: [...SEARCH_RADII_KM],
    dailyConnectLimit: DAILY_CONNECT_LIMIT,
    photosEnabled: isCloudinaryConfigured,
    commissionPercent: 0,
    serviceSlots: SERVICE_SLOTS,
  };
}

async function assertCategoriesEnabled(categories) {
  if (!categories?.length) return;
  const disabled = await getSetting('disabledHelperCategories');
  if (categories.some((c) => (disabled ?? []).includes(c))) {
    throw new ApiError('One of the chosen categories is currently disabled.', 400, 'CATEGORY_DISABLED');
  }
}

export async function registerHelper(userId, data) {
  const user = await User.findById(userId).select('role').lean();
  if (user?.role === 'ADMIN') {
    throw new ApiError('Admin accounts cannot register helper profiles.', 403, 'FORBIDDEN');
  }
  if (await Helper.findOne({ userId })) {
    throw new ApiError('You already have a helper profile.', 409, 'HELPER_PROFILE_EXISTS');
  }
  assertNoContactInfo({ displayName: data.displayName, bio: data.bio, priceHint: data.priceHint, city: data.serviceLocation?.city, state: data.serviceLocation?.state });
  await assertCategoriesEnabled(data.categories);

  if (data.photoUrl) await requireOwnedImages(userId, [data.photoUrl]);
  const patch = pickOwnerFields(data);
  checkCampusClaim(patch);
  let helper;
  try {
    helper = await Helper.create({
      ...patch,
      userId,
      verificationStatus: 'PENDING',
      isHidden: false,
    });
  } catch (error) {
    // 7.1: parallel registrations — the unique userId index is the source of truth.
    if (error?.code === 11000) {
      throw new ApiError('You already have a helper profile.', 409, 'HELPER_PROFILE_EXISTS');
    }
    throw error;
  }
  return helper.toObject();
}

// 7.1: normalised comparison — rounded coordinates, undefined ≡ '', sorted
// categories — so re-sending unchanged values never resets verification.
function normCompareValue(field, value) {
  if (value === undefined || value === null) return '';
  if (field === 'categories') return [...value].sort().join(',');
  if (field === 'serviceLocation') {
    const v = typeof value?.toObject === 'function' ? value.toObject() : value;
    return JSON.stringify({
      coordinates: (v.coordinates ?? []).map((n) => Number(Number(n).toFixed(5))),
      address: v.address ?? '',
      city: v.city ?? '',
      state: v.state ?? '',
      pincode: v.pincode ?? '',
    });
  }
  return String(value);
}

export async function updateMyHelper(userId, data) {
  const helper = await Helper.findOne({ userId });
  if (!helper) throw new ApiError('Helper profile not found.', 404, 'HELPER_PROFILE_NOT_FOUND');

  assertNoContactInfo({ displayName: data.displayName, bio: data.bio, priceHint: data.priceHint, city: data.serviceLocation?.city, state: data.serviceLocation?.state });
  await assertCategoriesEnabled(data.categories);
  if (data.photoUrl) await requireOwnedImages(userId, [data.photoUrl]);
  const patch = pickOwnerFields(data);

  const plain = helper.toObject();
  checkCampusClaim({ ...plain, ...patch });
  const changed = (field) =>
    patch[field] !== undefined && normCompareValue(field, patch[field]) !== normCompareValue(field, plain[field]);

  // Override #4: identity/location changes on a VERIFIED helper → re-verify.
  if (helper.verificationStatus === 'VERIFIED') {
    if (REVERIFY_FIELDS.some(changed) || (plain.servesBitMesra && (changed('bio') || changed('radiusKm')))) patch.verificationStatus = 'PENDING';
  } else if (helper.verificationStatus === 'REJECTED') {
    // 7.1: fixing identity fields or bio is a resubmission → back to PENDING.
    if (REVERIFY_FIELDS.some(changed) || changed('bio')) {
      patch.verificationStatus = 'PENDING';
      patch.rejectionReason = '';
    }
  }

  const updated = await Helper.findOneAndUpdate({ _id: helper._id, updatedAt: helper.updatedAt }, { $set: patch }, { returnDocument: 'after', runValidators: true });
  if (!updated) throw new ApiError('The listing changed. Reload to try again.', 409, 'LISTING_CHANGED');
  if (patch.verificationStatus === 'PENDING' && helper.verificationStatus !== 'PENDING') {
    void notifyUsers({ userIds: [userId], type: 'HELPER_REVERIFICATION_REQUIRED', payload: { helperId: String(helper._id) } }).catch(() => {});
  }
  return updated.toObject();
}

export async function getHelperDashboard(userId, { page = 1, limit = 10 } = {}) {
  const helper = await Helper.findOne({ userId });
  if (!helper) throw new ApiError('Helper profile not found.', 404, 'HELPER_PROFILE_NOT_FOUND');

  const [connections, totalConnections, reviews] = await Promise.all([
    Connection.find({ helperId: helper._id })
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate('seekerId', 'name')
      .lean(),
    Connection.countDocuments({ helperId: helper._id }),
    Review.find({ helperId: helper._id }).sort({ createdAt: -1 }).limit(10).populate('seekerId', 'name').lean(),
  ]);

  return {
    helper: helper.toObject(), // owner view — includes phone
    stats: {
      connectCount: helper.connectCount,
      ratingAvg: helper.ratingAvg,
      ratingCount: helper.ratingCount,
      flagCount: helper.flagCount,
    },
    connections: {
      items: connections.map((c) => ({
        _id: String(c._id),
        seekerName: toDisplayName(c.seekerId?.name),
        connectedAt: c.createdAt,
      })),
      pagination: { page, limit, total: totalConnections, totalPages: Math.max(1, Math.ceil(totalConnections / limit)) },
    },
    reviews: reviews.map((r) => ({
      reviewerName: toDisplayName(r.seekerId?.name),
      rating: r.rating,
      comment: r.comment,
      createdAt: r.createdAt,
    })),
  };
}

function esc(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export const SERVICE_TERMS = {
  CAB_AUTO: 'taxi cab auto driver ride टैक्सी कैब ऑटो चालक ड्राइवर',
  PLUMBER_ELECTRICIAN: 'plumber plumbing electrician wiring electrical pipe tap प्लंबर प्लम्बिंग नल पाइप बिजली इलेक्ट्रीशियन',
  APPLIANCE_REPAIR: 'ac fridge washing machine refrigerator appliance repair cooling एसी फ्रिज मशीन उपकरण मरम्मत',
  GARAGE_MECHANIC: 'vehicle mechanic garage car bike scooter गाड़ी गैराज गैरेज मैकेनिक बाइक कार',
  HOUSE_CLEANING: 'clean cleaning housekeeping pest सफाई कीट',
  CARPENTER: 'wood door furniture carpenter locksmith carpentry बढ़ई फर्नीचर लकड़ी चाबी ताला',
  PAINTER: 'painter painting paint waterproofing रंग पुताई पेंटर पेंटिंग',
  PACKERS_MOVERS: 'packers movers shifting moving transport पैकर्स मूवर्स शिफ्टिंग सामान',
  OTHER_LOCAL: 'other अन्य',
};
const areas = INDIA_STATES_AND_UTS.flatMap(entry => [entry, ...entry.cities]);

// Match combinations like "बेंगलुरु में बिजली" even when the provider
// wrote an English bio. Keep location, category and radius filters independent.
export function buildProviderTextFilter({ state, city, q }, disabled = []) {
  const match = {};
  if (mentionsMesra(q) || mentionsMesra(city)) {
    match.servesBitMesra = true;
    q = stripMesra(q);
    city = stripMesra(city);
  }
  if (state) match['serviceLocation.state'] = new RegExp(`^${esc(normalizeIndianState(state))}$`, 'i');
  if (city) match['serviceLocation.city'] = new RegExp(esc(city), 'i');
  const terms = [...new Set((q || '').toLowerCase().trim().split(/[\s,]+/)
    .filter(term => term && !['in', 'near', 'में', 'के', 'पास', '&'].includes(term)))];
  if (terms.length) {
    match.$and = terms.map(term => {
      const places = areas.filter(({ nameEn, nameHi }) => nameEn.toLowerCase() === term || nameHi === term)
        .flatMap(({ nameEn, nameHi }) => [nameEn, nameHi]);
      const area = new RegExp([term, ...places].map(esc).join('|'), 'i');
      const rx = new RegExp(esc(term), 'i');
      const cats = LOCAL_CATEGORIES.filter(key => !disabled.includes(key) &&
        SERVICE_TERMS[key].split(' ').some(word => word === term || (term.length > 2 && word.startsWith(term))));
      return { $or: [
        { displayName: rx }, { bio: rx },
        { 'serviceLocation.city': area }, { 'serviceLocation.state': area },
        ...(cats.length ? [{ categories: { $in: cats } }] : []),
      ] };
    });
  }
  return match;
}

/**
 * Provider search: supports BOTH nearby geo search (lat/lng provided, with
 * dual radius check) AND nationwide directory browsing (state/city/category/q
 * without GPS). Only reviewed providers accepting requests can appear.
 */
export async function searchHelpers({ category, lat, lng, state, city, q, radiusKm = 5, sort, page = 1, limit = 12 }, viewer) {
  const disabled = await getSetting('disabledHelperCategories');
  if (category && disabled.includes(category)) {
    return { items: [], pagination: { page, limit, total: 0, totalPages: 1 } };
  }
  const hasGeo = Number.isFinite(lat) && Number.isFinite(lng);
  const textMatch = buildProviderTextFilter({ state, city, q }, disabled);
  const baseQuery = {
    ...listingScope(viewer),
    isAvailable: true,
    verificationStatus: 'VERIFIED',
    isHidden: false,
    ...(category ? { categories: category } : {}),
    ...textMatch,
  };

  const sortOrder = sort || (hasGeo ? 'nearest' : 'rating');
  const sortStage = {
    nearest: hasGeo ? { distanceM: 1, ratingAvg: -1 } : { ratingAvg: -1, bookingCount: -1 },
    rating: { ratingAvg: -1, ratingCount: -1, ...(hasGeo ? { distanceM: 1 } : { bookingCount: -1 }) },
    price_asc: { basePricePaise: 1, ratingAvg: -1 },
    price_desc: { basePricePaise: -1, ratingAvg: -1 },
    bookings: { bookingCount: -1, ratingAvg: -1 },
  }[sortOrder] ?? { ratingAvg: -1 };

  const pipeline = hasGeo
    ? [
        {
          $geoNear: {
            near: { type: 'Point', coordinates: [lng, lat] },
            distanceField: 'distanceM',
            spherical: true,
            key: 'serviceLocation',
            maxDistance: radiusKm * 1000,
            query: baseQuery,
          },
        },
        { $match: { $expr: { $lte: ['$distanceM', { $multiply: ['$radiusKm', 1000] }] } } },
      ]
    : [{ $match: baseQuery }];

  pipeline.push(
    { $lookup: {
      from: User.collection.name, localField: 'userId', foreignField: '_id',
      pipeline: [{ $match: { isActive: true } }, { $project: { _id: 1 } }], as: 'owner',
    } },
    { $match: { 'owner.0': { $exists: true } } },
    { $unset: 'owner' },
    ...(disabled.length ? [
      { $set: { categories: { $filter: { input: '$categories', cond: { $not: [{ $in: ['$$this', disabled] }] } } } } },
      { $match: { 'categories.0': { $exists: true } } },
    ] : []),
    { $sort: { ...sortStage, _id: -1 } },
    {
      $facet: {
        items: [
          { $skip: (page - 1) * limit },
          { $limit: limit },
          { $project: { phone: 0, userId: 0, totalEarningsPaise: 0, rejectionReason: 0, flagCount: 0, reservationVersion: 0, __v: 0 } },
          ...(hasGeo ? [{ $addFields: { distanceM: { $round: ['$distanceM', 0] } } }] : []),
        ],
        total: [{ $count: 'n' }],
      },
    },
  );

  const [result] = await Helper.aggregate(pipeline);
  const total = result.total[0]?.n ?? 0;
  return {
    campus: textMatch.servesBitMesra ? 'BIT_MESRA' : null,
    items: result.items.map((item) => ({ ...item, serviceLocation: publicServiceLocation(item.serviceLocation) })),
    pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
  };
}

// Phase 8A privacy: public responses show an approximate area (≈110 m) and no
// street address. Owner dashboard/PATCH and admin responses keep exact data.
function publicServiceLocation(loc) {
  if (!loc) return loc;
  const { address, ...rest } = loc;
  return { ...rest, coordinates: (loc.coordinates ?? []).map((n) => Number(Number(n).toFixed(3))) };
}

// Only an authenticated server-side user record can opt into the test directory.
function listingScope(viewer) {
  return viewer?.isPractice ? { isSample: true, isPractice: true } : { isSample: false, isPractice: { $ne: true } };
}

export async function getHelperById(helperId, viewerUserId, { page = 1, limit = 10 } = {}) {
  const helper = await Helper.findById(helperId).lean();
  if (!helper) throw new ApiError('Helper not found.', 404, 'HELPER_NOT_FOUND');

  const viewer = viewerUserId ? await User.findById(viewerUserId).select('role isPractice').lean() : null;
  const isOwner = viewerUserId && String(helper.userId) === String(viewerUserId);
  const isAdmin = viewer?.role === 'ADMIN';
  if (!isOwner && !isAdmin && (helper.isSample !== Boolean(viewer?.isPractice) ||
      Boolean(helper.isPractice) !== Boolean(viewer?.isPractice) || helper.verificationStatus !== 'VERIFIED' || helper.isHidden ||
      !await User.exists({ _id: helper.userId, isActive: true }))) {
    throw new ApiError('Helper not found.', 404, 'HELPER_NOT_FOUND');
  }

  // phone NEVER appears here — even for the owner (dashboard/PATCH only).
  const { phone, userId, rejectionReason, flagCount, totalEarningsPaise, ...publicProfile } = helper;
  if (!isOwner && !isAdmin) {
    publicProfile.serviceLocation = publicServiceLocation(helper.serviceLocation);
    const disabled = await getSetting('disabledHelperCategories');
    publicProfile.categories = helper.categories.filter(c => !disabled.includes(c));
    if (!publicProfile.categories.length) throw new ApiError('Provider not found.', 404, 'HELPER_NOT_FOUND');
  }

  const [breakdownAgg, reviews, totalReviews] = await Promise.all([
    Review.aggregate([
      { $match: { helperId: helper._id } },
      { $group: { _id: '$rating', n: { $sum: 1 } } },
    ]),
    Review.find({ helperId })
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate('seekerId', 'name')
      .lean(),
    Review.countDocuments({ helperId }),
  ]);

  const ratingBreakdown = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  for (const row of breakdownAgg) ratingBreakdown[row._id] = row.n;

  const viewerState = {
    isAuthenticated: !!viewerUserId,
    isOwner: !!isOwner,
    hasConnected: false,
    hasBooked: false,
    hasFlagged: false,
    myReview: null,
  };
  if (viewerUserId) {
    const [connected, booked, flagged, myReview] = await Promise.all([
      Connection.exists({ seekerId: viewerUserId, helperId }),
      Booking.exists({ consumerId: viewerUserId, helperId, status: 'COMPLETED' }),
      HelperFlag.exists({ userId: viewerUserId, helperId }),
      Review.findOne({ helperId, seekerId: viewerUserId }).lean(),
    ]);
    viewerState.hasConnected = !!connected;
    viewerState.hasBooked = !!booked;
    viewerState.hasFlagged = !!flagged;
    viewerState.myReview = myReview;
  }

  return {
    helper: publicProfile,
    ratingBreakdown,
    reviews: {
      items: reviews.map((r) => ({
        _id: r._id,
        reviewerName: toDisplayName(r.seekerId?.name),
        rating: r.rating,
        comment: r.comment,
        createdAt: r.createdAt,
      })),
      pagination: { page, limit, total: totalReviews, totalPages: Math.max(1, Math.ceil(totalReviews / limit)) },
    },
    viewer: viewerState,
  };
}

function connectResponse(helper, windowCount) {
  return {
    phone: helper.phone,
    whatsappUrl: `https://wa.me/91${helper.phone}?text=${encodeURIComponent('Hi, I found your service on Samadhan and would like to enquire.')}`,
    safetyNoteKey: 'local.safetyNote',
    remainingToday: Math.max(0, DAILY_CONNECT_LIMIT - windowCount),
    isSample: helper.isSample,
  };
}

// A write on the seeker's account serializes the rolling quota across API
// instances. A concurrent retry sees the first connection after commit.
export async function connectHelper({ seekerId, helperId }) {
  const { contact, event } = await mongoose.connection.transaction(async (session) => {
    const seeker = await User.findOneAndUpdate(
      { _id: seekerId, isActive: true }, { $inc: { __v: 1 } }, { session, timestamps: false },
    ).select('name');
    if (!seeker) throw new ApiError('Inactive account.', 403, 'ACCOUNT_DISABLED');

    const helper = await Helper.findOne({ _id: helperId, isSample: false, verificationStatus: 'VERIFIED', isHidden: false }).session(session);
    if (!helper || !await User.exists({ _id: helper.userId, isActive: true }).session(session)) {
      throw new ApiError('Helper not found.', 404, 'HELPER_NOT_FOUND');
    }
    if (String(helper.userId) === String(seekerId)) {
      throw new ApiError('You cannot connect to yourself.', 409, 'CANNOT_CONNECT_SELF');
    }
    const disabled = await getSetting('disabledHelperCategories');
    if (!helper.isAvailable || !helper.categories.some(c => !disabled.includes(c))) {
      throw new ApiError('Provider unavailable.', 409, 'HELPER_UNAVAILABLE');
    }
    const recent = { seekerId, createdAt: { $gte: new Date(Date.now() - CONNECT_WINDOW_MS) } };
    const count = await Connection.countDocuments(recent).session(session);
    if (await Connection.exists({ ...recent, helperId }).session(session)) {
      return { contact: connectResponse(helper, count) };
    }
    if (count >= DAILY_CONNECT_LIMIT) {
      throw new ApiError('Daily contact limit reached.', 429, 'CONNECT_LIMIT_EXCEEDED');
    }
    const first = !await Connection.exists({ seekerId, helperId }).session(session);
    const [connection] = await Connection.create([{ seekerId, helperId }], { session });
    if (first) {
      await Helper.updateOne({ _id: helperId }, { $inc: { connectCount: 1 } }, { session });
    }
    return {
      contact: connectResponse(helper, count + 1),
      event: first && {
        userIds: [helper.userId], type: 'HELPER_NEW_CONNECT',
        payload: { helperId: String(helperId), seekerName: toDisplayName(seeker.name) },
        dedupeKey: `connect:${connection._id}`,
      },
    };
  });
  if (event) await notifyUsers(event);
  return contact;
}

export async function upsertReview({ seekerId, helperId, rating, comment }) {
  assertNoContactInfo({ comment });
  const result = await mongoose.connection.transaction(async (session) => {
    const member = await User.findById(seekerId).select('isPractice').session(session).lean();
    // Serialize rating changes for this provider across API instances. The
    // helper update and the review commit together, even on concurrent edits.
    const helper = await Helper.findOneAndUpdate(
      { _id: helperId, ...listingScope(member), verificationStatus: 'VERIFIED', isHidden: false },
      { $inc: { __v: 1 } }, { session },
    );
    if (!helper) throw new ApiError('Helper not found.', 404, 'HELPER_NOT_FOUND');
    if (String(helper.userId) === String(seekerId)) {
      throw new ApiError('You cannot review your own listing.', 409, 'CANNOT_REVIEW_SELF');
    }
    if (!await Booking.exists({ consumerId: seekerId, helperId, status: 'COMPLETED' }).session(session)) {
      throw new ApiError('Complete a booking before leaving a review.', 403, 'COMPLETED_BOOKING_REQUIRED');
    }

    const review = await Review.findOne({ helperId, seekerId }).session(session) ?? new Review({ helperId, seekerId });
    const updated = !review.isNew;
    review.rating = rating;
    review.comment = comment ?? '';
    await review.save({ session });

    const [agg] = await Review.aggregate([
      { $match: { helperId: helper._id } },
      { $group: { _id: null, avg: { $avg: '$rating' }, count: { $sum: 1 } } },
    ]).session(session);
    const ratingAvg = Math.round(agg.avg * 100) / 100;
    const ratingCount = agg.count;
    await Helper.updateOne({ _id: helperId }, { $set: { ratingAvg, ratingCount } }, { session });
    return { owner: helper.userId, review, ratingAvg, ratingCount, updated };
  });
  const { owner, ...response } = result;
  if (!response.updated) {
    await notifyUsers({
      userIds: [owner], type: 'HELPER_NEW_REVIEW', payload: { helperId: String(helperId), rating },
      dedupeKey: `review:${response.review._id}`,
    });
  }
  return response;
}

export async function flagHelper({ userId, helperId, reason }) {
  const helper = await Helper.findById(helperId);
  if (!helper || helper.isSample || helper.verificationStatus !== 'VERIFIED') {
    throw new ApiError('Helper not found.', 404, 'HELPER_NOT_FOUND');
  }
  if (String(helper.userId) === String(userId)) {
    throw new ApiError('You cannot flag your own helper profile.', 409, 'CANNOT_FLAG_SELF');
  }

  try {
    await HelperFlag.create({ helperId, userId, reason });
  } catch (error) {
    if (error?.code === 11000) {
      throw new ApiError('You have already flagged this helper.', 409, 'ALREADY_FLAGGED');
    }
    throw error;
  }

  const flagCount = await HelperFlag.countDocuments({ helperId, dismissed: false });
  await Helper.updateOne({ _id: helperId }, { $set: { flagCount } });

  const hidden = await Helper.findOneAndUpdate(
    { _id: helperId, isHidden: false, flagCount: { $gte: AUTO_HIDE_FLAG_THRESHOLD } },
    { $set: { isHidden: true } },
    { returnDocument: 'after' },
  );
  if (hidden) {
    await AuditLog.create({ action: 'HELPER_AUTO_HIDDEN', meta: { helperId: String(helperId), flagCount } });
    void notifyUsers({ userIds: [helper.userId], type: 'HELPER_AUTO_HIDDEN', payload: { helperId: String(helperId) } }).catch(() => {});
  }
  return { flagCount, isHidden: !!hidden };
}

export async function getMyConnectedHelpers(seekerId, { page = 1, limit = 10 } = {}) {
  const connections = await Connection.find({ seekerId }).sort({ createdAt: -1 }).lean();
  const latestByHelper = new Map();
  for (const c of connections) {
    const key = String(c.helperId);
    if (!latestByHelper.has(key)) latestByHelper.set(key, c.createdAt);
  }
  const visible = await Helper.distinct('_id', { _id: { $in: [...latestByHelper.keys()] }, isSample: false, verificationStatus: 'VERIFIED', isHidden: false });
  const allowed = new Set(visible.map(String));
  const ids = [...latestByHelper.keys()].filter(id => allowed.has(id));
  const total = ids.length;
  const pageIds = ids.slice((page - 1) * limit, page * limit);

  const [helpers, myReviews] = await Promise.all([
    Helper.find({ _id: { $in: pageIds }, isSample: false, verificationStatus: 'VERIFIED', isHidden: false }).select('-phone -userId -totalEarningsPaise -rejectionReason -flagCount').lean(),
    Review.find({ seekerId, helperId: { $in: pageIds } }).select('helperId').lean(),
  ]);
  const reviewed = new Set(myReviews.map((r) => String(r.helperId)));

  const items = pageIds
    .map((id) => {
      const helper = helpers.find((h) => String(h._id) === id);
      return helper
        ? { helper: { ...helper, serviceLocation: publicServiceLocation(helper.serviceLocation) }, lastConnectedAt: latestByHelper.get(id), hasReviewed: reviewed.has(id) }
        : null;
    })
    .filter(Boolean);

  return { items, pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) } };
}

export async function adminListHelpers({ page = 1, limit = 20, verificationStatus, isHidden, category } = {}) {
  const filter = { isSample: false };
  if (verificationStatus) filter.verificationStatus = verificationStatus;
  if (isHidden !== undefined) filter.isHidden = isHidden === 'true';
  if (category) filter.categories = category;

  const [rows, total] = await Promise.all([
    Helper.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate('userId', 'name email')
      .lean(),
    Helper.countDocuments(filter),
  ]);
  return { rows, pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) } };
}

/** Admin verify/reject/unhide. Audit snapshots carry ONLY the three fields. */
export async function adminPatchHelper(helperId, patch, actor) {
  const helper = await Helper.findById(helperId);
  if (!helper) throw new ApiError('Helper not found.', 404, 'HELPER_NOT_FOUND');

  const before = {
    verificationStatus: helper.verificationStatus,
    isHidden: helper.isHidden,
    rejectionReason: helper.rejectionReason,
  };

  const set = {};
  if (patch.verificationStatus === 'VERIFIED') {
    if (helper.isSample) throw new ApiError('Sample listing.', 409, 'HELPER_UNAVAILABLE');
    if (helper.servesBitMesra && patch.campusReviewedAt !== helper.updatedAt.toISOString()) {
      throw new ApiError('Confirm the latest campus coverage details.', 409, 'REVIEW_CAMPUS_COVERAGE');
    }
    checkCampusClaim(helper);
  }
  if (patch.verificationStatus) {
    set.verificationStatus = patch.verificationStatus;
    set.rejectionReason = patch.verificationStatus === 'REJECTED' ? (patch.rejectionReason ?? '') : '';
  }
  if (patch.isHidden !== undefined) {
    set.isHidden = patch.isHidden;
    if (patch.isHidden === false) {
      // Unhide dismisses existing flags; only non-dismissed flags count later.
      await HelperFlag.updateMany({ helperId, dismissed: false }, { $set: { dismissed: true } });
      set.flagCount = 0;
    }
  }

  const updated = await Helper.findOneAndUpdate(
    { _id: helperId, ...(patch.verificationStatus === 'VERIFIED' && { updatedAt: helper.updatedAt }) },
    { $set: set }, { returnDocument: 'after' },
  );
  if (!updated) throw new ApiError('The listing changed. Reload to review again.', 409, 'LISTING_CHANGED');
  const after = {
    verificationStatus: updated.verificationStatus,
    isHidden: updated.isHidden,
    rejectionReason: updated.rejectionReason,
  };
  await AuditLog.create({
    action: 'HELPER_ADMIN_PATCH',
    actorId: actor.userId,
    actorRole: 'ADMIN',
    meta: { helperId: String(helperId), before, after },
  });
  let type = null;
  if (patch.verificationStatus === 'VERIFIED') type = 'HELPER_VERIFIED';
  else if (patch.verificationStatus === 'REJECTED') type = 'HELPER_REJECTED';
  else if (patch.isHidden === false) type = 'HELPER_UNHIDDEN';
  if (type) {
    void notifyUsers({
      userIds: [helper.userId],
      type,
      payload: { helperId: String(helperId), ...(type === 'HELPER_REJECTED' ? { rejectionReason: updated.rejectionReason } : {}) },
    }).catch(() => {});
  }
  return updated.toObject();
}
