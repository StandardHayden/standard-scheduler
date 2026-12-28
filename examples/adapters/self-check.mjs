#!/usr/bin/env node
/**
 * Tiny self-check for the example adapters. No test runner, no extra deps.
 *
 *   node examples/adapters/self-check.mjs
 *
 * Uses a local HTTP server and a temp CSV file. Does not call real webhooks.
 */

import { createServer } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { webhookAdapter, signBody, verifySignature } from './webhook.js';
import { teamsAdapter, buildTeamsCard } from './teams.js';
import { csvAdapter, csvEscape } from './csv.js';

const samplePayload = {
  event: 'booking.created',
  occurredAt: '2026-12-28T22:00:00.000Z',
  timezone: 'America/Chicago',
  source: 'standard-scheduler',
  booking: {
    id: 'bkg_demo',
    eventTypeId: 'evt_intro',
    eventTypeSlug: 'intro-call',
    eventTypeName: 'Intro call',
    locationType: 'phone',
    start: '2026-12-29T15:00:00.000Z',
    end: '2026-12-29T15:30:00.000Z',
    name: 'Alex "Ace" Rivera, DDS',
    email: 'alex@exampledental.com',
    phone: '312-555-0100',
    dentalOfficeName: 'Rivera Family Dental',
    notes: 'Needs parking, gate code 12',
    status: 'confirmed',
    timezone: 'America/Chicago',
    createdAt: '2026-12-28T22:00:00.000Z',
    canceledAt: null,
  },
  eventType: {
    id: 'evt_intro',
    slug: 'intro-call',
    name: 'Intro call',
    durationMinutes: 30,
    bufferMinutes: 10,
    locationType: 'phone',
    description: 'Intro',
  },
};

let failed = 0;

function assert(cond, message) {
  if (!cond) {
    failed += 1;
    console.error(`FAIL  ${message}`);
  } else {
    console.log(`ok    ${message}`);
  }
}

function listen(server) {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve(`http://127.0.0.1:${port}`);
    });
  });
}

function close(server) {
  return new Promise((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}

async function main() {
  // --- csvEscape ---
  assert(csvEscape('plain') === 'plain', 'csvEscape leaves plain text');
  assert(csvEscape('a,b') === '"a,b"', 'csvEscape quotes commas');
  assert(csvEscape('say "hi"') === '"say ""hi"""', 'csvEscape doubles quotes');
  assert(csvEscape('line1\nline2') === '"line1\nline2"', 'csvEscape quotes newlines');

  // --- HMAC helpers ---
  const secret = 'test-secret-from-env-not-source';
  const body = '{"hello":"world"}';
  const sig = signBody(body, secret);
  assert(sig.startsWith('sha256='), 'signBody prefixes sha256=');
  assert(verifySignature(body, secret, sig) === true, 'verifySignature accepts matching header');
  assert(verifySignature(body, secret, 'sha256=deadbeef') === false, 'verifySignature rejects mismatch');

  // --- Teams card shape ---
  const card = buildTeamsCard('booking.created', samplePayload);
  assert(card['@type'] === 'MessageCard', 'Teams card is a MessageCard');
  assert(card.title.includes('Alex'), 'Teams card title includes guest name');
  assert(Array.isArray(card.sections?.[0]?.facts), 'Teams card has facts');

  const received = [];
  const server = createServer(async (req, res) => {
    const raw = await readBody(req);
    received.push({
      method: req.method,
      url: req.url,
      headers: req.headers,
      raw,
    });
    res.writeHead(200, { 'content-type': 'text/plain' });
    res.end('1');
  });
  const base = await listen(server);

  try {
    const webhookResult = await webhookAdapter('booking.created', samplePayload, {
      url: `${base}/hook`,
      timeoutMs: 2000,
      hmacSecret: secret,
    });
    assert(webhookResult.ok === true, 'webhookAdapter POST succeeds');
    const hook = received.find((r) => r.url === '/hook');
    assert(hook?.method === 'POST', 'webhook used POST');
    const parsed = JSON.parse(hook.raw);
    assert(parsed.event === 'booking.created', 'webhook body includes event name');
    assert(parsed.payload?.booking?.id === 'bkg_demo', 'webhook body includes payload');
    const headerSig = hook.headers['x-standard-scheduler-signature'];
    assert(verifySignature(hook.raw, secret, headerSig) === true, 'webhook HMAC header matches body');

    const teamsResult = await teamsAdapter('booking.created', samplePayload, {
      url: `${base}/teams`,
      timeoutMs: 2000,
    });
    assert(teamsResult.ok === true, 'teamsAdapter POST succeeds');
    const teamsReq = received.find((r) => r.url === '/teams');
    const teamsBody = JSON.parse(teamsReq.raw);
    assert(teamsBody['@type'] === 'MessageCard', 'teamsAdapter posted a MessageCard');
  } finally {
    await close(server);
  }

  // timeout
  const slow = createServer((_req, res) => {
    setTimeout(() => {
      res.writeHead(200);
      res.end('late');
    }, 500);
  });
  const slowBase = await listen(slow);
  try {
    let timedOut = false;
    try {
      await webhookAdapter('booking.created', samplePayload, {
        url: `${slowBase}/slow`,
        timeoutMs: 50,
      });
    } catch (err) {
      timedOut = /timed out/i.test(String(err.message));
    }
    assert(timedOut, 'webhookAdapter times out');
  } finally {
    await close(slow);
  }

  // CSV create + append + quoting
  const dir = await mkdtemp(join(tmpdir(), 'ss-csv-'));
  const csvPath = join(dir, 'out.csv');
  try {
    const first = await csvAdapter('booking.created', samplePayload, { path: csvPath });
    assert(first.created === true, 'csvAdapter writes header on create');
    const second = await csvAdapter('booking.canceled', { ...samplePayload, event: 'booking.canceled' }, { path: csvPath });
    assert(second.created === false, 'csvAdapter appends without rewriting header');
    const text = await readFile(csvPath, 'utf8');
    const lines = text.trimEnd().split('\n');
    assert(lines.length === 3, 'csv has header + 2 rows');
    assert(lines[0].startsWith('dispatchedAt,event,'), 'csv header row present');
    assert(lines[1].includes('"Alex ""Ace"" Rivera, DDS"'), 'csv quotes guest name with comma and quotes');
    assert(lines[1].includes('booking.created'), 'first data row is booking.created');
    assert(lines[2].includes('booking.canceled'), 'second data row is booking.canceled');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }

  if (failed) {
    console.error(`\n${failed} check(s) failed`);
    process.exit(1);
  }
  console.log('\nall checks passed');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
