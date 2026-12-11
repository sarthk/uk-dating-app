import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { DatabaseModule } from '../database/database.module.js';
import { DatabaseService } from '../database/database.service.js';
import { ConsentController } from './consent.controller.js';
import { ConsentService } from './consent.service.js';

@Module({
  imports: [AuthModule, DatabaseModule],
  controllers: [ConsentController],
  providers: [
    {
      provide: ConsentService,
      inject: [DatabaseService],
      useFactory: (database: DatabaseService) => new ConsentService(database.pool),
    },
  ],
  exports: [ConsentService],
})
export class ConsentModule {}
