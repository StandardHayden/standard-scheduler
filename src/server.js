import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  cancelBooking,
  createBooking,
  getAvailability,
  getBooking,
  getEventTypeById,
  getEventTypeBySlug,
  listBookings,
  listEventTypes,
  saveAvailability,
  saveEventType,
} from './store.js';
import { findSlot, generateSlots, openDaysInMonth } from './slots.js';
import {
  formatChicago,
  formatChicagoDate,
  monthGrid,
  monthLabel,
  pad,
  parseMonthParam,
  shiftMonth,
  todayYmd,
  zonedParts,
} from './timezone.js';
import { esc, layout, locationLabel } from './html.js';
import {
  availabilitySavedPayload,
  bookingCanceledPayload,
  bookingCreatedPayload,
  dispatch,
  eventTypeSavedPayload,
} from './api/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = Number(process.env.PORT) || 3000;
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

app.use(express.urlencoded({ extended: false }));
app.use(express.json());
app.use(express.static(path.join(__dirname, '..', 'public')));

function html(res, title, body) {
  res.type('html').send(layout({ title, body }));
}

function requireFields(body, fields) {
  return fields.filter((field) => !String(body[field] || '').trim());
}

async function loadEventType(slugOrId) {
  return (await getEventTypeBySlug(slugOrId)) || (await getEventTypeById(slugOrId));
}

app.get('/api/event-types', wrap(async (_req, res) => {
  res.json({ timezone: 'America/Chicago', eventTypes: await listEventTypes() });
}));

app.get('/api/bookings', wrap(async (_req, res) => {
  res.json({ timezone: 'America/Chicago', bookings: await listBookings() });
}));

app.get('/api/slots', wrap(async (req, res) => {
  const slug = String(req.query.eventType || '');
  const date = String(req.query.date || '');
  const eventType = await loadEventType(slug);
  if (!eventType) return res.status(404).json({ error: 'Unknown event type' });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return res.status(400).json({ error: 'date must be YYYY-MM-DD' });
  }
  const slots = generateSlots({
    date,
    eventType,
    availability: await getAvailability(),
    bookings: await listBookings(),
  });
  res.json({
    timezone: 'America/Chicago',
    eventType: eventType.slug,
    date,
    slots,
  });
}));

app.get('/', wrap(async (_req, res) => {
  const cards = (await listEventTypes())
    .map(
      (eventType) => `
      <article class="card">
        <h2>${esc(eventType.name)}</h2>
        <p class="meta">${eventType.durationMinutes} min · ${esc(locationLabel(eventType.locationType))}${
          eventType.bufferMinutes ? ` · ${eventType.bufferMinutes} min buffer` : ''
        }</p>
        <p>${esc(eventType.description || 'Book a time with Standard Computer.')}</p>
        <a class="btn" href="/e/${esc(eventType.slug)}">View times</a>
      </article>`,
    )
    .join('');
  html(
    res,
    'Book a time',
    `<h1>Schedule with Standard Computer</h1>
     <p class="lead">Pick a meeting type for your dental office. All times are Central Time.</p>
     <div class="grid">${cards}</div>`,
  );
}));

