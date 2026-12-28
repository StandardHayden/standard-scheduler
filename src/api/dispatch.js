/**
 * Owner integration point.
 *
 * Every booking, event-type, and availability change flows through this
 * function. Standard Scheduler v1 does not send email or notifications.
 *
 * TODO: Replace the console stub with real delivery (email, SMS, webhook,
 * CRM, ticket system, etc.). Keep the (eventName, payload) signature so
 * callers in src/server.js do not need to change.
 *
 * @param {string} eventName One of booking.created, booking.canceled, eventType.saved, availability.saved
 * @param {object} payload Typed payload from src/api/payloads.js
 * @returns {void}
 */
export function dispatch(eventName, payload) {
  // TODO: owner delivery hook — currently logs only; do not send email from this app.
  const bookingId = payload?.booking?.id;
  if (bookingId) {
    console.log('[standard-scheduler dispatch TODO]', eventName, bookingId);
    return;
  }
  console.log('[standard-scheduler dispatch TODO]', eventName);
}
