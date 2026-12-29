import { migrateDatabase } from '../src/db.js';

if (!process.env.DATABASE_URL?.trim()) {
  console.log('migrate: nothing to do');
  process.exit(0);
}

await migrateDatabase();
