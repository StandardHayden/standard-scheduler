import { getTechById, saveBookingGraphEventId } from '../store.js';
import { deliverBookingCreated, deleteCalendarEvent, readGraphConfig } from './graph.js';

/**
 * Owner integration point.
 *
 * booking.created sends Outlook mail and creates a calendar event when
 * GRAPH_TENANT_ID, GRAPH_CLIENT_ID, and GRAPH_CLIENT_SECRET are set.
 * Other events stay local. Failures never undo a saved booking.
 *
 * @param {string} eventName One of booking.created, booking.canceled, eventType.saved, availability.saved
 * @param {object} payload Typed payload from src/api/payloads.js
 * @returns {Promise<void>}
 */
export async function dispatch(eventName, payload) {
  const bookingId = payload?.booking?.id;
  if (bookingId) {
    console.log('[standard-scheduler dispatch]', eventName, bookingId);
  } else {
    console.log('[standard-scheduler dispatch]', eventName);
  }

  const config = readGraphConfig();
  if (!config.enabled) return { skipped: true, mail: false, calendar: false, errors: ['Graph dispatch disabled'] };

  try {
    if (eventName === 'booking.created') {
      const enriched = await withTechName(payload);
      const result = await deliverBookingCreated(enriched);
      if (result.eventId && bookingId && bookingId !== 'bkg_graph_test') {
        await saveBookingGraphEventId(bookingId, result.eventId);
      }
      if (result.errors.length) {
        console.error('[graph dispatch failed]', eventName, bookingId || 'none', result.errors.join(','));
      }
      return result;
    }

    if (eventName === 'booking.canceled' && payload?.booking?.graphEventId) {
      const result = await deleteCalendarEvent(payload.booking.graphEventId);
      if (result.error) {
        console.error('[graph dispatch failed]', eventName, bookingId || 'none', result.error);
      }
    }
  } catch (error) {
    console.error('[graph dispatch failed]', eventName, bookingId || 'none', error?.message || 'failed');
  }
}

async function withTechName(payload) {
  if (payload.techName) return payload;
  const techId = payload.eventType?.techId;
  if (!techId) return payload;
  try {
    const tech = await getTechById(techId);
    return { ...payload, techName: tech?.name || '' };
  } catch {
    return payload;
  }
}
