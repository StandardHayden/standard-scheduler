import { TIMEZONE } from '../timezone.js';

/**
 * Shared envelope for every outbound scheduler event.
 * The owner can send these payloads to email, SMS, webhooks, or a CRM.
 *
 * @typedef {Object} EventEnvelope
 * @property {string} event Event name, e.g. "booking.created"
 * @property {string} occurredAt ISO-8601 timestamp when the payload was built
 * @property {string} timezone Always "America/Chicago"
 * @property {string} source Always "standard-scheduler"
 */

/**
 * @typedef {Object} EventTypeSnapshot
 * @property {string} id
 * @property {string} slug
 * @property {string} name
 * @property {number} durationMinutes
 * @property {number} bufferMinutes
 * @property {'phone'|'teams'|'on-site'|'remote'} locationType
 * @property {string} description
 */

/**
 * @typedef {Object} BookingSnapshot
 * @property {string} id
 * @property {string} eventTypeId
 * @property {string} eventTypeSlug
 * @property {string} eventTypeName
 * @property {'phone'|'teams'|'on-site'|'remote'} locationType
 * @property {string} start ISO-8601 UTC start
 * @property {string} end ISO-8601 UTC end
 * @property {string} name Guest name
 * @property {string} email
 * @property {string} phone
 * @property {string} dentalOfficeName
 * @property {string} notes
 * @property {'confirmed'|'canceled'} status
 * @property {string} timezone
 * @property {string} createdAt
 * @property {string|null} canceledAt
 */

/**
 * @typedef {Object} WeeklyDayHours
 * @property {boolean} enabled
 * @property {string} start HH:MM local Chicago time
 * @property {string} end HH:MM local Chicago time
 *
 * @typedef {Object} AvailabilitySnapshot
 * @property {string} timezone
 * @property {Record<string, WeeklyDayHours>} days "0" Sunday through "6" Saturday
 */

function envelope(event) {
  return {
    event,
    occurredAt: new Date().toISOString(),
    timezone: TIMEZONE,
    source: 'standard-scheduler',
  };
}

/** @param {object} eventType @returns {EventTypeSnapshot} */
export function snapshotEventType(eventType) {
  return {
    id: eventType.id,
    slug: eventType.slug,
    name: eventType.name,
    durationMinutes: eventType.durationMinutes,
    bufferMinutes: eventType.bufferMinutes ?? 0,
    locationType: eventType.locationType,
    description: eventType.description || '',
    techId: eventType.techId || null,
    locationNote: eventType.locationNote || '',
  };
}

/** @param {object} booking @returns {BookingSnapshot} */
export function snapshotBooking(booking) {
  return {
    id: booking.id,
    eventTypeId: booking.eventTypeId,
    eventTypeSlug: booking.eventTypeSlug,
    eventTypeName: booking.eventTypeName,
    locationType: booking.locationType,
    start: booking.start,
    end: booking.end,
    name: booking.name,
    email: booking.email,
    phone: booking.phone,
    dentalOfficeName: booking.dentalOfficeName,
    notes: booking.notes || '',
    status: booking.status,
    timezone: booking.timezone || TIMEZONE,
    createdAt: booking.createdAt,
    canceledAt: booking.canceledAt ?? null,
    graphEventId: booking.graphEventId || null,
  };
}

/**
 * Payload for a newly confirmed booking. Includes guest, office, slot, and event type.
 *
 * @param {object} booking
 * @param {object} eventType
 * @returns {EventEnvelope & { booking: BookingSnapshot, eventType: EventTypeSnapshot }}
 */
export function bookingCreatedPayload(booking, eventType) {
  return {
    ...envelope('booking.created'),
    booking: snapshotBooking(booking),
    eventType: snapshotEventType(eventType),
  };
}

/**
 * Payload for a canceled booking.
 *
 * @param {object} booking
 * @param {object} eventType
 * @returns {EventEnvelope & { booking: BookingSnapshot, eventType: EventTypeSnapshot }}
 */
export function bookingCanceledPayload(booking, eventType) {
  return {
    ...envelope('booking.canceled'),
    booking: snapshotBooking(booking),
    eventType: snapshotEventType(eventType),
  };
}

/**
 * Payload after an event type is created or edited.
 *
 * @param {object} eventType
 * @param {'created'|'updated'} action
 * @returns {EventEnvelope & { action: 'created'|'updated', eventType: EventTypeSnapshot }}
 */
export function eventTypeSavedPayload(eventType, action) {
  return {
    ...envelope('eventType.saved'),
    action,
    eventType: snapshotEventType(eventType),
  };
}

/**
 * Payload after weekly hours are saved.
 *
 * @param {object} availability
 * @returns {EventEnvelope & { availability: AvailabilitySnapshot }}
 */
export function availabilitySavedPayload(availability) {
  const days = {};
  for (let i = 0; i <= 6; i += 1) {
    const day = availability.days[i] || availability.days[String(i)];
    days[String(i)] = {
      enabled: Boolean(day?.enabled),
      start: day?.start || '09:00',
      end: day?.end || '17:00',
    };
  }
  return {
    ...envelope('availability.saved'),
    availability: {
      timezone: availability.timezone || TIMEZONE,
      days,
    },
  };
}
