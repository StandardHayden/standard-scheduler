import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TIMEZONE } from './timezone.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, '..', 'data');
const DATA_FILE = path.join(DATA_DIR, 'db.json');

const DEFAULT_HOURS = {
  timezone: TIMEZONE,
  days: {
    0: { enabled: false, start: '09:00', end: '17:00' },
    1: { enabled: true, start: '09:00', end: '17:00' },
    2: { enabled: true, start: '09:00', end: '17:00' },
    3: { enabled: true, start: '09:00', end: '17:00' },
    4: { enabled: true, start: '09:00', end: '17:00' },
    5: { enabled: true, start: '09:00', end: '17:00' },
    6: { enabled: false, start: '09:00', end: '13:00' },
  },
};

function seed() {
  const now = new Date().toISOString();
  return {
    eventTypes: [
      {
        id: 'evt_intro',
        slug: 'intro-call',
        name: 'Intro call',
        durationMinutes: 30,
        bufferMinutes: 10,
        locationType: 'phone',
        description: 'A short call to learn about the office and current IT pain points.',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'evt_teams',
        slug: 'teams-review',
        name: 'Microsoft Teams review',
        durationMinutes: 45,
        bufferMinutes: 15,
        locationType: 'teams',
        description: 'Walk through Teams, email, and file sharing for the practice.',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'evt_onsite',
        slug: 'on-site-visit',
        name: 'On-site visit',
        durationMinutes: 60,
        bufferMinutes: 30,
        locationType: 'on-site',
        description: 'A technician visits the dental office for hands-on support.',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'evt_remote',
        slug: 'remote-support',
        name: 'Remote support session',
        durationMinutes: 30,
        bufferMinutes: 0,
        locationType: 'remote',
        description: 'Remote session for workstations, imaging PCs, or practice software.',
        createdAt: now,
        updatedAt: now,
      },
    ],
    availability: structuredClone(DEFAULT_HOURS),
    bookings: [],
  };
}

function ensureFile() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(DATA_FILE)) {
    fs.writeFileSync(DATA_FILE, JSON.stringify(seed(), null, 2));
  }
}

export function readDb() {
  ensureFile();
  return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
}

export function writeDb(db) {
  ensureFile();
  fs.writeFileSync(DATA_FILE, JSON.stringify(db, null, 2));
}

export function listEventTypes() {
  return readDb().eventTypes;
}

export function getEventTypeBySlug(slug) {
  return readDb().eventTypes.find((eventType) => eventType.slug === slug) || null;
}

export function getEventTypeById(id) {
  return readDb().eventTypes.find((eventType) => eventType.id === id) || null;
}

export function getAvailability() {
  return readDb().availability;
}

export function listBookings() {
  return readDb().bookings.slice().sort((a, b) => a.start.localeCompare(b.start));
}

export function getBooking(id) {
  return readDb().bookings.find((booking) => booking.id === id) || null;
}

export function saveEventType(input) {
  const db = readDb();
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

  const existingIndex = input.id
    ? db.eventTypes.findIndex((eventType) => eventType.id === input.id)
    : db.eventTypes.findIndex((eventType) => eventType.slug === slug);

  const duplicate = db.eventTypes.find(
    (eventType) => eventType.slug === slug && eventType.id !== (input.id || db.eventTypes[existingIndex]?.id),
  );
  if (duplicate) throw new Error('Another event type already uses that slug');

  const record = {
    id: existingIndex >= 0 ? db.eventTypes[existingIndex].id : `evt_${Date.now().toString(36)}`,
    slug,
    name,
    durationMinutes,
    bufferMinutes,
    locationType,
    description: String(input.description || '').trim(),
    createdAt: existingIndex >= 0 ? db.eventTypes[existingIndex].createdAt : now,
    updatedAt: now,
  };

  if (existingIndex >= 0) db.eventTypes[existingIndex] = record;
  else db.eventTypes.push(record);
  writeDb(db);
  return record;
}

export function saveAvailability(input) {
  const db = readDb();
  const days = {};
  for (let i = 0; i <= 6; i += 1) {
    const src = input.days?.[i] || input.days?.[String(i)] || {};
    const start = String(src.start || '09:00');
    const end = String(src.end || '17:00');
    if (!/^\d{2}:\d{2}$/.test(start) || !/^\d{2}:\d{2}$/.test(end)) {
      throw new Error('Hours must use HH:MM');
    }
    days[i] = {
      enabled: Boolean(src.enabled),
      start,
      end,
    };
  }
  db.availability = { timezone: TIMEZONE, days };
  writeDb(db);
  return db.availability;
}

export function createBooking(input) {
  const db = readDb();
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
    notes: input.notes,
    status: 'confirmed',
    timezone: TIMEZONE,
    createdAt: new Date().toISOString(),
    canceledAt: null,
  };
  db.bookings.push(booking);
  writeDb(db);
  return booking;
}

export function cancelBooking(id) {
  const db = readDb();
  const booking = db.bookings.find((item) => item.id === id);
  if (!booking) return null;
  if (booking.status === 'canceled') return booking;
  booking.status = 'canceled';
  booking.canceledAt = new Date().toISOString();
  writeDb(db);
  return booking;
}

export function resetForTests(snapshot) {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(DATA_FILE, JSON.stringify(snapshot ?? seed(), null, 2));
}
