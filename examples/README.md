# Dispatch adapter examples

These files show how to deliver Standard Scheduler events from `dispatch()`. They are examples only: nothing under `src/` is changed, and they add no npm dependencies (Node built-ins: `fetch`, `fs`, `crypto`, `http`).

## Interface

`src/api` is **not on `main` yet**. These adapters are written against the signature already used on the in-progress v1 branch (`src/api/dispatch.js`):

```js
/**
 * @param {string} eventName  booking.created | booking.canceled | eventType.saved | availability.saved
 * @param {object} payload    envelope from src/api/payloads.js (event, occurredAt, timezone, source, …)
 * @returns {void}
 */
export function dispatch(eventName, payload) { /* owner hook */ }
```

There is no separate adapter registry in v1. Plug an example in by calling it from `dispatch()` and keeping that `(eventName, payload)` signature so `src/server.js` does not need to change.

If `main` later ships a different adapter interface, treat the snippet above as the assumed contract these examples target.

Each adapter is an ES module (v1 `package.json` has `"type": "module"`). Copy the function into `dispatch()`, or import it:

```js
import { webhookAdapter } from '../../examples/adapters/webhook.js';
import { teamsAdapter } from '../../examples/adapters/teams.js';
import { csvAdapter } from '../../examples/adapters/csv.js';

export async function dispatch(eventName, payload) {
  await Promise.allSettled([
    webhookAdapter(eventName, payload),
    teamsAdapter(eventName, payload),
    csvAdapter(eventName, payload),
  ]);
}
```

Use only the adapters you configure. A missing required env var throws, so do not call an adapter whose URL/path is unset.

Payload fields the adapters read (when present): `event`, `occurredAt`, `timezone`, `source`, `action`, `booking` (guest, office, slot, status), `eventType`, `availability`.

---

## `examples/adapters/webhook.js`

POSTs the dispatched event as JSON to a configurable URL, with a timeout and an optional HMAC signature.

**Env**

| Variable | Required | Purpose |
| --- | --- | --- |
| `WEBHOOK_URL` | yes | Destination URL |
| `WEBHOOK_TIMEOUT_MS` | no | Abort after this many ms (default `10000`) |
| `WEBHOOK_HMAC_SECRET` | no | If set, HMAC-SHA256 of the raw body |
| `WEBHOOK_HMAC_HEADER` | no | Header name (default `X-Standard-Scheduler-Signature`) |

The signature header value is `sha256=<hex>`. Secrets come from the environment only.

**POST body**

```json
{
  "event": "booking.created",
  "dispatchedAt": "ISO-8601",
  "payload": { "event": "booking.created", "booking": {}, "eventType": {} }
}
```

**Usage**

```js
import { webhookAdapter } from '../../examples/adapters/webhook.js';

export async function dispatch(eventName, payload) {
  await webhookAdapter(eventName, payload);
}
```

```bash
export WEBHOOK_URL="https://example.com/hooks/scheduler"
export WEBHOOK_HMAC_SECRET="replace-with-a-long-random-secret"
export WEBHOOK_TIMEOUT_MS=5000
```

---

## `examples/adapters/teams.js`

Posts a simple MessageCard to a Microsoft Teams incoming webhook.

**Env**

| Variable | Required | Purpose |
| --- | --- | --- |
| `TEAMS_WEBHOOK_URL` | yes | Channel incoming webhook URL |
| `TEAMS_TIMEOUT_MS` | no | Abort after this many ms (default `10000`) |

The webhook URL is a secret. Store it in the environment, not in git.

**Usage**

```js
import { teamsAdapter } from '../../examples/adapters/teams.js';

export async function dispatch(eventName, payload) {
  await teamsAdapter(eventName, payload);
}
```

```bash
export TEAMS_WEBHOOK_URL="https://outlook.office.com/webhook/…"
```

The card title and facts are filled from the event name and payload (guest, office, slot, event type, or weekly hours).

---

## `examples/adapters/csv.js`

Appends each dispatched item to a CSV file. Creates the file with a header row on first write. Quotes fields that contain commas, quotes, or newlines (RFC 4180).

**Env**

| Variable | Required | Purpose |
| --- | --- | --- |
| `CSV_PATH` | no | Output file (default `./dispatch-log.csv`) |

**Usage**

```js
import { csvAdapter } from '../../examples/adapters/csv.js';

export async function dispatch(eventName, payload) {
  await csvAdapter(eventName, payload);
}
```

```bash
export CSV_PATH="/var/log/standard-scheduler/dispatch.csv"
```

Columns: `dispatchedAt`, `event`, `occurredAt`, `timezone`, `source`, `action`, booking guest/office/slot fields, event type fields, `notes`, and `payloadJson` (the full payload).

---

## Self-check

No test-runner or `package.json` changes. From the repo root:

```bash
node examples/adapters/self-check.mjs
```

The script starts a local HTTP server, checks webhook POST + HMAC + timeout, Teams card shape, and CSV header/quoting/append. It does not call real webhook URLs.
