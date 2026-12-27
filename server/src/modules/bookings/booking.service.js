import mongoose from 'mongoose';

import Booking, { RESERVED_STATUSES } from './booking.model.js';
import { getServiceDay, requireFutureSlot } from './booking.slots.js';
import Helper from '../helpers/helper.model.js';
import { requireCampusCoverage } from '../helpers/coverage.service.js';
import User from '../users/user.model.js';
import AuditLog from '../tiers/auditLog.model.js';
import { chargeWallet, getSetting } from '../wallet/wallet.service.js';
import { notifyUsers } from '../notifications/notification.service.js';
import { assertNoContactInfo } from '../../utils/contactGuard.util.js';
import { ApiError } from '../../utils/apiResponse.js';

const CUSTOMER_ACTIONS = {
  PENDING: ['CANCELLED'],
  ACCEPTED: ['CANCELLED'],
  IN_PROGRESS: ['CANCELLED'],
  AWAITING_CONFIRMATION: ['COMPLETED', 'IN_PROGRESS', 'CANCELLED'],
};
const PROVIDER_ACTIONS = {
  PENDING: ['ACCEPTED', 'REJECTED'],
  ACCEPTED: ['IN_PROGRESS', 'CANCELLED'],
  IN_PROGRESS: ['AWAITING_CONFIRMATION', 'CANCELLED'],
};
const CONTACT_VISIBLE = ['ACCEPTED', 'IN_PROGRESS', 'AWAITING_CONFIRMATION'];

function slotTaken() {
  return new ApiError('That time is already reserved. Choose another slot.', 409, 'BOOKING_SLOT_TAKEN');
}

async function getBookableProvider(helperId, consumerId, session = null) {
  const helper = await Helper.findOne({ _id: helperId, verificationStatus: 'VERIFIED', isHidden: false })
    .session(session).lean();
  if (!helper || !await User.exists({ _id: helper.userId, isActive: true }).session(session)) {
    throw new ApiError('Provider not found.', 404, 'HELPER_NOT_FOUND');
  }
  if (String(helper.userId) === String(consumerId)) {
    throw new ApiError('You cannot book your own listing.', 409, 'CANNOT_BOOK_SELF');
  }
  const customer = await User.findOne({ _id: consumerId, isActive: true }).select('isPractice').session(session).lean();
  const practice = customer?.isPractice === true;
  if (!customer || !helper.isAvailable || helper.isSample !== practice || Boolean(helper.isPractice) !== practice) {
    throw new ApiError('This provider is unavailable.', 409, 'HELPER_UNAVAILABLE');
  }
  const disabled = await getSetting('disabledHelperCategories');
  helper.categories = helper.categories.filter((c) => !disabled.includes(c));
  if (!helper.categories.length) throw new ApiError('This service is disabled.', 409, 'CATEGORY_DISABLED');
  return helper;
}

function requireServiceArea(helper, address) {
  requireCampusCoverage(helper, address);
  if (['state', 'city'].some(field => address[field] && helper.serviceLocation?.[field] &&
      address[field].toLowerCase() !== helper.serviceLocation[field].toLowerCase())) {
    throw new ApiError('Select a provider in the service area.', 409, 'BOOKING_AREA_INVALID');
  }
}

function reservationFilter(providerUserId, consumerId, scheduledDate) {
  return { $or: [{ providerUserId }, { consumerId }], scheduledDate, status: { $in: RESERVED_STATUSES } };
}

export async function getAvailability({ helperId, scheduledDate }, consumerId) {
  const helper = await getBookableProvider(helperId, consumerId);
  const day = getServiceDay(scheduledDate, Date.now(), helper.schedule);
  const conflicts = reservationFilter(helper.userId, consumerId, day.scheduledDate);
  const reserved = await Booking.distinct('timeSlot', { ...conflicts, $nor: [overdue(new Date())] });
  return {
    ...day,
    categories: helper.categories,
    amountPaise: helper.basePricePaise,
    slots: day.slots.map((slot) => ({
      ...slot,
      available: slot.available && !reserved.includes(slot.label),
    })),
  };
}

