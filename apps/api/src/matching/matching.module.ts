import { Module, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { EnvFieldKeyProvider, type FieldKeyProvider } from '../crypto/field-encryption.js';
import { DatabaseModule } from '../database/database.module.js';
import { DatabaseService } from '../database/database.service.js';
import {
  createDailyBatchQueue,
  DAILY_BATCH_QUEUE,
  type DailyBatchQueue,
} from './daily-batch-queue.js';
import { DailyBatchService } from './daily-batch.service.js';
import { DailyMatchesService } from './daily-matches.service.js';
import { MatchesController } from './matches.controller.js';

const FIELD_KEY_PROVIDER = Symbol('FIELD_KEY_PROVIDER');

// Connects the daily job to the batch builder: each morning's run builds a batch for every
// verified member.
export class DailyBatchJob implements OnApplicationBootstrap, OnModuleDestroy {
  constructor(
    private readonly queue: DailyBatchQueue,
    private readonly service: DailyBatchService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.queue.start((batchDate) => this.service.buildAll(batchDate));
  }

  async onModuleDestroy(): Promise<void> {
    await this.queue.stop();
  }
}

@Module({
  imports: [AuthModule, DatabaseModule],
  controllers: [MatchesController],
  providers: [
    {
      provide: DailyMatchesService,
      inject: [DatabaseService],
      useFactory: (database: DatabaseService) => new DailyMatchesService(database.pool),
    },
    {
      provide: FIELD_KEY_PROVIDER,
      useFactory: () =>
        new EnvFieldKeyProvider(process.env.FIELD_ENCRYPTION_KEY, process.env.NODE_ENV),
    },
    { provide: DAILY_BATCH_QUEUE, useFactory: () => createDailyBatchQueue(process.env) },
    {
      provide: DailyBatchService,
      inject: [DatabaseService, FIELD_KEY_PROVIDER],
      useFactory: (database: DatabaseService, keys: FieldKeyProvider) =>
        new DailyBatchService(database.pool, keys),
    },
    {
      provide: DailyBatchJob,
      inject: [DAILY_BATCH_QUEUE, DailyBatchService],
      useFactory: (queue: DailyBatchQueue, service: DailyBatchService) =>
        new DailyBatchJob(queue, service),
    },
  ],
})
export class MatchingModule {}
