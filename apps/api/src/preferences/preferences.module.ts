import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { DatabaseModule } from '../database/database.module.js';
import { DatabaseService } from '../database/database.service.js';
import { PreferencesController } from './preferences.controller.js';
import { PreferencesService } from './preferences.service.js';

@Module({
  imports: [AuthModule, DatabaseModule],
  controllers: [PreferencesController],
  providers: [
    {
      provide: PreferencesService,
      inject: [DatabaseService],
      useFactory: (database: DatabaseService) => new PreferencesService(database.pool),
    },
  ],
})
export class PreferencesModule {}
