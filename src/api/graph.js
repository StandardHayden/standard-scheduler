import { buildCalendarEventBody, buildSendMailBody } from './graph-payloads.js';

const TOKEN_SKEW_MS = 60_000;
const REQUEST_TIMEOUT_MS = 8_000;

const cache = globalThis;

// Public Entra identifiers for the Standard Computer scheduler app.
// GRAPH_CLIENT_SECRET stays in the environment and is never stored here.
export const GRAPH_PUBLIC_CONFIG = {
  tenantId: 'b2050f50-12ec-4411-9c63-7531d5de553f',
  clientId: 'a9506a9b-3672-4f0e-bd1f-9af7109adbeb',
  mailbox: 'support@standardcomputer.com',
  notifyTo: 'support@standardcomputer.com',
  calendarId: '',
};

export function readGraphConfig(env = process.env) {
  const tenantId = env.GRAPH_TENANT_ID?.trim() || GRAPH_PUBLIC_CONFIG.tenantId;
  const clientId = env.GRAPH_CLIENT_ID?.trim() || GRAPH_PUBLIC_CONFIG.clientId;
  const clientSecret = env.GRAPH_CLIENT_SECRET?.trim() || '';
  return {
    tenantId,
    clientId,
    clientSecret,
    mailbox: env.GRAPH_MAILBOX?.trim() || GRAPH_PUBLIC_CONFIG.mailbox,
    notifyTo: env.GRAPH_NOTIFY_TO?.trim() || GRAPH_PUBLIC_CONFIG.notifyTo,
    calendarId: env.GRAPH_CALENDAR_ID?.trim() || GRAPH_PUBLIC_CONFIG.calendarId,
    enabled: Boolean(tenantId && clientId && clientSecret),
  };
}

export function logGraphStartup(env = process.env) {
  if (!readGraphConfig(env).enabled) {
    console.log('Graph dispatch disabled');
  }
}

function graphState() {
  cache.graphToken ??= { accessToken: '', expiresAt: 0 };
  return cache.graphToken;
}

export function resetGraphTokenCache() {
  cache.graphToken = { accessToken: '', expiresAt: 0 };
}

async function fetchWithTimeout(fetchImpl, url, options, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function withRetry(fn) {
  try {
    return await fn();
  } catch (firstError) {
    return fn();
  }
}

function redactSecrets(text) {
  return String(text || '')
    .replace(/client_secret=[^&\s]+/gi, 'client_secret=redacted')
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer redacted');
}

async function readSafeError(response, step) {
  let detail = '';
  try {
    const text = await response.text();
    const json = text ? JSON.parse(text) : null;
    if (json?.error && typeof json.error === 'object') {
      detail = [json.error.code, json.error.message].filter(Boolean).join(' ');
    } else if (json?.error || json?.error_description) {
      detail = [json.error, json.error_description].filter(Boolean).join(' ');
    } else {
      detail = text;
    }
  } catch {
    detail = '';
  }
  const aadsts = detail.match(/AADSTS\d+/)?.[0];
  const safe = redactSecrets(detail).replace(/\s+/g, ' ').trim().slice(0, 240);
  return [step, String(response.status), aadsts, safe].filter(Boolean).join(' ');
}

async function getAccessToken({ config, fetchImpl, timeoutMs }) {
  const state = graphState();
  if (state.accessToken && Date.now() < state.expiresAt) return state.accessToken;

  const body = new URLSearchParams({
    client_id: config.clientId,
    client_secret: config.clientSecret,
    grant_type: 'client_credentials',
    scope: 'https://graph.microsoft.com/.default',
  });
  const url = `https://login.microsoftonline.com/${encodeURIComponent(config.tenantId)}/oauth2/v2.0/token`;
  const response = await fetchWithTimeout(
    fetchImpl,
    url,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    },
    timeoutMs,
  );
  if (!response.ok) {
    throw new Error(await readSafeError(response, 'token'));
  }
  const json = await response.json();
  if (!json.access_token) throw new Error('token missing');
  const expiresIn = Number(json.expires_in) || 3600;
  state.accessToken = json.access_token;
  state.expiresAt = Date.now() + expiresIn * 1000 - TOKEN_SKEW_MS;
  return state.accessToken;
}

async function graphRequest({ config, fetchImpl, timeoutMs, path, method = 'GET', body }) {
  const token = await getAccessToken({ config, fetchImpl, timeoutMs });
  const response = await fetchWithTimeout(
    fetchImpl,
    `https://graph.microsoft.com/v1.0${path}`,
    {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: body ? JSON.stringify(body) : undefined,
    },
    timeoutMs,
  );
  if (!response.ok) {
    throw new Error(await readSafeError(response, 'graph'));
  }
  if (response.status === 202 || response.status === 204) return null;
  const text = await response.text();
  return text ? JSON.parse(text) : null;
}

function calendarPath(config) {
  const mailbox = encodeURIComponent(config.mailbox);
  if (config.calendarId) {
    return `/users/${mailbox}/calendars/${encodeURIComponent(config.calendarId)}/events`;
  }
  return `/users/${mailbox}/events`;
}

/**
 * Send the support email and create the Outlook event.
 * Failures are returned, not thrown, so a booking can still succeed.
 */
export async function deliverBookingCreated(payload, options = {}) {
  const config = options.config || readGraphConfig();
  const fetchImpl = options.fetchImpl || fetch;
  const timeoutMs = options.timeoutMs || REQUEST_TIMEOUT_MS;
  const result = { skipped: false, mail: false, calendar: false, eventId: null, errors: [] };

  if (!config.enabled) {
    result.skipped = true;
    return result;
  }

  try {
    await withRetry(() =>
      graphRequest({
        config,
        fetchImpl,
        timeoutMs,
        path: `/users/${encodeURIComponent(config.mailbox)}/sendMail`,
        method: 'POST',
        body: buildSendMailBody(payload, config.notifyTo),
      }),
    );
    result.mail = true;
  } catch (error) {
    result.errors.push(`mail ${error.message || 'failed'}`);
  }

  try {
    const created = await withRetry(() =>
      graphRequest({
        config,
        fetchImpl,
        timeoutMs,
        path: calendarPath(config),
        method: 'POST',
        body: buildCalendarEventBody(payload),
      }),
    );
    result.calendar = true;
    result.eventId = created?.id || null;
  } catch (error) {
    result.errors.push(`calendar ${error.message || 'failed'}`);
  }

  return result;
}

export async function deleteCalendarEvent(eventId, options = {}) {
  const config = options.config || readGraphConfig();
  const fetchImpl = options.fetchImpl || fetch;
  const timeoutMs = options.timeoutMs || REQUEST_TIMEOUT_MS;
  if (!config.enabled || !eventId) return { skipped: !config.enabled, deleted: false };
  const mailbox = encodeURIComponent(config.mailbox);
  const path = config.calendarId
    ? `/users/${mailbox}/calendars/${encodeURIComponent(config.calendarId)}/events/${encodeURIComponent(eventId)}`
    : `/users/${mailbox}/events/${encodeURIComponent(eventId)}`;
  try {
    await withRetry(() => graphRequest({ config, fetchImpl, timeoutMs, path, method: 'DELETE' }));
    return { skipped: false, deleted: true };
  } catch (error) {
    return { skipped: false, deleted: false, error: error.message || 'failed' };
  }
}
