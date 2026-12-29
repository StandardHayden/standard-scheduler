import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bookingCanceledPayload,
  bookingCreatedPayload,
  eventTypeSavedPayload,
} from '../src/api/payloads.js';
import {
  bookingCalendarSubject,
  bookingMailSubject,
  buildCalendarEventBody,
  buildSendMailBody,
} from '../src/api/graph-payloads.js';

const booking = {
  id: 'bkg_test_1',
  eventTypeId: 'evt_install',
  eventTypeSlug: 'computer-installation',
  eventTypeName: 'Computer Installation',
  locationType: 'on-site',
  start: '2026-12-29T15:00:00.000Z',
  end: '2026-12-29T16:30:00.000Z',
  name: 'Alex Rivera',
  email: 'alex@exampledental.com',
  phone: '312-555-0100',
  dentalOfficeName: 'Rivera Family Dental',
  notes: 'Need two operator PCs',
  status: 'confirmed',
  timezone: 'America/Chicago',
  createdAt: '2026-12-28T22:00:00.000Z',
  canceledAt: null,
};

const eventType = {
  id: 'evt_install',
  slug: 'computer-installation',
  name: 'Computer Installation',
  durationMinutes: 90,
  bufferMinutes: 15,
  locationType: 'on-site',
  description: 'On-site at the dental office',
  locationNote: 'On-site at the dental office',
  techId: 'tech_standard',
};

test('booking.created payload keeps the shared envelope and guest fields', () => {
  const payload = bookingCreatedPayload(booking, eventType);
  assert.equal(payload.event, 'booking.created');
  assert.equal(payload.timezone, 'America/Chicago');
  assert.equal(payload.source, 'standard-scheduler');
  assert.equal(payload.booking.email, 'alex@exampledental.com');
  assert.equal(payload.booking.dentalOfficeName, 'Rivera Family Dental');
  assert.equal(payload.eventType.locationType, 'on-site');
  assert.equal(payload.eventType.techId, 'tech_standard');
});

test('booking.canceled and eventType.saved payloads stay typed', () => {
  const canceled = bookingCanceledPayload({ ...booking, status: 'canceled', canceledAt: '2026-12-28T23:00:00.000Z' }, eventType);
  assert.equal(canceled.event, 'booking.canceled');
  assert.equal(canceled.booking.status, 'canceled');
  const saved = eventTypeSavedPayload(eventType, 'updated');
  assert.equal(saved.event, 'eventType.saved');
  assert.equal(saved.action, 'updated');
});

test('Graph mail payload includes every booking field and customer replyTo', () => {
  const payload = { ...bookingCreatedPayload(booking, eventType), techName: 'Hayden' };
  const mail = buildSendMailBody(payload, 'support@standardcomputer.com');
  assert.match(bookingMailSubject(payload), /^New booking: Computer Installation - Alex Rivera -/);
  assert.equal(mail.message.toRecipients[0].emailAddress.address, 'support@standardcomputer.com');
  assert.equal(mail.message.replyTo[0].emailAddress.address, 'alex@exampledental.com');
  for (const value of [
    'Computer Installation',
    'Hayden',
    'America/Chicago',
    'on-site',
    'Alex Rivera',
    'alex@exampledental.com',
    '312-555-0100',
    'Rivera Family Dental',
    'Need two operator PCs',
    'bkg_test_1',
  ]) {
    assert.match(mail.message.body.content, new RegExp(value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  }
});

test('Graph calendar payload uses Chicago times and does not invite the customer', () => {
  const payload = { ...bookingCreatedPayload(booking, eventType), techName: 'Hayden' };
  const event = buildCalendarEventBody(payload);
  assert.equal(bookingCalendarSubject(payload), 'Computer Installation - Alex Rivera (Rivera Family Dental)');
  assert.equal(event.start.timeZone, 'America/Chicago');
  assert.equal(event.end.timeZone, 'America/Chicago');
  assert.equal(event.start.dateTime, '2026-12-29T09:00:00');
  assert.equal(event.end.dateTime, '2026-12-29T10:30:00');
  assert.equal(event.location.displayName, 'On-site at the dental office');
  assert.equal(event.attendees, undefined);
});
