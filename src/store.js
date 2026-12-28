import { TIMEZONE } from './timezone.js';
import { sql } from './db.js';

function mapEventType(row) {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    durationMinutes: Number(row.duration_minutes),
    bufferMinutes: Number(row.buffer_minutes),
    locationType: row.location_type,
    description: row.description || '',
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

function mapBooking(row) {
  return {
    id: row.id,
    eventTypeId: row.event_type_id,
    eventTypeSlug: row.event_type_slug,
    eventTypeName: row.event_type_name,
    locationType: row.location_type,
    start: toIso(row.start_at),
    end: toIso(row.end_at),
    name: row.name,
    email: row.email,
    phone: row.phone,
    dentalOfficeName: row.dental_office_name,
    notes: row.notes || '',
    status: row.status,
    timezone: row.timezone || TIMEZONE,
    createdAt: toIso(row.created_at),
    canceledAt: row.canceled_at ? toIso(row.canceled_at) : null,
  };
}

function toIso(value) {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toISOString();
}

export async function listEventTypes() {
  const rows = await sql('select * from event_types order by name asc');
  return rows.map(mapEventType);
}

export async function getEventTypeBySlug(slug) {
  const rows = await sql('select * from event_types where slug = $1', [slug]);
  return rows[0] ? mapEventType(rows[0]) : null;
}

export async function getEventTypeById(id) {
  const rows = await sql('select * from event_types where id = $1', [id]);
  return rows[0] ? mapEventType(rows[0]) : null;
}

export async function getAvailability() {
  const rows = await sql('select weekday, enabled, start_hm, end_hm from availability order by weekday');
  const days = {};
  for (const row of rows) {
    days[row.weekday] = {
      enabled: Boolean(row.enabled),
      start: row.start_hm,
      end: row.end_hm,
    };
  }
  return { timezone: TIMEZONE, days };
}

export async function listBookings() {
  const rows = await sql('select * from bookings order by start_at asc');
  return rows.map(mapBooking);
}

export async function getBooking(id) {
  const rows = await sql('select * from bookings where id = $1', [id]);
  return rows[0] ? mapBooking(rows[0]) : null;
}

export async function saveEventType(input) {
  const now = new Date().toISOString();
  const slug = String(input.slug || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!slug) throw new Error('Slug is required');
  const name = String(input.name || '').trim();
  if (!name) throw new Error('Name is required');
  const durationMinutes = Number(input.durationMinutes);
  if (!Number.isFinite(durationMinutes) || durationMinutes < 5) {
    throw new Error('Duration must be at least 5 minutes');
  }
  const bufferMinutes = Number(input.bufferMinutes ?? 0);
  if (!Number.isFinite(bufferMinutes) || bufferMinutes < 0) {
    throw new Error('Buffer must be 0 or more minutes');
  }
  const locationType = String(input.locationType || '');
  if (!['phone', 'teams', 'on-site', 'remote'].includes(locationType)) {
    throw new Error('Location type must be phone, teams, on-site, or remote');
  }

  const existing = input.id ? await getEventTypeById(input.id) : await getEventTypeBySlug(slug);
  const duplicate = await getEventTypeBySlug(slug);
  if (duplicate && duplicate.id !== existing?.id) {
    throw new Error('Another event type already uses that slug');
  }

  const record = {
    id: existing?.id || `evt_${Date.now().toString(36)}`,
    slug,
    name,
    durationMinutes,
    bufferMinutes,
    locationType,
    description: String(input.description || '').trim(),
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };

  if (existing) {
    await sql(
      `update event_types
       set slug = $2, name = $3, duration_minutes = $4, buffer_minutes = $5,
           location_type = $6, description = $7, updated_at = $8
       where id = $1`,
      [
        record.id,
        record.slug,
        record.name,
        record.durationMinutes,
        record.bufferMinutes,
        record.locationType,
        record.description,
        record.updatedAt,
      ],
    );
  } else {
    await sql(
      `insert into event_types
        (id, slug, name, duration_minutes, buffer_minutes, location_type, description, created_at, updated_at)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [
        record.id,
        record.slug,
        record.name,
        record.durationMinutes,
        record.bufferMinutes,
        record.locationType,
        record.description,
        record.createdAt,
        record.updatedAt,
      ],
    );
  }
  return record;
}

export async function saveAvailability(input) {
  for (let i = 0; i <= 6; i += 1) {
    const src = input.days?.[i] || input.days?.[String(i)] || {};
    const start = String(src.start || '09:00');
    const end = String(src.end || '17:00');
    if (!/^\d{2}:\d{2}$/.test(start) || !/^\d{2}:\d{2}$/.test(end)) {
      throw new Error('Hours must use HH:MM');
    }
    await sql(
      `insert into availability (weekday, enabled, start_hm, end_hm)
       values ($1, $2, $3, $4)
       on conflict (weekday) do update set enabled = $2, start_hm = $3, end_hm = $4`,
      [i, Boolean(src.enabled), start, end],
    );
  }
  return getAvailability();
}

export async function createBooking(input) {
  const booking = {
    id: `bkg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    eventTypeId: input.eventTypeId,
    eventTypeSlug: input.eventTypeSlug,
    eventTypeName: input.eventTypeName,
    locationType: input.locationType,
    start: input.start,
    end: input.end,
    name: input.name,
    email: input.email,
    phone: input.phone,
    dentalOfficeName: input.dentalOfficeName,
    notes: input.notes || '',
    status: 'confirmed',
    timezone: TIMEZONE,
    createdAt: new Date().toISOString(),
    canceledAt: null,
  };
  await sql(
    `insert into bookings
      (id, event_type_id, event_type_slug, event_type_name, location_type, start_at, end_at,
       name, email, phone, dental_office_name, notes, status, timezone, created_at, canceled_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
    [
      booking.id,
      booking.eventTypeId,
      booking.eventTypeSlug,
      booking.eventTypeName,
      booking.locationType,
      booking.start,
      booking.end,
      booking.name,
      booking.email,
      booking.phone,
      booking.dentalOfficeName,
      booking.notes,
      booking.status,
      booking.timezone,
      booking.createdAt,
      booking.canceledAt,
    ],
  );
  return booking;
}

export async function cancelBooking(id) {
  const existing = await getBooking(id);
  if (!existing) return null;
  if (existing.status === 'canceled') return existing;
  const canceledAt = new Date().toISOString();
  await sql(`update bookings set status = 'canceled', canceled_at = $2 where id = $1`, [id, canceledAt]);
  return { ...existing, status: 'canceled', canceledAt };
}