// Keep private contact details scoped to an active, accepted appointment.
function presentBooking(booking, asProvider = false) {
  const { idempotencyKey, consumerId, helperId, ...view } = booking;
  const active = CONTACT_VISIBLE.includes(booking.status);
  const actions = asProvider ? PROVIDER_ACTIONS : CUSTOMER_ACTIONS;
  view.actions = (actions[booking.status] ?? []).filter(action =>
    action !== 'CANCELLED' || booking.paymentStatus === 'DIRECT' || ['PENDING', 'ACCEPTED'].includes(booking.status));
  if (!asProvider) view.consumerId = consumerId?._id ?? consumerId;
  if (asProvider) {
    view.helperId = helperId;
    view.consumerName = consumerId?.name;
    if (active) view.contactPhone = consumerId?.phone;
    else view.serviceAddress = { city: booking.serviceAddress?.city, state: booking.serviceAddress?.state };
  } else if (helperId?.displayName) {
    const { phone, ...publicHelper } = helperId;
    view.helperId = publicHelper;
    if (active && !helperId.isSample) view.contactPhone = phone;
  } else {
    view.helperId = helperId;
  }
  return view;
}

function verifyReplay(existing, consumerId, data) {
  if (String(existing.consumerId) !== String(consumerId) ||
      String(existing.helperId) !== data.helperId.toLowerCase() ||
      (data.category && data.category !== existing.category) ||
      existing.serviceTitle !== data.serviceTitle || existing.notes !== data.notes ||
      existing.timeSlot !== data.timeSlot || existing.scheduledDate !== data.scheduledDate ||
      (data.amountPaise != null && existing.amountPaise !== data.amountPaise) ||
      ['address', 'city', 'state', 'pincode'].some((k) => existing.serviceAddress?.[k] !== data.serviceAddress[k])) {
    throw new ApiError('Request key used for another booking.', 409, 'IDEMPOTENCY_KEY_CONFLICT');
  }
  return { booking: presentBooking(existing), idempotent: true };
}

export async function createBooking({ consumerId, data }) {
  const { idempotencyKey, helperId, scheduledDate, timeSlot, serviceAddress, serviceTitle, notes } = data;
  const prior = await Booking.findOne({ idempotencyKey }).lean();
  if (prior) return verifyReplay(prior, consumerId, data);
  assertNoContactInfo({ serviceTitle, notes });

  // Release an overdue hold even when the scheduled worker was asleep.
  await expireUnansweredBookings(new Date(), { $or: [{ consumerId }, { helperId, scheduledDate, timeSlot }] });
  let created;
  try {
    created = await mongoose.connection.transaction(async (session) => {
      const helper = await getBookableProvider(helperId, consumerId, session);
      const startsAt = requireFutureSlot(scheduledDate, timeSlot, helper.schedule);
      // Serialize against provider schedule, price and availability edits.
      await Helper.updateOne({ _id: helperId }, { $inc: { reservationVersion: 1 } }, { session, timestamps: false });
      const category = data.category || helper.categories[0];
      if (!helper.categories.includes(category)) {
        throw new ApiError('Choose a service offered by this provider.', 409, 'BOOKING_CATEGORY_INVALID');
      }
      // The client may echo the last quote as a precondition, never set a price.
      const amountPaise = helper.basePricePaise;
      if (data.amountPaise != null && data.amountPaise !== amountPaise) {
        throw new ApiError('The listed price has changed.', 409, 'BOOKING_PRICE_CHANGED');
      }
      requireServiceArea(helper, serviceAddress);
      const conflicts = reservationFilter(helper.userId, consumerId, scheduledDate);
      if (await Booking.exists({ ...conflicts, timeSlot }).session(session)) throw slotTaken();

      const pending = await Booking.countDocuments({ consumerId, helperId, status: 'PENDING' }).session(session);
      if (pending >= 3) throw new ApiError('Wait for the provider to reply to open requests.', 409, 'TOO_MANY_REQUESTS_PENDING');
      const respondBy = new Date(Math.min(startsAt.getTime(), Date.now() + 24 * 3600_000));
      const [doc] = await Booking.create([{
        consumerId, providerUserId: helper.userId, helperId, category, serviceTitle,
        scheduledDate, timeSlot, startsAt, respondBy, serviceAddress, notes, amountPaise,
        paymentStatus: 'DIRECT', commissionRatePercent: 0, commissionPaise: 0,
        providerPayoutPaise: 0, idempotencyKey,
      }], { session });
      return doc.toObject();
    });
  } catch (error) {
    if (error.code !== 11000 && error.code !== 'BOOKING_SLOT_TAKEN') throw error;
    const existing = await Booking.findOne({ idempotencyKey }).lean();
    if (existing) return verifyReplay(existing, consumerId, data);
    throw slotTaken();
  }

  await notifyUsers({
    userIds: [created.providerUserId],
    type: 'BOOKING_CREATED',
    payload: { bookingId: String(created._id), title: created.serviceTitle, amountPaise: created.amountPaise },
    dedupeKey: `booking:new:${created._id}`,
  });
  return { booking: presentBooking(created), idempotent: false };
}

