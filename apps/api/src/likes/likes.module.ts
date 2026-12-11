import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { DatabaseModule } from '../database/database.module.js';
import { DatabaseService } from '../database/database.service.js';
import { readLikesDailyCap } from './likes-config.js';
import { LikesController } from './likes.controller.js';
import { LikesService } from './likes.service.js';

@Module({
  imports: [AuthModule, DatabaseModule],
  controllers: [LikesController],
  providers: [
    {
      provide: LikesService,
      inject: [DatabaseService],
      useFactory: (database: DatabaseService) =>
        new LikesService(database.pool, readLikesDailyCap(process.env)),
    },
  ],
})
export class LikesModule {}
