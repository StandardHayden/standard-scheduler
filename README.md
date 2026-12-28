# Standard Scheduler

Calendly-style scheduling web app for Standard Computer, an MSP for dental offices.

## Run

```bash
npm install
npm start
```

The server listens on `PORT` (default `3000`). All calendar math uses `America/Chicago`.

Locally, data is stored in `.pglite/`. When published, the app uses Postgres via `DATABASE_URL`.

## Screens

1. `/` — event types
2. `/e/:slug` — month calendar and open time slots
3. `/e/:slug/book` — guest form (name, email, phone, dental office, notes)
4. `/confirmation/:id` — confirmation
5. `/admin` — add/edit event types, weekly hours, bookings

## JSON API

- `GET /api/event-types`
- `GET /api/bookings`
- `GET /api/slots?eventType=&date=` (`date` is `YYYY-MM-DD` in Chicago)

## Outbound events

This app does **not** send email or notifications. Every screen change that mutates data builds a typed payload and calls `dispatch(eventName, payload)` in `src/api/`. The current stub only logs to the console. See [docs/API.md](docs/API.md).

Events: `booking.created`, `booking.canceled`, `eventType.saved`, `availability.saved`.
