import { fileURLToPath } from 'node:url';
import { runner } from 'node-pg-migrate';

const migrationsDir = fileURLToPath(new URL('../../migrations', import.meta.url));

export async function runMigrations(
  databaseUrl: string,
  direction: 'up' | 'down',
  count: number = direction === 'up' ? Infinity : 1,
): Promise<void> {
  await runner({
    databaseUrl,
    dir: migrationsDir,
    direction,
    count,
    migrationsTable: 'pgmigrations',
    // Migration names only; nothing here ever touches personal data.
    log: () => undefined,
  });
}
