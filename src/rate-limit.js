const WINDOW_MS = 15 * 60 * 1000;
const MAX_HITS = 8;
const hits = new Map();

function clientIp(req) {
  return String(req.socket.remoteAddress || 'unknown');
}

export function publicBookingRateLimit(req, res, next) {
  const ip = clientIp(req);
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter((stamp) => now - stamp < WINDOW_MS);
  if (recent.length >= MAX_HITS) {
    hits.set(ip, recent);
    return res.status(429).send('Too many booking attempts. Try again later.');
  }
  recent.push(now);
  hits.set(ip, recent);
  next();
}
