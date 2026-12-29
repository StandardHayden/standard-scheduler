import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  cancelBooking,
  createBookingIfAvailable,
  getAvailability,
  getBooking,
  getEventAvailability,
  getEventTypeById,
  getEventTypeBySlug,
  getEventTypeForTech,
  getTechBySlug,
  listBookings,
  listEventTypes,
  listEventTypesForTech,
  listTechs,
  saveAvailability,
  saveEventAvailability,
  saveEventType,
  saveTech,
  slugify,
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
import { bookingLayout, esc, formatDuration, layout, locationLabel } from './html.js';
import {
  availabilitySavedPayload,
  bookingCanceledPayload,
  bookingCreatedPayload,
  dispatch,
  eventTypeSavedPayload,
  logGraphStartup,
  testNotificationPayload,
} from './api/index.js';
import {
  clearStaffSession,
  createStaffSession,
  csrfField,
  issueLoginCsrf,
  loginCsrfOk,
  passwordMatches,
  requireStaff,
  staffPasswordConfigured,
} from './auth.js';
import { publicBookingRateLimit } from './rate-limit.js';
import { isValidEmail, isValidPhone, isValidStart } from './validate.js';
import { migrateDatabase, sql } from './db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = Number(process.env.PORT) || 8080;
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

app.use(express.urlencoded({ extended: false }));
app.use(express.json());
app.use(express.static(path.join(__dirname, '..', 'public')));

app.get('/healthz', wrap(async (_req, res) => {
  await sql('select 1 as ok');
  res.json({ ok: true });
}));

function html(res, title, body) {
  res.type('html').send(layout({ title, body }));
}

function publicUrl(pathname) {
  const base = process.env.PUBLIC_BASE_URL?.trim().replace(/\/$/, '') || '';
  return `${base}${pathname}`;
}

function requireFields(body, fields) {
  return fields.filter((field) => !String(body[field] || '').trim());
}

function bookingInputError(body) {
  if (!isValidStart(body.start)) return 'Choose a valid time.';
  if (!isValidEmail(body.email)) return 'Enter a valid email.';
  if (!isValidPhone(body.phone)) return 'Enter a valid phone number.';
  return '';
}

async function loadEventType(slugOrId) {
  return (await getEventTypeBySlug(slugOrId)) || (await getEventTypeById(slugOrId));
}

app.get('/api/event-types', wrap(async (_req, res) => {
  res.json({ timezone: 'America/Chicago', eventTypes: await listEventTypes() });
}));

app.get('/api/bookings', requireStaff, wrap(async (_req, res) => {
  res.json({ timezone: 'America/Chicago', bookings: await listBookings() });
}));

app.get('/staff/login', wrap(async (req, res) => {
  const csrf = await issueLoginCsrf(res);
  const next = typeof req.query.next === 'string' && req.query.next.startsWith('/') ? req.query.next : '/tech';
  html(
    res,
    'Staff sign-in',
    `<div class="card" style="max-width:420px">
      <h1>Staff sign-in</h1>
      <p class="lead">Enter the staff password to open admin, tech setup, and the booking list.</p>
      ${req.query.error ? `<p class="flash">${esc(req.query.error)}</p>` : ''}
      ${!(await staffPasswordConfigured()) ? '<p class="flash">Staff password is not configured.</p>' : ''}
      <form method="post" action="/staff/login">
        <input type="hidden" name="csrf" value="${esc(csrf)}">
        <input type="hidden" name="next" value="${esc(next)}">
        <label for="password">Staff password</label>
        <input id="password" name="password" type="password" required>
        <p><button type="submit">Sign in</button></p>
      </form>
    </div>`,
  );
}));

app.post('/staff/login', wrap(async (req, res) => {
  if (!(await loginCsrfOk(req, req.body.csrf))) return res.status(403).send('Invalid CSRF token');
  if (!(await passwordMatches(req.body.password))) {
    return res.redirect('/staff/login?error=Wrong%20password');
  }
  await createStaffSession(res);
  const next = typeof req.body.next === 'string' && req.body.next.startsWith('/') ? req.body.next : '/tech';
  res.redirect(next);
}));

