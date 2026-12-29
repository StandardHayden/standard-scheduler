# Standard Scheduler API package

The owner integration surface lives in `src/api/`. Screens never send email. They persist data, build a payload, and call `dispatch`.

## `dispatch(eventName, payload)`

Defined in `src/api/dispatch.js`.

`dispatch` keeps this signature for other destinations. When Graph env vars are set, `booking.created` also sends Outlook mail and creates a calendar event. See [OUTLOOK-SETUP.md](OUTLOOK-SETUP.md).

```js
import { dispatch, bookingCreatedPayload } from './src/api/index.js';
```

## HTTP JSON

### `GET /api/event-types`

```json
{
  "timezone": "America/Chicago",
  "eventTypes": [
    {
      "id": "evt_intro",
      "slug": "intro-call",
      "name": "Intro call",
      "durationMinutes": 30,
      "bufferMinutes": 10,
      "locationType": "phone",
      "description": "…",
      "createdAt": "ISO-8601",
      "updatedAt": "ISO-8601"
    }
  ]
}
```

`locationType` is one of `phone`, `teams`, `on-site`, `remote`.

### `GET /api/bookings`

```json
{
  "timezone": "America/Chicago",
  "bookings": [
    {
      "id": "bkg_…",
      "eventTypeId": "evt_intro",
      "eventTypeSlug": "intro-call",
      "eventTypeName": "Intro call",
      "locationType": "phone",
      "start": "ISO-8601 UTC",
      "end": "ISO-8601 UTC",
      "name": "Alex Rivera",
      "email": "alex@exampledental.com",
      "phone": "312-555-0100",
      "dentalOfficeName": "Rivera Family Dental",
      "notes": "",
      "status": "confirmed",
      "timezone": "America/Chicago",
      "createdAt": "ISO-8601",
      "canceledAt": null
    }
  ]
}
```

`status` is `confirmed` or `canceled`.

### `GET /api/slots?eventType=&date=`

`eventType` is a slug or id. `date` is `YYYY-MM-DD` in America/Chicago.

```json
{
  "timezone": "America/Chicago",
  "eventType": "intro-call",
  "date": "2026-12-29",
  "slots": [
    {
      "start": "ISO-8601 UTC",
      "end": "ISO-8601 UTC",
      "startLocal": "09:00",
      "endLocal": "09:30",
      "label": "9:00 AM",
      "timezone": "America/Chicago"
    }
  ]
}
```

Slots are generated from weekly hours, duration, and buffer, minus confirmed bookings and times already in the past.

## Payload envelope

Every dispatch payload includes:

| Field | Type | Notes |
| --- | --- | --- |
| `event` | string | Event name |
| `occurredAt` | string | ISO-8601 when the payload was built |
| `timezone` | string | Always `America/Chicago` |
| `source` | string | Always `standard-scheduler` |

### `booking.created`

Built by `bookingCreatedPayload(booking, eventType)`.

```json
{
  "event": "booking.created",
  "occurredAt": "ISO-8601",
  "timezone": "America/Chicago",
  "source": "standard-scheduler",
  "booking": { "...BookingSnapshot" },
  "eventType": { "...EventTypeSnapshot" }
}
```

Fired after the guest submits the booking form.

### `booking.canceled`

Built by `bookingCanceledPayload(booking, eventType)`. Same shape as `booking.created`, with `booking.status` = `canceled` and `booking.canceledAt` set. Fired from Admin → Cancel.

### `eventType.saved`

Built by `eventTypeSavedPayload(eventType, action)` where `action` is `created` or `updated`.

```json
{
  "event": "eventType.saved",
  "occurredAt": "ISO-8601",
  "timezone": "America/Chicago",
  "source": "standard-scheduler",
  "action": "created",
  "eventType": {
    "id": "evt_…",
    "slug": "intro-call",
    "name": "Intro call",
    "durationMinutes": 30,
    "bufferMinutes": 10,
    "locationType": "phone",
    "description": ""
  }
}
```

### `availability.saved`

Built by `availabilitySavedPayload(availability)`.

```json
{
  "event": "availability.saved",
  "occurredAt": "ISO-8601",
  "timezone": "America/Chicago",
  "source": "standard-scheduler",
  "availability": {
    "timezone": "America/Chicago",
    "days": {
      "0": { "enabled": false, "start": "09:00", "end": "17:00" },
      "1": { "enabled": true, "start": "09:00", "end": "17:00" }
    }
  }
}
```

Day keys are `"0"` (Sunday) through `"6"` (Saturday). Times are local Chicago `HH:MM`.

## JSDoc types

Payload builders in `src/api/payloads.js` are annotated with JSDoc (`BookingSnapshot`, `EventTypeSnapshot`, `AvailabilitySnapshot`, `EventEnvelope`).
