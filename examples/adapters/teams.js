/**
 * Microsoft Teams incoming-webhook adapter for Standard Scheduler.
 *
 * Plug into dispatch() — keep the (eventName, payload) signature from src/api/dispatch.js:
 *
 *   import { teamsAdapter } from '../../examples/adapters/teams.js';
 *
 *   export async function dispatch(eventName, payload) {
 *     await teamsAdapter(eventName, payload);
 *   }
 *
 * Env (no secrets in source):
 *   TEAMS_WEBHOOK_URL     required  Incoming webhook URL from the Teams channel connector
 *   TEAMS_TIMEOUT_MS      optional  Abort after this many ms (default 10000)
 *
 * Posts a simple MessageCard (title + facts + text). Works with classic
 * Office 365 Connector incoming webhooks. The webhook URL is a secret: keep
 * it in the environment, never in git.
 */

const DEFAULT_TIMEOUT_MS = 10_000;

/**
 * @param {string} eventName
 * @param {object} payload
 * @param {object} [options]
 * @param {string} [options.url]
 * @param {number} [options.timeoutMs]
 * @param {typeof fetch} [options.fetchImpl]
 * @returns {Promise<{ ok: true, status: number }>}
 */
export async function teamsAdapter(eventName, payload, options = {}) {
  const url = options.url ?? process.env.TEAMS_WEBHOOK_URL;
  if (!url) {
    throw new Error('teamsAdapter: set TEAMS_WEBHOOK_URL (or pass options.url)');
  }

  const timeoutMs = Number(options.timeoutMs ?? process.env.TEAMS_TIMEOUT_MS ?? DEFAULT_TIMEOUT_MS);
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new Error('teamsAdapter: timeoutMs must be a positive number');
  }

  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchImpl !== 'function') {
    throw new Error('teamsAdapter: fetch is not available (Node 18+ required)');
  }

  const card = buildTeamsCard(eventName, payload);
  const body = JSON.stringify(card);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchImpl(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'user-agent': 'standard-scheduler-teams-adapter/1',
      },
      body,
      signal: controller.signal,
    });

    // Incoming webhooks typically return 200 with body "1".
    if (!response.ok) {
      const text = await safeReadText(response);
      throw new Error(
        `teamsAdapter: POST failed with HTTP ${response.status}${text ? `: ${text.slice(0, 200)}` : ''}`,
      );
    }

    return { ok: true, status: response.status };
  } catch (err) {
    if (err && (err.name === 'AbortError' || err.code === 'ABORT_ERR')) {
      throw new Error(`teamsAdapter: timed out after ${timeoutMs}ms posting to Teams`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Build a MessageCard from a scheduler event. Exported for the self-check.
 * @param {string} eventName
 * @param {object} payload
 */
export function buildTeamsCard(eventName, payload = {}) {
  const title = titleFor(eventName, payload);
  const facts = factsFor(eventName, payload);
  const text = summaryText(eventName, payload);

  return {
    '@type': 'MessageCard',
    '@context': 'https://schema.org/extensions',
    summary: title,
    themeColor: themeFor(eventName),
    title,
    text,
    sections: [
      {
        facts,
        markdown: true,
      },
    ],
  };
}

function titleFor(eventName, payload) {
  switch (eventName) {
    case 'booking.created':
      return `New booking: ${payload.booking?.name || 'guest'} — ${payload.booking?.eventTypeName || payload.eventType?.name || 'appointment'}`;
    case 'booking.canceled':
      return `Booking canceled: ${payload.booking?.name || 'guest'} — ${payload.booking?.eventTypeName || payload.eventType?.name || 'appointment'}`;
    case 'eventType.saved':
      return `Event type ${payload.action || 'saved'}: ${payload.eventType?.name || 'event type'}`;
    case 'availability.saved':
      return 'Availability updated';
    default:
      return `Scheduler event: ${eventName}`;
  }
}

function themeFor(eventName) {
  if (eventName === 'booking.canceled') return 'C4314B';
  if (eventName === 'booking.created') return '107C10';
  return '0078D4';
}

function factsFor(eventName, payload) {
  const facts = [
    { name: 'Event', value: String(eventName) },
    { name: 'When', value: String(payload.occurredAt || '') },
    { name: 'Timezone', value: String(payload.timezone || 'America/Chicago') },
  ];

  const booking = payload.booking;
  if (booking) {
    facts.push(
      { name: 'Guest', value: String(booking.name || '') },
      { name: 'Email', value: String(booking.email || '') },
      { name: 'Phone', value: String(booking.phone || '') },
      { name: 'Office', value: String(booking.dentalOfficeName || '') },
      { name: 'Type', value: String(booking.eventTypeName || payload.eventType?.name || '') },
      { name: 'Start', value: String(booking.start || '') },
      { name: 'End', value: String(booking.end || '') },
      { name: 'Status', value: String(booking.status || '') },
    );
    if (booking.notes) facts.push({ name: 'Notes', value: String(booking.notes) });
  }

  if (payload.eventType && !booking) {
    facts.push(
      { name: 'Event type', value: String(payload.eventType.name || '') },
      { name: 'Duration', value: `${payload.eventType.durationMinutes ?? ''} min` },
      { name: 'Location', value: String(payload.eventType.locationType || '') },
    );
  }

  if (eventName === 'availability.saved' && payload.availability?.days) {
    facts.push({ name: 'Hours', value: formatHours(payload.availability.days) });
  }

  return facts.filter((f) => f.value);
}

function summaryText(eventName, payload) {
  if (payload.booking) {
    const b = payload.booking;
    return `${b.name || 'Guest'} · ${b.eventTypeName || ''} · ${b.start || ''} (${b.status || eventName})`;
  }
  if (payload.eventType) {
    return `${payload.action || 'saved'}: ${payload.eventType.name || payload.eventType.slug || ''}`;
  }
  return `Standard Scheduler dispatched \`${eventName}\`.`;
}

function formatHours(days) {
  const labels = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  return labels
    .map((label, i) => {
      const day = days[String(i)] || days[i];
      if (!day || !day.enabled) return `${label} off`;
      return `${label} ${day.start}–${day.end}`;
    })
    .join(', ');
}

async function safeReadText(response) {
  try {
    return await response.text();
  } catch {
    return '';
  }
}

export default teamsAdapter;
