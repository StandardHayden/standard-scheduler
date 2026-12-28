import { TIMEZONE, formatChicago, formatChicagoDate, formatChicagoTime, zonedParts } from '../timezone.js';

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function chicagoGraphDateTime(iso) {
  const parts = zonedParts(new Date(iso));
  return `${parts.ymd}T${parts.hm}:00`;
}

export function bookingDetailRows(payload) {
  const booking = payload.booking || {};
  const eventType = payload.eventType || {};
  return [
    ['Meeting type', eventType.name || booking.eventTypeName || ''],
    ['Tech', payload.techName || ''],
    ['Date', formatChicagoDate(zonedParts(new Date(booking.start)).ymd)],
    ['Start', `${formatChicagoTime(booking.start)} ${TIMEZONE}`],
    ['End', `${formatChicagoTime(booking.end)} ${TIMEZONE}`],
    ['Time zone', TIMEZONE],
    ['Location type', eventType.locationType || booking.locationType || ''],
    ['Customer name', booking.name || ''],
    ['Email', booking.email || ''],
    ['Phone', booking.phone || ''],
    ['Office', booking.dentalOfficeName || ''],
    ['Notes', booking.notes || ''],
    ['Confirmation ID', booking.id || ''],
  ];
}

export function bookingDetailsHtml(payload) {
  const rows = bookingDetailRows(payload)
    .map(([label, value]) => `<tr><th align="left">${esc(label)}</th><td>${esc(value)}</td></tr>`)
    .join('');
  return `<table>${rows}</table>`;
}

export function bookingMailSubject(payload) {
  const booking = payload.booking || {};
  const eventName = payload.eventType?.name || booking.eventTypeName || 'Meeting';
  return `New booking: ${eventName} - ${booking.name || 'Customer'} - ${formatChicago(booking.start)} CT`;
}

export function bookingCalendarSubject(payload) {
  const booking = payload.booking || {};
  const eventName = payload.eventType?.name || booking.eventTypeName || 'Meeting';
  return `${eventName} - ${booking.name || 'Customer'} (${booking.dentalOfficeName || 'Office'})`;
}

/**
 * Graph sendMail body. replyTo is the customer so staff can answer the guest.
 * @param {object} payload booking.created payload
 * @param {string} notifyTo
 */
export function buildSendMailBody(payload, notifyTo) {
  const booking = payload.booking || {};
  return {
    message: {
      subject: bookingMailSubject(payload),
      body: {
        contentType: 'HTML',
        content: `<p>A new Standard Scheduler booking was created.</p>${bookingDetailsHtml(payload)}`,
      },
      toRecipients: [{ emailAddress: { address: notifyTo } }],
      replyTo: booking.email ? [{ emailAddress: { address: booking.email } }] : [],
    },
    saveToSentItems: true,
  };
}

/**
 * Graph calendar event. The customer is not added as an attendee.
 * @param {object} payload booking.created payload
 */
export function buildCalendarEventBody(payload) {
  const booking = payload.booking || {};
  const eventType = payload.eventType || {};
  const location = eventType.locationNote || eventType.description || booking.locationType || eventType.locationType || '';
  return {
    subject: bookingCalendarSubject(payload),
    body: {
      contentType: 'HTML',
      content: bookingDetailsHtml(payload),
    },
    start: {
      dateTime: chicagoGraphDateTime(booking.start),
      timeZone: TIMEZONE,
    },
    end: {
      dateTime: chicagoGraphDateTime(booking.end),
      timeZone: TIMEZONE,
    },
    location: {
      displayName: location,
    },
  };
}

export function testNotificationPayload() {
  const start = new Date(Date.now() + 24 * 60 * 60 * 1000);
  start.setUTCMinutes(0, 0, 0);
  const end = new Date(start.getTime() + 30 * 60 * 1000);
  return {
    event: 'booking.created',
    occurredAt: new Date().toISOString(),
    timezone: TIMEZONE,
    source: 'standard-scheduler',
    techName: 'Standard Computer',
    booking: {
      id: 'bkg_graph_test',
      eventTypeId: 'evt_graph_test',
      eventTypeSlug: 'graph-test',
      eventTypeName: 'Graph test',
      locationType: 'remote',
      start: start.toISOString(),
      end: end.toISOString(),
      name: 'Test Customer',
      email: 'test@exampledental.com',
      phone: '312-555-0100',
      dentalOfficeName: 'Test Dental Office',
      notes: 'Staff test notification. Safe to delete.',
      status: 'confirmed',
      timezone: TIMEZONE,
      createdAt: new Date().toISOString(),
      canceledAt: null,
    },
    eventType: {
      id: 'evt_graph_test',
      slug: 'graph-test',
      name: 'Graph test',
      durationMinutes: 30,
      bufferMinutes: 0,
      locationType: 'remote',
      description: 'Remote',
      locationNote: 'Remote',
    },
  };
}
