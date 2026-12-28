import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { sql } from './db.js';

const COOKIE = 'ss_session';
const MAX_AGE_SEC = 60 * 60 * 12;

async function staffPassword() {
  const fromEnv = process.env.STAFF_PASSWORD?.trim() || '';
  if (fromEnv) return fromEnv;
  const published = (process.env.CURSOR_APP_ID?.trim() ?? '') !== '';
  if (published) return '';
  const rows = await sql('select value from app_secrets where name = $1', ['local_staff_password']);
  if (rows[0]?.value) return rows[0].value;
  const value = randomBytes(18).toString('base64url');
  await sql(
    `insert into app_secrets (name, value) values ($1, $2)
     on conflict (name) do nothing`,
    ['local_staff_password', value],
  );
  const again = await sql('select value from app_secrets where name = $1', ['local_staff_password']);
  return String(again[0].value || '').trim();
}

export async function staffPasswordConfigured() {
  return (await staffPassword()) !== '';
}

async function sessionSecret() {
  const rows = await sql('select value from app_secrets where name = $1', ['session_secret']);
  if (rows[0]?.value) return rows[0].value;
  const value = randomBytes(32).toString('hex');
  await sql(
    `insert into app_secrets (name, value) values ($1, $2)
     on conflict (name) do nothing`,
    ['session_secret', value],
  );
  const again = await sql('select value from app_secrets where name = $1', ['session_secret']);
  return again[0].value;
}

function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
  }
  return out;
}

function sign(payload, secret) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const mac = createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${mac}`;
}

function unsign(token, secret) {
  const [body, mac] = String(token || '').split('.');
  if (!body || !mac) return null;
  const expected = createHmac('sha256', secret).update(body).digest('base64url');
  const a = Buffer.from(mac);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    return JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

function cookieHeader(value, maxAge = MAX_AGE_SEC) {
  return `${COOKIE}=${encodeURIComponent(value)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}`;
}

export async function readSession(req) {
  const token = parseCookies(req.headers.cookie)[COOKIE];
  if (!token) return null;
  const payload = unsign(token, await sessionSecret());
  if (!payload || payload.role !== 'staff' || payload.exp < Date.now()) return null;
  return payload;
}

export async function createStaffSession(res) {
  const payload = {
    role: 'staff',
    csrf: randomBytes(24).toString('hex'),
    exp: Date.now() + MAX_AGE_SEC * 1000,
  };
  res.setHeader('Set-Cookie', cookieHeader(sign(payload, await sessionSecret())));
  return payload;
}

export function clearStaffSession(res) {
  res.setHeader('Set-Cookie', cookieHeader('', 0));
}

export async function passwordMatches(candidate) {
  const expected = await staffPassword();
  if (!expected) return false;
  const a = Buffer.from(String(candidate || '').trim());
  const b = Buffer.from(String(expected || '').trim());
  if (a.length !== b.length) {
    timingSafeEqual(b, b);
    return false;
  }
  return timingSafeEqual(a, b);
}

export function csrfOk(session, token) {
  if (!session?.csrf || !token) return false;
  const a = Buffer.from(String(token));
  const b = Buffer.from(session.csrf);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function requireStaff(req, res, next) {
  try {
    const session = await readSession(req);
    if (!session) {
      if (req.path.startsWith('/api/')) return res.status(401).json({ error: 'Staff sign-in required' });
      return res.redirect(`/staff/login?next=${encodeURIComponent(req.originalUrl || '/tech')}`);
    }
    req.staff = session;
    if (req.method === 'POST' && !csrfOk(session, req.body?.csrf)) {
      return res.status(403).send('Invalid CSRF token');
    }
    next();
  } catch (error) {
    next(error);
  }
}

export function csrfField(session) {
  return `<input type="hidden" name="csrf" value="${session?.csrf || ''}">`;
}

export async function issueLoginCsrf(res) {
  const csrf = randomBytes(24).toString('hex');
  const payload = { role: 'login', csrf, exp: Date.now() + 30 * 60 * 1000 };
  res.setHeader('Set-Cookie', `ss_login=${encodeURIComponent(sign(payload, await sessionSecret()))}; HttpOnly; SameSite=Lax; Path=/; Max-Age=1800`);
  return csrf;
}

export async function loginCsrfOk(req, token) {
  const raw = parseCookies(req.headers.cookie).ss_login;
  const payload = unsign(raw, await sessionSecret());
  if (!payload || payload.role !== 'login' || payload.exp < Date.now()) return false;
  return csrfOk(payload, token);
}
