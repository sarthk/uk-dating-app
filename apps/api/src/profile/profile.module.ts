import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { DatabaseModule } from '../database/database.module.js';
import { DatabaseService } from '../database/database.service.js';
import { ProfileController } from './profile.controller.js';
import { ProfileService } from './profile.service.js';

@Module({
  imports: [AuthModule, DatabaseModule],
  controllers: [ProfileController],
  providers: [
    {
      provide: ProfileService,
      inject: [DatabaseService],
      useFactory: (database: DatabaseService) => new ProfileService(database.pool),
    },
  ],
})
export class ProfileModule {}
