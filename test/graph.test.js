import test from 'node:test';
import assert from 'node:assert/strict';
import { bookingCreatedPayload } from '../src/api/payloads.js';
import { deliverBookingCreated, readGraphConfig, resetGraphTokenCache } from '../src/api/graph.js';

const payload = bookingCreatedPayload(
  {
    id: 'bkg_failsafe',
    eventTypeId: 'evt_install',
    eventTypeSlug: 'computer-installation',
    eventTypeName: 'Computer Installation',
    locationType: 'remote',
    start: '2026-12-29T15:00:00.000Z',
    end: '2026-12-29T16:30:00.000Z',
    name: 'Alex Rivera',
    email: 'alex@exampledental.com',
    phone: '312-555-0100',
    dentalOfficeName: 'Rivera Family Dental',
    notes: '',
    status: 'confirmed',
    timezone: 'America/Chicago',
    createdAt: '2026-12-28T22:00:00.000Z',
    canceledAt: null,
  },
  {
    id: 'evt_install',
    slug: 'computer-installation',
    name: 'Computer Installation',
    durationMinutes: 90,
    bufferMinutes: 0,
    locationType: 'remote',
    description: 'Remote',
  },
);

const config = {
  tenantId: 'tenant',
  clientId: 'client',
  clientSecret: 'secret',
  mailbox: 'support@standardcomputer.com',
  notifyTo: 'support@standardcomputer.com',
  calendarId: '',
  enabled: true,
};

function jsonResponse(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() {
      return body;
    },
    async text() {
      return JSON.stringify(body);
    },
  };
}

test('missing Graph credentials skip delivery', async () => {
  resetGraphTokenCache();
  const result = await deliverBookingCreated(payload, {
    config: readGraphConfig({}),
    fetchImpl: async () => {
      throw new Error('fetch should not run');
    },
  });
  assert.equal(result.skipped, true);
  assert.equal(result.mail, false);
  assert.equal(result.calendar, false);
});

test('Graph failures stay fail-safe and do not throw', async () => {
  resetGraphTokenCache();
  let calls = 0;
  const result = await deliverBookingCreated(payload, {
    config,
    timeoutMs: 50,
    fetchImpl: async () => {
      calls += 1;
      throw new Error('network down');
    },
  });
  assert.equal(result.skipped, false);
  assert.equal(result.mail, false);
  assert.equal(result.calendar, false);
  assert.ok(result.errors.length >= 1);
  assert.ok(calls >= 2);
});

test('Graph token errors keep the AADSTS code and omit secrets', async () => {
  resetGraphTokenCache();
  const result = await deliverBookingCreated(payload, {
    config,
    fetchImpl: async () => ({
      ok: false,
      status: 401,
      async text() {
        return JSON.stringify({
          error: 'invalid_client',
          error_description: 'AADSTS7000215: Invalid client secret provided. client_secret=should-not-leak',
        });
      },
      async json() {
        return {};
      },
    }),
  });
  assert.equal(result.mail, false);
  assert.match(result.errors.join(' '), /AADSTS7000215/);
  assert.doesNotMatch(result.errors.join(' '), /should-not-leak/);
});

test('successful Graph delivery returns the calendar event id', async () => {
  resetGraphTokenCache();
  const calls = [];
  const result = await deliverBookingCreated(payload, {
    config,
    fetchImpl: async (url, options) => {
      calls.push({ url, method: options.method });
      if (String(url).includes('/oauth2/v2.0/token')) {
        return jsonResponse(200, { access_token: 'token', expires_in: 3600 });
      }
      if (String(url).includes('/sendMail')) {
        return jsonResponse(202, {});
      }
      if (String(url).includes('/events')) {
        return jsonResponse(201, { id: 'evt_graph_123' });
      }
      return jsonResponse(404, {});
    },
  });
  assert.equal(result.mail, true);
  assert.equal(result.calendar, true);
  assert.equal(result.eventId, 'evt_graph_123');
  assert.equal(calls.filter((call) => String(call.url).includes('/oauth2/v2.0/token')).length, 1);
});