app.get('/e/:slug', wrap(async (req, res) => {
  const eventType = await getEventTypeBySlug(req.params.slug);
  if (!eventType) return res.status(404).send(layout({ title: 'Not found', body: '<h1>Event type not found</h1>' }));

  const { year, month } = parseMonthParam(req.query.month);
  const selected = typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
    ? req.query.date
    : null;
  const availability = await getAvailability();
  const bookings = await listBookings();
  const openDays = new Set(
    openDaysInMonth({ year, month, eventType, availability, bookings }),
  );
  const prev = shiftMonth(year, month, -1);
  const next = shiftMonth(year, month, 1);
  const today = todayYmd();
  const cells = monthGrid(year, month)
    .map((ymd) => {
      if (!ymd) return '<div></div>';
      const dayNum = Number(ymd.slice(-2));
      const isOpen = openDays.has(ymd);
      const selectedClass = selected === ymd ? ' selected' : '';
      if (!isOpen) return `<div class="day">${dayNum}</div>`;
      return `<a class="day open${selectedClass}" href="/e/${esc(eventType.slug)}?month=${year}-${pad(month)}&date=${ymd}">${dayNum}</a>`;
    })
    .join('');

  let slotsHtml = '<p class="muted">Select an open day to see times.</p>';
  if (selected) {
    const slots = generateSlots({ date: selected, eventType, availability, bookings });
    slotsHtml = slots.length
      ? `<div class="slots">${slots
          .map(
            (slot) =>
              `<a class="slot" href="/e/${esc(eventType.slug)}/book?start=${encodeURIComponent(slot.start)}">${esc(slot.label)}</a>`,
          )
          .join('')}</div>`
      : '<p class="muted">No open times on this day.</p>';
  }

  html(
    res,
    eventType.name,
    `<p><a href="/">← All meeting types</a></p>
     <div class="layout-2">
       <section class="card">
         <h1>${esc(eventType.name)}</h1>
         <p class="meta">${eventType.durationMinutes} minutes · ${esc(locationLabel(eventType.locationType))}</p>
         <p>${esc(eventType.description || '')}</p>
         <div class="cal-head">
           <a href="/e/${esc(eventType.slug)}?month=${prev.year}-${pad(prev.month)}">←</a>
           <strong>${esc(monthLabel(year, month))}</strong>
           <a href="/e/${esc(eventType.slug)}?month=${next.year}-${pad(next.month)}">→</a>
         </div>
         <div class="cal">
           ${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => `<div class="dow">${d}</div>`).join('')}
           ${cells}
         </div>
         <p class="muted">Today is ${esc(today)} CT. Open days are selectable.</p>
       </section>
       <section class="card">
         <h2>${selected ? esc(formatChicagoDate(selected)) : 'Available times'}</h2>
         ${slotsHtml}
       </section>
     </div>`,
  );
}));

app.get('/e/:slug/book', wrap(async (req, res) => {
  const eventType = await getEventTypeBySlug(req.params.slug);
  if (!eventType) return res.status(404).send('Not found');
  const start = String(req.query.start || '');
  const date = start ? zonedParts(new Date(start)).ymd : '';
  const slot = findSlot({
    date,
    startIso: start,
    eventType,
    availability: await getAvailability(),
    bookings: await listBookings(),
  });
  if (!slot) {
    return html(
      res,
      'Time unavailable',
      `<div class="card"><h1>That time is no longer available</h1><p><a class="btn" href="/e/${esc(eventType.slug)}">Pick another time</a></p></div>`,
    );
  }
  html(
    res,
    'Your details',
    `<div class="card" style="max-width:560px">
      <h1>Confirm your details</h1>
      <p class="meta">${esc(eventType.name)} · ${esc(formatChicago(slot.start))} – ${esc(formatChicago(slot.end, { year: undefined, month: undefined, day: undefined, weekday: undefined }))} CT</p>
      <form method="post" action="/e/${esc(eventType.slug)}/book">
        <input type="hidden" name="start" value="${esc(slot.start)}">
        <label for="name">Name</label>
        <input id="name" name="name" required>
        <label for="email">Email</label>
        <input id="email" name="email" type="email" required>
        <label for="phone">Phone</label>
        <input id="phone" name="phone" required>
        <label for="dentalOfficeName">Dental office name</label>
        <input id="dentalOfficeName" name="dentalOfficeName" required>
        <label for="notes">Notes</label>
        <textarea id="notes" name="notes" placeholder="Anything we should know before the visit?"></textarea>
        <p><button type="submit">Book this time</button></p>
      </form>
    </div>`,
  );
}));

