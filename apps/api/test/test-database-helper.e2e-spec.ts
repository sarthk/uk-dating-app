import pg from 'pg';
import { describe, expect, it } from 'vitest';
import { adminUrl, urlForDatabase, waitForNoBackends } from './helpers/test-database.js';

describe.skipIf(!adminUrl)('waitForNoBackends', () => {
  it('waits until the last connection to the database has closed', async () => {
    const name = `ukdating_test_wait_${Date.now()}`;
    const admin = new pg.Client({ connectionString: adminUrl });
    await admin.connect();
    await admin.query(`CREATE DATABASE ${name}`);
    const client = new pg.Client({ connectionString: urlForDatabase(name) });
    await client.connect();

    const closedAt = { time: 0 };
    setTimeout(() => {
      closedAt.time = Date.now();
      void client.end();
    }, 300);

    await waitForNoBackends(admin, name);
    const resolvedAt = Date.now();
    await admin.query(`DROP DATABASE ${name}`);
    await admin.end();

    expect(closedAt.time).toBeGreaterThan(0);
    expect(resolvedAt).toBeGreaterThanOrEqual(closedAt.time);
  });
});
