/**
 * Webhook dispatch adapter for Standard Scheduler.
 *
 * Plug into dispatch() — keep the (eventName, payload) signature from src/api/dispatch.js:
 *
 *   import { webhookAdapter } from '../../examples/adapters/webhook.js';
 *
 *   export async function dispatch(eventName, payload) {
 *     await webhookAdapter(eventName, payload);
 *   }
 *
 * Env (no secrets in source):
 *   WEBHOOK_URL              required  Destination URL
 *   WEBHOOK_TIMEOUT_MS       optional  Abort after this many ms (default 10000)
 *   WEBHOOK_HMAC_SECRET      optional  If set, signs the raw JSON body with HMAC-SHA256
 *   WEBHOOK_HMAC_HEADER      optional  Signature header name (default X-Standard-Scheduler-Signature)
 *
 * The signature header value is `sha256=<hex digest>` of the exact POST body.
 */

import { createHmac, timingSafeEqual } from 'node:crypto';

const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_HMAC_HEADER = 'X-Standard-Scheduler-Signature';

/**
 * @param {string} eventName
 * @param {object} payload
 * @param {object} [options]
 * @param {string} [options.url]
 * @param {number} [options.timeoutMs]
 * @param {string} [options.hmacSecret]
 * @param {string} [options.hmacHeader]
 * @param {typeof fetch} [options.fetchImpl]
 * @returns {Promise<{ ok: true, status: number }>}
 */
export async function webhookAdapter(eventName, payload, options = {}) {
  const url = options.url ?? process.env.WEBHOOK_URL;
  if (!url) {
    throw new Error('webhookAdapter: set WEBHOOK_URL (or pass options.url)');
  }

  const timeoutMs = Number(options.timeoutMs ?? process.env.WEBHOOK_TIMEOUT_MS ?? DEFAULT_TIMEOUT_MS);
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new Error('webhookAdapter: timeoutMs must be a positive number');
  }

  const hmacSecret = options.hmacSecret ?? process.env.WEBHOOK_HMAC_SECRET ?? '';
  const hmacHeader = options.hmacHeader ?? process.env.WEBHOOK_HMAC_HEADER ?? DEFAULT_HMAC_HEADER;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchImpl !== 'function') {
    throw new Error('webhookAdapter: fetch is not available (Node 18+ required)');
  }

  const bodyObject = {
    event: eventName,
    dispatchedAt: new Date().toISOString(),
    payload,
  };
  const body = JSON.stringify(bodyObject);

  const headers = {
    'content-type': 'application/json',
    accept: 'application/json, text/plain, */*',
    'user-agent': 'standard-scheduler-webhook-adapter/1',
  };

  if (hmacSecret) {
    headers[hmacHeader] = signBody(body, hmacSecret);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchImpl(url, {
      method: 'POST',
      headers,
      body,
      signal: controller.signal,
    });

    if (!response.ok) {
      const text = await safeReadText(response);
      throw new Error(
        `webhookAdapter: POST ${url} failed with HTTP ${response.status}${text ? `: ${text.slice(0, 200)}` : ''}`,
      );
    }

    return { ok: true, status: response.status };
  } catch (err) {
    if (err && (err.name === 'AbortError' || err.code === 'ABORT_ERR')) {
      throw new Error(`webhookAdapter: timed out after ${timeoutMs}ms posting to ${url}`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * HMAC-SHA256 of `body` using `secret`. Returns `sha256=<hex>`.
 * @param {string} body
 * @param {string} secret
 */
export function signBody(body, secret) {
  const digest = createHmac('sha256', secret).update(body, 'utf8').digest('hex');
  return `sha256=${digest}`;
}

/**
 * Constant-time check of a received signature header against the raw body.
 * Useful on the receiving side; not required to send.
 * @param {string} body
 * @param {string} secret
 * @param {string} headerValue
 */
export function verifySignature(body, secret, headerValue) {
  const expected = signBody(body, secret);
  const a = Buffer.from(String(headerValue || ''), 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

async function safeReadText(response) {
  try {
    return await response.text();
  } catch {
    return '';
  }
}

export default webhookAdapter;