app.post('/e/:slug/book', wrap(async (req, res) => {
  const eventType = await getEventTypeBySlug(req.params.slug);
  if (!eventType) return res.status(404).send('Not found');
  const missing = requireFields(req.body, ['name', 'email', 'phone', 'dentalOfficeName', 'start']);
  if (missing.length) {
    return html(res, 'Missing details', `<div class="card"><p class="flash">Please fill in ${esc(missing.join(', '))}.</p><p><a href="/e/${esc(eventType.slug)}">Back</a></p></div>`);
  }
  const start = String(req.body.start);
  const date = zonedParts(new Date(start)).ymd;
  const slot = findSlot({
    date,
    startIso: start,
    eventType,
    availability: await getAvailability(),
    bookings: await listBookings(),
  });
  if (!slot) {
    return html(res, 'Time unavailable', `<div class="card"><h1>That time was just taken</h1><p><a class="btn" href="/e/${esc(eventType.slug)}">Pick another time</a></p></div>`);
  }
  const booking = await createBooking({
    eventTypeId: eventType.id,
    eventTypeSlug: eventType.slug,
    eventTypeName: eventType.name,
    locationType: eventType.locationType,
    start: slot.start,
    end: slot.end,
    name: String(req.body.name).trim(),
    email: String(req.body.email).trim(),
    phone: String(req.body.phone).trim(),
    dentalOfficeName: String(req.body.dentalOfficeName).trim(),
    notes: String(req.body.notes || '').trim(),
  });
  dispatch('booking.created', bookingCreatedPayload(booking, eventType));
  res.redirect(`/confirmation/${encodeURIComponent(booking.id)}`);
}));

app.get('/confirmation/:id', wrap(async (req, res) => {
  const booking = await getBooking(req.params.id);
  if (!booking) return res.status(404).send(layout({ title: 'Not found', body: '<h1>Booking not found</h1>' }));
  html(
    res,
    'Confirmed',
    `<div class="card" style="max-width:640px">
      <p class="ok">You are booked.</p>
      <h1>${esc(booking.eventTypeName)}</h1>
      <p><strong>${esc(formatChicago(booking.start))}</strong> CT · ${esc(locationLabel(booking.locationType))}</p>
      <p>${esc(booking.name)} · ${esc(booking.dentalOfficeName)}<br>${esc(booking.email)} · ${esc(booking.phone)}</p>
      ${booking.notes ? `<p class="muted">${esc(booking.notes)}</p>` : ''}
      <p><a class="btn" href="/">Book another time</a></p>
    </div>`,
  );
}));

