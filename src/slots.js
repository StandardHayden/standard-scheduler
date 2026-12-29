import { TIMEZONE, addDaysYmd, todayYmd, zonedLocalToUtc, zonedParts } from './timezone.js';

export const MAX_DAYS_AHEAD = 60;

/**
 * @typedef {Object} WeeklyDay
 * @property {boolean} enabled
 * @property {string} start HH:MM
 * @property {string} end HH:MM
 *
 * @typedef {Object} Availability
 * @property {string} timezone
 * @property {Record<string, WeeklyDay>} days keys "0" (Sunday) through "6" (Saturday)
 *
 * @typedef {Object} EventType
 * @property {string} id
 * @property {string} slug
 * @property {string} name
 * @property {number} durationMinutes
 * @property {number} bufferMinutes
 * @property {string} locationType
 *
 * @typedef {Object} Booking
 * @property {string} id
 * @property {string} eventTypeId
 * @property {string} start ISO
 * @property {string} end ISO
 * @property {string} status
 *
 * @typedef {Object} Slot
 * @property {string} start ISO
 * @property {string} end ISO
 * @property {string} startLocal HH:MM
 * @property {string} label
 */

function minutesFromHm(hm) {
  const [h, m] = hm.split(':').map(Number);
  return h * 60 + m;
}

function hmFromMinutes(total) {
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function rangesOverlap(aStart, aEnd, bStart, bEnd) {
  return aStart < bEnd && bStart < aEnd;
}

function occupiedEnd(isoEnd, bufferMinutes) {
  return new Date(isoEnd).getTime() + bufferMinutes * 60_000;
}

/**
 * Build bookable slots for one calendar day in America/Chicago.
 *
 * Slots start at the day's open time and step by duration + buffer.
 * A slot is kept only when the meeting itself ends by close, it is still
 * in the future, and it does not overlap an existing confirmed booking
 * (bookings occupy duration + buffer).
 *
 * @param {Object} input
 * @param {string} input.date YYYY-MM-DD in America/Chicago
 * @param {EventType} input.eventType
 * @param {Availability} input.availability
 * @param {Booking[]} input.bookings
 * @param {Date} [input.now]
 * @returns {Slot[]}
 */
export function generateSlots({ date, eventType, availability, bookings, now = new Date() }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return [];
  const today = todayYmd(now);
  if (date > addDaysYmd(today, MAX_DAYS_AHEAD)) return [];
  const weekday = zonedParts(zonedLocalToUtc(date, '12:00')).weekday;
  const day = availability?.days?.[String(weekday)];
  if (!day?.enabled) return [];

  const duration = Number(eventType.durationMinutes);
  const buffer = Number(eventType.bufferMinutes || 0);
  if (!Number.isFinite(duration) || duration <= 0) return [];

  const open = minutesFromHm(day.start);
  const close = minutesFromHm(day.end);
  if (!(close > open)) return [];

  const step = duration + buffer;
  const confirmed = (bookings || []).filter((booking) => booking.status !== 'canceled');

  const slots = [];
  for (let startMin = open; startMin + duration <= close; startMin += step) {
    const startLocal = hmFromMinutes(startMin);
    const endLocal = hmFromMinutes(startMin + duration);
    const start = zonedLocalToUtc(date, startLocal);
    const end = zonedLocalToUtc(date, endLocal);
    if (start.getTime() <= now.getTime()) continue;

    const candidateStart = start.getTime();
    const candidateEnd = occupiedEnd(end.toISOString(), buffer);
    const conflict = confirmed.some((booking) => {
      const bookedStart = new Date(booking.start).getTime();
      const bookedEnd = occupiedEnd(booking.end, buffer);
      return rangesOverlap(candidateStart, candidateEnd, bookedStart, bookedEnd);
    });
    if (conflict) continue;

    slots.push({
      start: start.toISOString(),
      end: end.toISOString(),
      startLocal,
      endLocal,
      label: formatSlotLabel(start),
      timezone: TIMEZONE,
    });
  }
  return slots;
}

function formatSlotLabel(date) {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: TIMEZONE,
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(date);
}

/**
 * Dates in a month that still have at least one open slot.
 * @returns {string[]} YYYY-MM-DD
 */
export function openDaysInMonth({ year, month, eventType, availability, bookings, now = new Date() }) {
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const today = todayYmd(now);
  const open = [];
  for (let day = 1; day <= daysInMonth; day += 1) {
    const date = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    if (date < today) continue;
    const slots = generateSlots({ date, eventType, availability, bookings, now });
    if (slots.length > 0) open.push(date);
  }
  return open;
}

export function findSlot({ date, startIso, eventType, availability, bookings, now = new Date() }) {
  return generateSlots({ date, eventType, availability, bookings, now }).find((slot) => slot.start === startIso) || null;
}
