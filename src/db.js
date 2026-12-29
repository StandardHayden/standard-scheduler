import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import pg from 'pg';
import { postgresConfig } from './pg-config.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');

const databaseUrl = process.env.DATABASE_URL?.trim() ?? '';
const production = process.env.NODE_ENV === 'production';
const cache = globalThis;

function pool() {
  if (!cache.dbPool) {
    const config = postgresConfig(databaseUrl);
    cache.dbPool = new pg.Pool({ ...config, max: 5 });
  }
  return cache.dbPool;
}

async function getLocal() {
  cache.dbLocal ??= startLocal().catch((error) => {
    cache.dbLocal = undefined;
    throw error;
  });
  return cache.dbLocal;
}

export async function sql(text, params = []) {
  if (databaseUrl !== '') {
    return (await pool().query(text, params)).rows;
  }
  if (production) {
    throw new Error('DATABASE_URL is required in production');
  }
  return (await (await getLocal()).query(text, params)).rows;
}

export async function withBookingLock(fn) {
  if (databaseUrl !== '') {
    const client = await pool().connect();
    try {
      await client.query('begin');
      await client.query('select pg_advisory_xact_lock(8142291)');
      const result = await fn(async (text, params = []) => (await client.query(text, params)).rows);
      await client.query('commit');
      return result;
    } catch (error) {
      await client.query('rollback').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }
  if (production) {
    throw new Error('DATABASE_URL is required in production');
  }
  const db = await getLocal();
  return db.transaction(async (tx) => {
    await tx.query('select pg_advisory_xact_lock(8142291)');
    return fn(async (text, params = []) => (await tx.query(text, params)).rows);
  });
}

export async function migrateDatabase() {
  const files = (await readdir(path.join(ROOT, 'migrations')).catch(() => []))
    .filter((file) => file.endsWith('.sql'))
    .sort();
  if (databaseUrl === '') {
    if (production) throw new Error('DATABASE_URL is required in production');
    await getLocal();
    return;
  }

  const client = await pool().connect();
  try {
    await client.query("set lock_timeout = '60s'");
    await client.query('select pg_advisory_lock(7272741)');
    await client.query(
      'create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())',
    );
    const done = new Set((await client.query('select name from schema_migrations')).rows.map((row) => row.name));
    for (const file of files.filter((name) => !done.has(name))) {
      await client.query('begin');
      try {
        await client.query(await readFile(path.join(ROOT, 'migrations', file), 'utf8'));
        await client.query('insert into schema_migrations (name) values ($1)', [file]);
        await client.query('commit');
        console.log(`migrate: applied ${file}`);
      } catch (error) {
        await client.query('rollback');
        throw error;
      }
    }
  } finally {
    await client.query('select pg_advisory_unlock(7272741)').catch(() => undefined);
    client.release();
  }
}

async function startLocal() {
  const db = new PGlite(path.join(ROOT, '.pglite'));
  try {
    await db.exec('create table if not exists schema_migrations (name text primary key)');
    const done = new Set(
      (await db.query('select name from schema_migrations')).rows.map((row) => row.name),
    );
    const files = (await readdir(path.join(ROOT, 'migrations')).catch(() => []))
      .filter((file) => file.endsWith('.sql'))
      .sort();
    for (const file of files.filter((name) => !done.has(name))) {
      const migration = await readFile(path.join(ROOT, 'migrations', file), 'utf8');
      await db.transaction(async (tx) => {
        await tx.exec(migration);
        await tx.query('insert into schema_migrations (name) values ($1)', [file]);
      });
    }
    return db;
  } catch (error) {
    await db.close().catch(() => undefined);
    throw error;
  }
}
