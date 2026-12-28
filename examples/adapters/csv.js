/**
 * CSV dispatch adapter for Standard Scheduler.
 *
 * Plug into dispatch() — keep the (eventName, payload) signature from src/api/dispatch.js:
 *
 *   import { csvAdapter } from '../../examples/adapters/csv.js';
 *
 *   export async function dispatch(eventName, payload) {
 *     await csvAdapter(eventName, payload);
 *   }
 *
 * Env:
 *   CSV_PATH    optional  File to append to (default ./dispatch-log.csv)
 *
 * Creates the file with a header row on first write. Later events append one
 * row. Fields are RFC 4180 quoted when they contain commas, quotes, or newlines.
 */

import { access, appendFile, mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { constants as fsConstants } from 'node:fs';

export const CSV_COLUMNS = [
  'dispatchedAt',
  'event',
  'occurredAt',
  'timezone',
  'source',
  'action',
  'bookingId',
  'bookingStatus',
  'guestName',
  'guestEmail',
  'guestPhone',
  'dentalOfficeName',
  'eventTypeId',
  'eventTypeName',
  'eventTypeSlug',
  'locationType',
  'start',
  'end',
  'notes',
  'payloadJson',
];

/**
 * @param {string} eventName
 * @param {object} payload
 * @param {object} [options]
 * @param {string} [options.path]
 * @returns {Promise<{ ok: true, path: string, created: boolean }>}
 */
export async function csvAdapter(eventName, payload, options = {}) {
  const filePath = resolve(options.path ?? process.env.CSV_PATH ?? 'dispatch-log.csv');
  await mkdir(dirname(filePath), { recursive: true });

  const created = !(await fileExists(filePath));
  const row = flattenRow(eventName, payload);
  const line = `${CSV_COLUMNS.map((col) => csvEscape(row[col])).join(',')}\n`;

  if (created) {
    const header = `${CSV_COLUMNS.map((col) => csvEscape(col)).join(',')}\n`;
    await writeFile(filePath, header + line, { encoding: 'utf8', flag: 'wx' }).catch(async (err) => {
      // Another writer created the file between exists-check and write.
      if (err && err.code === 'EEXIST') {
        await appendFile(filePath, line, 'utf8');
        return;
      }
      throw err;
    });
    return { ok: true, path: filePath, created: true };
  }

  await appendFile(filePath, line, 'utf8');
  return { ok: true, path: filePath, created: false };
}

/**
 * RFC 4180 field escaping. Exported for the self-check.
 * @param {unknown} value
 */
export function csvEscape(value) {
  const s = value == null ? '' : String(value);
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

/**
 * @param {string} eventName
 * @param {object} payload
 */
export function flattenRow(eventName, payload = {}) {
  const booking = payload.booking || {};
  const eventType = payload.eventType || {};
  return {
    dispatchedAt: new Date().toISOString(),
    event: eventName,
    occurredAt: payload.occurredAt || '',
    timezone: payload.timezone || '',
    source: payload.source || '',
    action: payload.action || '',
    bookingId: booking.id || '',
    bookingStatus: booking.status || '',
    guestName: booking.name || '',
    guestEmail: booking.email || '',
    guestPhone: booking.phone || '',
    dentalOfficeName: booking.dentalOfficeName || '',
    eventTypeId: eventType.id || booking.eventTypeId || '',
    eventTypeName: eventType.name || booking.eventTypeName || '',
    eventTypeSlug: eventType.slug || booking.eventTypeSlug || '',
    locationType: eventType.locationType || booking.locationType || '',
    start: booking.start || '',
    end: booking.end || '',
    notes: booking.notes || '',
    payloadJson: JSON.stringify(payload),
  };
}

async function fileExists(filePath) {
  try {
    await access(filePath, fsConstants.F_OK);
    return true;
  } catch {
    return false;
  }
}

export default csvAdapter;
