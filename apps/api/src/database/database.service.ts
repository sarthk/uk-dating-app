import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import pg from 'pg';

// One connection pool for the API. It connects lazily, so creating it needs no database.
@Injectable()
export class DatabaseService implements OnModuleDestroy {
  readonly pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }
}