const PROVIDER_FIELDS = 'displayName categories serviceLocation.city serviceLocation.state ratingAvg priceHint isSample phone';

async function listBookings(owner, asProvider, { page = 1, limit = 15, status } = {}) {
  const scope = asProvider ? { providerUserId: owner } : { consumerId: owner };
  if (!status || status === 'PENDING' || status === 'EXPIRED') await expireUnansweredBookings(new Date(), scope);
  const filter = status ? { ...scope, status } : scope;
  const [items, total, summary] = await Promise.all([
    Booking.find(filter)
      .sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit)
      .populate(asProvider ? 'consumerId' : 'helperId', asProvider ? 'name phone' : PROVIDER_FIELDS)
      .lean(),
    Booking.countDocuments(filter),
    asProvider ? Booking.aggregate([
      { $match: { providerUserId: new mongoose.Types.ObjectId(owner) } },
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]) : [],
  ]);
  const counts = Object.fromEntries(summary.map((row) => [row._id, row.count]));
  return {
    items: items.map((b) => presentBooking(b, asProvider)),
    ...(asProvider ? { summary: { counts, completedCount: counts.COMPLETED ?? 0 } } : {}),
    pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
  };
}

export const listProviderBookings = (id, query) => listBookings(id, true, query);
export const listMyBookings = (id, query) => listBookings(id, false, query);

export async function getBookingById(bookingId, viewerId, viewerRole) {
  const booking = await Booking.findById(bookingId)
    .populate('helperId', PROVIDER_FIELDS).populate('consumerId', 'name phone').lean();
  if (!booking) throw new ApiError('Booking not found.', 404, 'BOOKING_NOT_FOUND');
  const isConsumer = String(booking.consumerId?._id) === String(viewerId);
  const isProvider = String(booking.providerUserId) === String(viewerId);
  if (!isConsumer && !isProvider && viewerRole !== 'ADMIN') {
    throw new ApiError('You do not have access to this booking.', 403, 'FORBIDDEN');
  }
  if (isProvider) booking.helperId = booking.helperId?._id;
  return presentBooking(booking, isProvider);
}

// Only bookings with an outstanding hold from the old ledger move money.
// New bookings never debit, refund, or credit a wallet.
async function settleLegacyHold(booking, completed, session) {
  const type = completed ? 'BOOKING_PAYOUT' : 'BOOKING_REFUND';
  await chargeWallet({
    userId: completed ? booking.providerUserId : booking.consumerId,
    type, bookingId: booking._id,
    amountPaise: completed ? booking.providerPayoutPaise : booking.amountPaise,
    idempotencyKey: `${type}:${booking._id}`, session,
  });
}

