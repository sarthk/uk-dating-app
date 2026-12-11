import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { runMigrations } from '../../src/database/migrate.js';

// Database tests need a Postgres server with PostGIS. Set DATABASE_URL to run them (CI does).
export const adminUrl = process.env.DATABASE_URL;

export interface TestDatabase {
  url: string;
  client: pg.Client;
  drop(): Promise<void>;
}

export function urlForDatabase(name: string): string {
  const url = new URL(adminUrl as string);
  url.pathname = `/${name}`;
  return url.toString();
}

// Creates a throwaway database with every migration applied.
export async function createTestDatabase(): Promise<TestDatabase> {
  const name = `ukdating_test_${randomBytes(4).toString('hex')}`;
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${name}`);
  await runMigrations(urlForDatabase(name), 'up');

  const client = new pg.Client({ connectionString: urlForDatabase(name) });
  await client.connect();

  return {
    url: urlForDatabase(name),
    client,
    drop: async () => {
      await client.end();
      await waitForNoBackends(admin, name);
      await admin.query(`DROP DATABASE ${name} WITH (FORCE)`);
      await admin.end();
    },
  };
}

// pg.Pool#end() can resolve while a socket is still closing. Forcing the drop at that moment
// kills the connection after the pool has removed its error listener, and Vitest fails the run
// with an unhandled 57P01. So wait (up to 2 seconds) for the backends to leave first.
export async function waitForNoBackends(admin: pg.Client, name: string): Promise<void> {
  for (let i = 0; i < 40; i++) {
    const { rows } = await admin.query<{ n: string }>(
      'SELECT count(*) AS n FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()',
      [name],
    );
    if (Number((rows[0] as { n: string }).n) === 0) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

export async function insertUser(client: pg.Client, phoneHash: string): Promise<string> {
  const { rows } = await client.query<{ id: string }>(
    "INSERT INTO users (phone_hash, dob) VALUES ($1, '1995-05-05') RETURNING id",
    [phoneHash],
  );
  return (rows[0] as { id: string }).id;
}
