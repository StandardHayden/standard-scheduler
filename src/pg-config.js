import fs from 'node:fs';

/**
 * Build a node-postgres config from DATABASE_URL.
 * DigitalOcean managed Postgres uses sslmode=require. Pass the cluster CA in
 * DATABASE_CA_CERT (PEM text) or DATABASE_CA_CERT_FILE when verify-full is required.
 * Local throwaway Postgres can omit SSL.
 */
export function postgresConfig(connectionString = process.env.DATABASE_URL) {
  const raw = String(connectionString || '').trim();
  if (!raw) return null;

  let url;
  try {
    url = new URL(raw);
  } catch {
    return { connectionString: raw };
  }

  const sslmode = (url.searchParams.get('sslmode') || '').toLowerCase();
  url.searchParams.delete('sslmode');
  const cleaned = url.toString();
  const wantsSsl =
    sslmode === 'require' ||
    sslmode === 'verify-ca' ||
    sslmode === 'verify-full' ||
    Boolean(process.env.DATABASE_CA_CERT?.trim() || process.env.DATABASE_CA_CERT_FILE?.trim());

  if (!wantsSsl) return { connectionString: cleaned };

  const ca = readCa();
  const verify = sslmode === 'verify-ca' || sslmode === 'verify-full' || Boolean(ca);
  return {
    connectionString: cleaned,
    ssl: ca ? { ca, rejectUnauthorized: true } : { rejectUnauthorized: verify && sslmode !== 'require' },
  };
}

function readCa() {
  const inline = process.env.DATABASE_CA_CERT?.trim();
  if (inline) return inline.replace(/\\n/g, '\n');
  const file = process.env.DATABASE_CA_CERT_FILE?.trim();
  if (file && fs.existsSync(file)) return fs.readFileSync(file, 'utf8');
  return '';
}
