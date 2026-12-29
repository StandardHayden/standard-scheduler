# Standard Scheduler

Calendly-style scheduling web app for Standard Computer, an MSP for dental offices.

## Run

```bash
npm install
npm start
```

The server listens on `PORT` (default `8080`) and binds `0.0.0.0`. All calendar math uses `America/Chicago`.

Local development without `DATABASE_URL` stores data in `.pglite/`. Production requires Postgres via `DATABASE_URL` and runs migrations on startup.

Recommended host: one DigitalOcean Basic droplet at $6/month with 1 GiB RAM. See [docs/DEPLOY-DIGITALOCEAN-DROPLET.md](docs/DEPLOY-DIGITALOCEAN-DROPLET.md). The $4/month 512 MiB droplet is not recommended. App Platform is the pricier alternative, about $12/month with a $5 container and a $7 dev database: [docs/DEPLOY-DIGITALOCEAN.md](docs/DEPLOY-DIGITALOCEAN.md).

`GET /healthz` is the health check. Customer booking pages are public. `/admin`, `/tech`, and `GET /api/bookings` require `STAFF_PASSWORD`.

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

Every screen change that mutates data builds a typed payload and calls `dispatch(eventName, payload)` in `src/api/`. See [docs/API.md](docs/API.md).

When `GRAPH_TENANT_ID`, `GRAPH_CLIENT_ID`, and `GRAPH_CLIENT_SECRET` are set, `booking.created` emails support and creates an Outlook calendar event. Setup steps are in [docs/OUTLOOK-SETUP.md](docs/OUTLOOK-SETUP.md). If those vars are missing, the app logs `Graph dispatch disabled` and bookings still succeed.

Events: `booking.created`, `booking.canceled`, `eventType.saved`, `availability.saved`.
