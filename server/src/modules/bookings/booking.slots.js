import { ApiError } from '../../utils/apiResponse.js';

// India has a single time zone without daylight-saving transitions. Keep dates
// and the schedule independent of the time zone on the server or user's device.
export const BOOKING_HORIZON_DAYS = 90;
const IST_OFFSET = 330 * 60_000;
const DAY = 86_400_000;
const START_HOURS = [7, 9, 11, 14, 16, 18, 20];

function hourLabel(hour) {
  return `${String(hour % 12 || 12).padStart(2, '0')}:00 ${hour < 12 ? 'AM' : 'PM'}`;
}

export const SERVICE_SLOTS = Object.freeze(START_HOURS.map((hour) => ({
  hour,
  label: `${hourLabel(hour)} - ${hourLabel(hour + 2)}`,
})));

function istDate(now, offset) {
  return new Date(now + IST_OFFSET + offset * DAY).toISOString().slice(0, 10);
}

export function getServiceDay(date, now = Date.now(), schedule = {}) {
  const today = istDate(now, 0);
  const lastDate = istDate(now, BOOKING_HORIZON_DAYS);
  const scheduledDate = date ?? istDate(now, 1);
  const midnight = Date.parse(`${scheduledDate}T00:00:00+05:30`);
  if (!Number.isFinite(midnight) || istDate(midnight, 0) !== scheduledDate ||
      scheduledDate < today || scheduledDate > lastDate) {
    throw new ApiError('Choose a valid date within the booking window.', 400, 'BOOKING_DATE_INVALID');
  }
  const weekday = new Date(scheduledDate + 'T00:00:00Z').getUTCDay();
  const working = !schedule.weekdays?.length || schedule.weekdays.includes(weekday);
  return {
    today, lastDate, scheduledDate,
    slots: SERVICE_SLOTS.map(({ hour, label }) => {
      const startsAt = new Date(midnight + hour * 3600_000);
      const offered = !schedule.hours?.length || schedule.hours.includes(hour);
      return { label, startsAt, available: working && offered && startsAt.getTime() > now };
    }),
  };
}

export function requireFutureSlot(date, label, schedule) {
  const slot = getServiceDay(date, Date.now(), schedule).slots.find((s) => s.label === label);
  if (!slot?.available) throw new ApiError('Choose a future service slot.', 400, 'BOOKING_SLOT_INVALID');
  return slot.startsAt;
}
