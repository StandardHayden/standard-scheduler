export const TIMEZONE = 'America/Chicago';

const WEEKDAY_INDEX = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

/**
 * @param {Date} [date]
 * @returns {{ year: number, month: number, day: number, hour: number, minute: number, second: number, weekday: number, ymd: string, hm: string }}
 */
export function zonedParts(date = new Date(), timeZone = TIMEZONE) {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
    weekday: 'short',
  });
  const bag = {};
  for (const part of fmt.formatToParts(date)) {
    if (part.type !== 'literal') bag[part.type] = part.value;
  }
  const year = Number(bag.year);
  const month = Number(bag.month);
  const day = Number(bag.day);
  const hour = Number(bag.hour);
  const minute = Number(bag.minute);
  const second = Number(bag.second);
  return {
    year,
    month,
    day,
    hour,
    minute,
    second,
    weekday: WEEKDAY_INDEX[bag.weekday],
    ymd: `${year}-${pad(month)}-${pad(day)}`,
    hm: `${pad(hour)}:${pad(minute)}`,
  };
}

export function pad(n) {
  return String(n).padStart(2, '0');
}

/**
 * Convert a Chicago local date + time to a UTC Date.
 * Iteratively corrects the offset so DST transitions stay accurate.
 * @param {string} ymd YYYY-MM-DD
 * @param {string} hm HH:MM
 * @param {string} [timeZone]
 * @returns {Date}
 */
export function zonedLocalToUtc(ymd, hm, timeZone = TIMEZONE) {
  const [year, month, day] = ymd.split('-').map(Number);
  const [hour, minute] = hm.split(':').map(Number);
  let utcMs = Date.UTC(year, month - 1, day, hour, minute, 0);
  for (let i = 0; i < 4; i += 1) {
    const parts = zonedParts(new Date(utcMs), timeZone);
    const shown = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, 0);
    const wanted = Date.UTC(year, month - 1, day, hour, minute, 0);
    const delta = wanted - shown;
    if (delta === 0) break;
    utcMs += delta;
  }
  return new Date(utcMs);
}

export function formatChicago(iso, options = {}) {
  const date = typeof iso === 'string' ? new Date(iso) : iso;
  return new Intl.DateTimeFormat('en-US', {
    timeZone: TIMEZONE,
    weekday: options.weekday,
    year: options.year ?? 'numeric',
    month: options.month ?? 'short',
    day: options.day ?? 'numeric',
    hour: options.hour ?? 'numeric',
    minute: options.minute ?? '2-digit',
    hour12: true,
  }).format(date);
}

export function formatChicagoDate(ymd) {
  const date = zonedLocalToUtc(ymd, '12:00');
  return new Intl.DateTimeFormat('en-US', {
    timeZone: TIMEZONE,
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  }).format(date);
}

export function formatChicagoTime(iso) {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: TIMEZONE,
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(new Date(iso));
}

export function todayYmd(now = new Date()) {
  return zonedParts(now).ymd;
}

export function addDaysYmd(ymd, days) {
  const date = zonedLocalToUtc(ymd, '12:00');
  date.setUTCDate(date.getUTCDate() + days);
  return zonedParts(date).ymd;
}

export function monthGrid(year, month) {
  const first = `${year}-${pad(month)}-01`;
  const firstWeekday = zonedParts(zonedLocalToUtc(first, '12:00')).weekday;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const cells = [];
  for (let i = 0; i < firstWeekday; i += 1) cells.push(null);
  for (let day = 1; day <= daysInMonth; day += 1) {
    cells.push(`${year}-${pad(month)}-${pad(day)}`);
  }
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

export function parseMonthParam(value, now = new Date()) {
  const today = zonedParts(now);
  if (typeof value === 'string' && /^\d{4}-\d{2}$/.test(value)) {
    const [year, month] = value.split('-').map(Number);
    if (month >= 1 && month <= 12) return { year, month };
  }
  return { year: today.year, month: today.month };
}

export function shiftMonth(year, month, delta) {
  const date = new Date(Date.UTC(year, month - 1 + delta, 1));
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1 };
}

export function monthLabel(year, month) {
  const ymd = `${year}-${pad(month)}-01`;
  return new Intl.DateTimeFormat('en-US', {
    timeZone: TIMEZONE,
    month: 'long',
    year: 'numeric',
  }).format(zonedLocalToUtc(ymd, '12:00'));
}