app.post('/staff/logout', requireStaff, wrap(async (_req, res) => {
  clearStaffSession(res);
  res.redirect('/');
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

app.post('/e/:slug/book', publicBookingRateLimit, wrap(async (req, res) => {
  const eventType = await getEventTypeBySlug(req.params.slug);
  if (!eventType) return res.status(404).send('Not found');
  const missing = requireFields(req.body, ['name', 'email', 'phone', 'dentalOfficeName', 'start']);
  if (missing.length) {
    return html(res, 'Missing details', `<div class="card"><p class="flash">Please fill in ${esc(missing.join(', '))}.</p><p><a href="/e/${esc(eventType.slug)}">Back</a></p></div>`);
  }
  const invalid = bookingInputError(req.body);
  if (invalid) {
    return html(res, 'Invalid details', `<div class="card"><p class="flash">${esc(invalid)}</p><p><a href="/e/${esc(eventType.slug)}">Back</a></p></div>`);
  }
  const start = String(req.body.start);
  const date = zonedParts(new Date(start)).ymd;
  const availability = await getAvailability();
  const slot = findSlot({
    date,
    startIso: start,
    eventType,
    availability,
    bookings: await listBookings(),
  });
  if (!slot) {
    return html(res, 'Time unavailable', `<div class="card"><h1>That time was just taken</h1><p><a class="btn" href="/e/${esc(eventType.slug)}">Pick another time</a></p></div>`);
  }
  const booking = await createBookingIfAvailable(
    {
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
    },
    (bookings) =>
      Boolean(
        findSlot({
          date,
          startIso: start,
          eventType,
          availability,
          bookings,
        }),
      ),
  );
  if (!booking) {
    return html(res, 'Time unavailable', `<div class="card"><h1>That time was just taken</h1><p><a class="btn" href="/e/${esc(eventType.slug)}">Pick another time</a></p></div>`);
  }
  await dispatch('booking.created', bookingCreatedPayload(booking, eventType));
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

async function adminPage({ error = '', notice = '', staff = null } = {}) {
  const csrf = csrfField(staff);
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
        ${csrf}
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
                ? `<form method="post" action="/admin/bookings/${esc(booking.id)}/cancel">${csrf}<button class="btn secondary" type="submit">Cancel</button></form>`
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
        ${csrf}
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
        ${csrf}
        <h2>Weekly hours (America/Chicago)</h2>
        <div class="hours">${hoursRows}</div>
        <p><button type="submit">Save hours</button></p>
      </form>
      <form class="card" method="post" action="/admin/graph-test">
        ${csrf}
        <h2>Outlook notification</h2>
        <p class="muted">Send a test email and calendar event so staff can verify Microsoft Graph setup.</p>
        <p><button type="submit">Send test notification</button></p>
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

app.get('/admin', requireStaff, wrap(async (req, res) => {
  html(res, 'Admin', await adminPage({ staff: req.staff }));
}));

app.post('/admin/event-types', requireStaff, wrap(async (req, res) => {
  try {
    const before = req.body.id ? await getEventTypeById(req.body.id) : null;
    const saved = await saveEventType(req.body);
    dispatch('eventType.saved', eventTypeSavedPayload(saved, before ? 'updated' : 'created'));
    res.redirect('/admin');
  } catch (error) {
    html(res, 'Admin', await adminPage({ error: error.message, staff: req.staff }));
  }
}));

app.post('/admin/availability', requireStaff, wrap(async (req, res) => {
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
    html(res, 'Admin', await adminPage({ error: error.message, staff: req.staff }));
  }
}));

app.post('/admin/bookings/:id/cancel', requireStaff, wrap(async (req, res) => {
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
    await dispatch('booking.canceled', bookingCanceledPayload(booking, eventType));
  }
  res.redirect('/admin');
}));

app.post('/admin/graph-test', requireStaff, wrap(async (req, res) => {
  const result = await dispatch('booking.created', testNotificationPayload());
  let notice = 'Test notification sent.';
  let error = '';
  if (result?.skipped) {
    notice = '';
    error = 'Graph dispatch disabled. GRAPH_CLIENT_SECRET is not set on this app.';
  } else if (!(result?.mail && result?.calendar)) {
    notice = '';
    const steps = [];
    if (!result?.mail) steps.push('mail');
    if (!result?.calendar) steps.push('calendar');
    error = `Test notification failed at ${steps.join(' and ') || 'dispatch'}: ${(result?.errors || ['no Graph response']).join(' | ')}`;
  }
  html(res, 'Admin', await adminPage({ notice, error, staff: req.staff }));
}));


function hoursFromBody(body) {
  const days = {};
  for (let i = 0; i <= 6; i += 1) {
    days[i] = {
      enabled: body[`enabled_${i}`] === 'on',
      start: body[`start_${i}`] || '09:00',
      end: body[`end_${i}`] || '17:00',
    };
  }
  return days;
}

function hoursFields(availability) {
  const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  return dayNames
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
}

app.get('/tech', requireStaff, wrap(async (req, res) => {
  const techs = await listTechs();
  const selectedSlug = String(req.query.tech || techs[0]?.slug || '');
  const tech = selectedSlug ? await getTechBySlug(selectedSlug) : null;
  const events = tech ? await listEventTypesForTech(tech.id) : [];
  const editId = String(req.query.event || '');
  const editing = events.find((eventType) => eventType.id === editId) || null;
  const hours = editing ? await getEventAvailability(editing.id) : await getAvailability();
  const rawLink = String(req.query.link || '');
  const createdPath = rawLink.startsWith('/book/') ? publicUrl(rawLink) : '';
  const eventCards = events
    .map((eventType) => {
      const path = publicUrl(`/book/${tech.slug}/${eventType.slug}`);
      return `<article class="card">
        <h2>${esc(eventType.name)}</h2>
        <p class="meta">${esc(formatDuration(eventType.durationMinutes))} · ${esc(eventType.locationNote || 'Location note pending')}</p>
        <p><a href="/tech?tech=${esc(tech.slug)}&event=${esc(eventType.id)}">Edit</a></p>
        <p class="share-link"><code>${esc(path)}</code></p>
        <button class="btn copy-btn" type="button" data-copy="${esc(path)}">Copy link</button>
      </article>`;
    })
    .join('');

  html(
    res,
    'Tech',
    `<h1>Tech menu</h1>
     <p class="lead">Pick your name, set up a meeting type, then create a customer booking link.</p>
     ${req.query.error ? `<p class="flash">${esc(req.query.error)}</p>` : ''}
     ${
       createdPath
         ? `<div class="card created-link">
              <h2>Customer link</h2>
              <p class="share-link"><a href="${esc(createdPath)}">${esc(createdPath)}</a></p>
              <button class="btn copy-btn big-copy" type="button" data-copy="${esc(createdPath)}">Copy</button>
            </div>`
         : ''
     }
     <form class="card" method="post" action="/tech/save">
       ${csrfField(req.staff)}
       <h2>${editing ? 'Edit meeting type' : 'Create a meeting type'}</h2>
       ${editing ? `<input type="hidden" name="id" value="${esc(editing.id)}">` : ''}
       <label for="techName">Your name</label>
       <input id="techName" name="techName" list="tech-names" value="${esc(tech?.name || '')}" required>
       <datalist id="tech-names">${techs.map((item) => `<option value="${esc(item.name)}"></option>`).join('')}</datalist>
       <label for="title">Meeting title</label>
       <input id="title" name="title" value="${esc(editing?.name || '')}" placeholder="Computer Installation" required>
       <label for="durationMinutes">Duration (minutes)</label>
       <input id="durationMinutes" name="durationMinutes" type="number" min="5" value="${editing?.durationMinutes || 90}" required>
       <label for="locationNote">Location note</label>
       <input id="locationNote" name="locationNote" value="${esc(editing?.locationNote || 'Web conferencing details provided upon confirmation.')}" required>
       <h3>Available weekdays and hours</h3>
       <div class="hours">${hoursFields(hours)}</div>
       <p><button class="btn big-copy" type="submit">Create link</button></p>
     </form>
     ${tech ? `<h2>${esc(tech.name)} meeting types</h2><div class="grid">${eventCards || '<p class="muted">No meeting types yet.</p>'}</div>` : ''}
     <script src="/js/tech.js"></script>`,
  );
}));

app.post('/tech/save', requireStaff, wrap(async (req, res) => {
  try {
    const tech = await saveTech(req.body.techName);
    const title = String(req.body.title || '').trim();
    const saved = await saveEventType({
      id: req.body.id || undefined,
      techId: tech.id,
      name: title,
      slug: slugify(title),
      durationMinutes: req.body.durationMinutes,
      bufferMinutes: 0,
      locationType: 'remote',
      locationNote: req.body.locationNote,
      description: req.body.locationNote,
    });
    await saveEventAvailability(saved.id, { days: hoursFromBody(req.body) });
    const link = `/book/${tech.slug}/${saved.slug}`;
    res.redirect(`/tech?tech=${encodeURIComponent(tech.slug)}&link=${encodeURIComponent(link)}`);
  } catch (error) {
    res.redirect(`/tech?error=${encodeURIComponent(error.message)}`);
  }
}));

app.get('/api/book/:techSlug/:eventSlug/month', wrap(async (req, res) => {
  const tech = await getTechBySlug(req.params.techSlug);
  if (!tech) return res.status(404).json({ error: 'Unknown tech' });
  const eventType = await getEventTypeForTech(tech.id, req.params.eventSlug);
  if (!eventType) return res.status(404).json({ error: 'Unknown meeting type' });
  const { year, month } = parseMonthParam(req.query.month);
  const availability = await getEventAvailability(eventType.id);
  const openDays = openDaysInMonth({
    year,
    month,
    eventType,
    availability,
    bookings: await listBookings(),
  });
  res.json({ timezone: 'America/Chicago', year, month, openDays, today: todayYmd() });
}));

app.get('/api/book/:techSlug/:eventSlug/slots', wrap(async (req, res) => {
  const tech = await getTechBySlug(req.params.techSlug);
  if (!tech) return res.status(404).json({ error: 'Unknown tech' });
  const eventType = await getEventTypeForTech(tech.id, req.params.eventSlug);
  if (!eventType) return res.status(404).json({ error: 'Unknown meeting type' });
  const date = String(req.query.date || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return res.status(400).json({ error: 'date must be YYYY-MM-DD' });
  const slots = generateSlots({
    date,
    eventType,
    availability: await getEventAvailability(eventType.id),
    bookings: await listBookings(),
  });
  res.json({ timezone: 'America/Chicago', date, slots });
}));

app.get('/book/:techSlug/:eventSlug', wrap(async (req, res) => {
  const tech = await getTechBySlug(req.params.techSlug);
  const eventType = tech ? await getEventTypeForTech(tech.id, req.params.eventSlug) : null;
  if (!tech || !eventType) {
    return res.status(404).send(bookingLayout({ title: 'Not found', body: '<div class="calendly-shell"><div class="calendly-card"><p>This booking link is not available.</p></div></div>' }));
  }
  const { year, month } = parseMonthParam(req.query.month);
  const availability = await getEventAvailability(eventType.id);
  const openDays = new Set(openDaysInMonth({
    year,
    month,
    eventType,
    availability,
    bookings: await listBookings(),
  }));
  const today = todayYmd();
  const prev = shiftMonth(year, month, -1);
  const next = shiftMonth(year, month, 1);
  const cells = monthGrid(year, month)
    .map((ymd) => {
      if (!ymd) return '<div></div>';
      const dayNum = Number(ymd.slice(-2));
      const isToday = ymd === today;
      const isOpen = openDays.has(ymd);
      if (!isOpen) {
        return `<div class="pick-day muted-day${isToday ? ' today' : ''}"><span>${dayNum}</span></div>`;
      }
      return `<button type="button" class="pick-day open${isToday ? ' today' : ''}" data-date="${ymd}"><span>${dayNum}</span></button>`;
    })
    .join('');

  res.type('html').send(bookingLayout({
    title: `${eventType.name} · ${tech.name}`,
    extraHead: `<script src="/js/book.js" defer></script>`,
    body: `<div class="calendly-shell">
      <article class="calendly-card" data-tech="${esc(tech.slug)}" data-event="${esc(eventType.slug)}" data-month="${year}-${pad(month)}">
        <aside class="calendly-left">
          <p class="tech-name">${esc(tech.name)}</p>
          <h1>${esc(eventType.name)}</h1>
          <p class="detail-row"><span class="icon" aria-hidden="true">🕒</span> ${esc(formatDuration(eventType.durationMinutes))}</p>
          <p class="detail-row"><span class="icon" aria-hidden="true">📹</span> ${esc(eventType.locationNote || 'Web conferencing details provided upon confirmation.')}</p>
        </aside>
        <section class="calendly-right">
          <div class="picker-pane" id="picker-pane">
            <h2>Select a Date & Time</h2>
            <div class="cal-head">
              <a class="month-nav" href="/book/${esc(tech.slug)}/${esc(eventType.slug)}?month=${prev.year}-${pad(prev.month)}">‹</a>
              <strong>${esc(monthLabel(year, month))}</strong>
              <a class="month-nav" href="/book/${esc(tech.slug)}/${esc(eventType.slug)}?month=${next.year}-${pad(next.month)}">›</a>
            </div>
            <div class="cal pick-cal">
              ${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => `<div class="dow">${d}</div>`).join('')}
              ${cells}
            </div>
            <label class="tz-label">Time zone
              <select id="tz">
                <option selected>Central Time - US & Canada</option>
              </select>
            </label>
            <p class="muted" id="tz-now"></p>
          </div>
          <div class="slots-pane hidden" id="slots-pane">
            <button type="button" class="back-link" id="back-to-cal">← Back</button>
            <h2 id="slots-heading">Select a time</h2>
            <div class="slots" id="slot-list"></div>
            <button type="button" class="btn hidden" id="confirm-slot">Confirm</button>
          </div>
          <div class="form-pane hidden" id="form-pane">
            <button type="button" class="back-link" id="back-to-slots">← Back</button>
            <h2>Enter Details</h2>
            <p class="meta" id="chosen-when"></p>
            <form method="post" action="/book/${esc(tech.slug)}/${esc(eventType.slug)}">
              <input type="hidden" name="start" id="start-field">
              <label for="name">Name</label>
              <input id="name" name="name" required>
              <label for="email">Email</label>
              <input id="email" name="email" type="email" required>
              <label for="phone">Phone</label>
              <input id="phone" name="phone" required>
              <label for="dentalOfficeName">Dental office name</label>
              <input id="dentalOfficeName" name="dentalOfficeName" required>
              <label for="notes">Notes</label>
              <textarea id="notes" name="notes"></textarea>
              <p><button type="submit">Schedule Event</button></p>
            </form>
          </div>
        </section>
      </article>
    </div>`,
  }));
}));

app.post('/book/:techSlug/:eventSlug', publicBookingRateLimit, wrap(async (req, res) => {
  const tech = await getTechBySlug(req.params.techSlug);
  const eventType = tech ? await getEventTypeForTech(tech.id, req.params.eventSlug) : null;
  if (!tech || !eventType) return res.status(404).send('Not found');
  const missing = requireFields(req.body, ['name', 'email', 'phone', 'dentalOfficeName', 'start']);
  if (missing.length) {
    return res.redirect(`/book/${tech.slug}/${eventType.slug}`);
  }
  if (bookingInputError(req.body)) {
    return res.redirect(`/book/${tech.slug}/${eventType.slug}`);
  }
  const start = String(req.body.start);
  const date = zonedParts(new Date(start)).ymd;
  const availability = await getEventAvailability(eventType.id);
  const slot = findSlot({
    date,
    startIso: start,
    eventType,
    availability,
    bookings: await listBookings(),
  });
  if (!slot) return res.redirect(`/book/${tech.slug}/${eventType.slug}`);
  const booking = await createBookingIfAvailable(
    {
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
    },
    (bookings) =>
      Boolean(
        findSlot({
          date,
          startIso: start,
          eventType,
          availability,
          bookings,
        }),
      ),
  );
  if (!booking) return res.redirect(`/book/${tech.slug}/${eventType.slug}`);
  await dispatch('booking.created', bookingCreatedPayload(booking, eventType));
  res.redirect(`/confirmation/${encodeURIComponent(booking.id)}`);
}));

app.use((error, _req, res, _next) => {
  console.error(error?.message || 'request failed');
  if (res.headersSent) return;
  res.status(500).send('Something went wrong');
});

await migrateDatabase();

app.listen(PORT, '0.0.0.0', () => {
  logGraphStartup();
  console.log(`Standard Scheduler listening on 0.0.0.0:${PORT}`);
});