async function adminPage({ error = '', notice = '' } = {}) {
  const eventTypes = await listEventTypes();
  const availability = await getAvailability();
  const bookings = await listBookings();
  const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const hoursRows = dayNames
    .map((label, i) => {
      const day = availability.days[i] || availability.days[String(i)] || { enabled: false, start: '09:00', end: '17:00' };
      return `<div class="hours-row">
        <strong>${label}</strong>
        <label><input type="checkbox" name="enabled_${i}" ${day.enabled ? 'checked' : ''}> Open</label>
        <input type="time" name="start_${i}" value="${esc(day.start)}">
        <input type="time" name="end_${i}" value="${esc(day.end)}">
      </div>`;
    })
    .join('');

  const eventForms = eventTypes
    .map(
      (eventType) => `
      <form class="card" method="post" action="/admin/event-types">
        <input type="hidden" name="id" value="${esc(eventType.id)}">
        <h2>Edit ${esc(eventType.name)}</h2>
        <label>Name</label><input name="name" value="${esc(eventType.name)}" required>
        <label>Slug</label><input name="slug" value="${esc(eventType.slug)}" required>
        <label>Duration (minutes)</label><input name="durationMinutes" type="number" min="5" value="${eventType.durationMinutes}" required>
        <label>Buffer (minutes)</label><input name="bufferMinutes" type="number" min="0" value="${eventType.bufferMinutes}">
        <label>Location type</label>
        <select name="locationType">
          ${['phone', 'teams', 'on-site', 'remote']
            .map((type) => `<option value="${type}" ${eventType.locationType === type ? 'selected' : ''}>${locationLabel(type)}</option>`)
            .join('')}
        </select>
        <label>Description</label><textarea name="description">${esc(eventType.description || '')}</textarea>
        <p><button type="submit">Save event type</button></p>
      </form>`,
    )
    .join('');

  const bookingRows = bookings.length
    ? bookings
        .map(
          (booking) => `<tr>
            <td>${esc(formatChicago(booking.start))}</td>
            <td>${esc(booking.eventTypeName)}</td>
            <td>${esc(booking.name)}<br><span class="muted">${esc(booking.dentalOfficeName)}</span></td>
            <td>${esc(booking.email)}<br>${esc(booking.phone)}</td>
            <td>${esc(booking.status)}</td>
            <td>${
              booking.status === 'confirmed'
                ? `<form method="post" action="/admin/bookings/${esc(booking.id)}/cancel"><button class="btn secondary" type="submit">Cancel</button></form>`
                : ''
            }</td>
          </tr>`,
        )
        .join('')
    : '<tr><td colspan="6" class="muted">No bookings yet.</td></tr>';

  return `<h1>Admin</h1>
    <p class="lead">Add or edit meeting types, set weekly hours, and review bookings.</p>
    ${error ? `<p class="flash">${esc(error)}</p>` : ''}
    ${notice ? `<p class="ok">${esc(notice)}</p>` : ''}
    <div class="stack">
      <form class="card" method="post" action="/admin/event-types">
        <h2>Add event type</h2>
        <label>Name</label><input name="name" required>
        <label>Slug</label><input name="slug" placeholder="intro-call" required>
        <label>Duration (minutes)</label><input name="durationMinutes" type="number" min="5" value="30" required>
        <label>Buffer (minutes)</label><input name="bufferMinutes" type="number" min="0" value="0">
        <label>Location type</label>
        <select name="locationType">
          <option value="phone">Phone</option>
          <option value="teams">Microsoft Teams</option>
          <option value="on-site">On-site</option>
          <option value="remote">Remote</option>
        </select>
        <label>Description</label><textarea name="description"></textarea>
        <p><button type="submit">Create event type</button></p>
      </form>
      ${eventForms}
      <form class="card" method="post" action="/admin/availability">
        <h2>Weekly hours (America/Chicago)</h2>
        <div class="hours">${hoursRows}</div>
        <p><button type="submit">Save hours</button></p>
      </form>
      <section class="card">
        <h2>Bookings</h2>
        <table>
          <thead><tr><th>When</th><th>Type</th><th>Guest</th><th>Contact</th><th>Status</th><th></th></tr></thead>
          <tbody>${bookingRows}</tbody>
        </table>
      </section>
    </div>`;
}

app.get('/admin', wrap(async (_req, res) => {
  html(res, 'Admin', await adminPage());
}));

app.post('/admin/event-types', wrap(async (req, res) => {
  try {
    const before = req.body.id ? await getEventTypeById(req.body.id) : null;
    const saved = await saveEventType(req.body);
    dispatch('eventType.saved', eventTypeSavedPayload(saved, before ? 'updated' : 'created'));
    res.redirect('/admin');
  } catch (error) {
    html(res, 'Admin', await adminPage({ error: error.message }));
  }
}));

app.post('/admin/availability', wrap(async (req, res) => {
  try {
    const days = {};
    for (let i = 0; i <= 6; i += 1) {
      days[i] = {
        enabled: req.body[`enabled_${i}`] === 'on',
        start: req.body[`start_${i}`],
        end: req.body[`end_${i}`],
      };
    }
    const saved = await saveAvailability({ days });
    dispatch('availability.saved', availabilitySavedPayload(saved));
    res.redirect('/admin');
  } catch (error) {
    html(res, 'Admin', await adminPage({ error: error.message }));
  }
}));

app.post('/admin/bookings/:id/cancel', wrap(async (req, res) => {
  const booking = await cancelBooking(req.params.id);
  if (booking) {
    const eventType = (await getEventTypeById(booking.eventTypeId)) || {
      id: booking.eventTypeId,
      slug: booking.eventTypeSlug,
      name: booking.eventTypeName,
      durationMinutes: 0,
      bufferMinutes: 0,
      locationType: booking.locationType,
      description: '',
    };
    dispatch('booking.canceled', bookingCanceledPayload(booking, eventType));
  }
  res.redirect('/admin');
}));

app.use((error, _req, res, _next) => {
  console.error(error);
  res.status(500).send('Something went wrong');
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Standard Scheduler listening on http://127.0.0.1:${PORT}`);
});
