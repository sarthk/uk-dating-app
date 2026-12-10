// Usage: tsx scripts/db.ts <migrate | rollback | seed>   (reads DATABASE_URL)
import pg from 'pg';
import { runMigrations } from '../src/database/migrate.js';
import { seedDatabase } from '../src/database/seed.js';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error('Set DATABASE_URL first (see .env.example).');
}

const command = process.argv[2];

if (command === 'migrate') {
  await runMigrations(databaseUrl, 'up');
  process.stdout.write('Migrations applied.\n');
} else if (command === 'rollback') {
  await runMigrations(databaseUrl, 'down');
  process.stdout.write('Last migration rolled back.\n');
} else if (command === 'seed') {
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    const count = await seedDatabase(client);
    process.stdout.write(`Seeded ${count} fake Leeds users.\n`);
  } finally {
    await client.end();
  }
} else {
  throw new Error('Unknown command. Use: migrate, rollback or seed.');
}