export async function transitionBooking({ bookingId, actorId, actorRole, nextStatus, note = '' }) {
  const result = await mongoose.connection.transaction(async (session) => {
    const booking = await Booking.findById(bookingId).session(session);
    if (!booking) throw new ApiError('Booking not found.', 404, 'BOOKING_NOT_FOUND');
    const customer = String(booking.consumerId) === String(actorId);
    const provider = String(booking.providerUserId) === String(actorId);
    const admin = actorRole === 'ADMIN';
    if (!customer && !provider && !admin) throw new ApiError('Forbidden.', 403, 'FORBIDDEN');

    const allowed = [
      ...(customer || admin ? CUSTOMER_ACTIONS[booking.status] ?? [] : []),
      ...(provider || admin ? PROVIDER_ACTIONS[booking.status] ?? [] : []),
    ];
    if (note) assertNoContactInfo({ note });
    if (!allowed.includes(nextStatus) || (customer && nextStatus === 'CANCELLED' && booking.paymentStatus === 'HELD' &&
        !['PENDING', 'ACCEPTED'].includes(booking.status))) {
      throw new ApiError('Action not available for this booking.', 409, 'INVALID_TRANSITION');
    }
    const now = new Date();
    if (nextStatus === 'ACCEPTED') {
      if (booking.startsAt <= now || booking.respondBy <= now) throw new ApiError('Request expired.', 409, 'BOOKING_EXPIRED');
      const listing = await getBookableProvider(booking.helperId, booking.consumerId, session);
      requireServiceArea(listing, booking.serviceAddress);
      if (booking.paymentStatus === 'DIRECT') requireFutureSlot(booking.scheduledDate, booking.timeSlot, listing.schedule);
      await Helper.updateOne({ _id: listing._id }, { $inc: { reservationVersion: 1 } }, { session, timestamps: false });
      if (!listing.categories.includes(booking.category) || !listing.userId.equals(booking.providerUserId)) {
        throw new ApiError('This service is no longer available.', 409, 'HELPER_UNAVAILABLE');
      }
      booking.acceptedAt = now;
    }
    if (nextStatus === 'IN_PROGRESS') {
      if (booking.startsAt > now) throw new ApiError('The booking has not started yet.', 409, 'BOOKING_NOT_STARTED');
      booking.startedAt ??= now;
      booking.workReportedAt = undefined;
    }
    if (nextStatus === 'AWAITING_CONFIRMATION') booking.workReportedAt = now;

    const completed = nextStatus === 'COMPLETED';
    const cancelled = ['CANCELLED', 'REJECTED'].includes(nextStatus);
    if (completed || cancelled) {
      const held = booking.paymentStatus === 'HELD';
      if (held) {
        await settleLegacyHold(booking, completed, session);
        booking.paymentStatus = completed ? 'SETTLED' : 'REFUNDED';
      }
      if (completed) {
        booking.completedAt = now;
        await Helper.updateOne({ _id: booking.helperId }, {
          $inc: { bookingCount: 1, ...(held ? { totalEarningsPaise: booking.providerPayoutPaise } : {}) },
        }, { session });
      } else {
        booking.cancelledAt = now;
      }
    }

    const previous = booking.status;
    booking.status = nextStatus;
    booking.statusNote = note;
    await booking.save({ session });
    const [entry] = await AuditLog.create([{
      action: 'BOOKING_STATUS_CHANGED', actorId, actorRole,
      entity: 'booking', entityId: String(booking._id),
      before: { status: previous }, after: { status: nextStatus },
    }], { session });
    return { booking: booking.toObject(), provider, customer, entryId: entry._id };
  });

  const { booking, provider, customer, entryId } = result;
  await notifyUsers({
    userIds: [booking.consumerId, booking.providerUserId].filter((id) => String(id) !== String(actorId)),
    type: 'BOOKING_UPDATED',
    payload: { bookingId: String(booking._id), status: nextStatus, title: booking.serviceTitle, forProvider: customer },
    dedupeKey: `booking:change:${entryId}`,
  });
  return presentBooking(booking, provider);
}

// Conditional updates allow multiple scheduler instances to sweep safely.
function overdue(now) {
  return { status: 'PENDING', paymentStatus: 'DIRECT', $or: [{ startsAt: { $lte: now } }, { respondBy: { $lte: now } }] };
}

export async function expireUnansweredBookings(now = new Date(), scope = {}) {
  const filter = { $and: [overdue(now), scope] };
  const pending = await Booking.find(filter).sort({ startsAt: 1 }).select('_id').limit(200).lean();
  let expired = 0;
  for (const row of pending) {
    const booking = await Booking.findOneAndUpdate({ ...filter, _id: row._id },
      { $set: { status: 'EXPIRED', cancelledAt: now } }, { returnDocument: 'after' });
    if (!booking) continue;
    expired++;
    await notifyUsers({
      userIds: [booking.consumerId], type: 'BOOKING_UPDATED',
      payload: { bookingId: String(booking._id), status: 'EXPIRED', title: booking.serviceTitle },
      dedupeKey: `booking:expired:${booking._id}`,
    });
  }
  return expired;
}
