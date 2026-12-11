import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { ConsentModule } from '../consent/consent.module.js';
import { ConsentService } from '../consent/consent.service.js';
import { EnvFieldKeyProvider } from '../crypto/field-encryption.js';
import { DatabaseModule } from '../database/database.module.js';
import { DatabaseService } from '../database/database.service.js';
import { ProfileController } from './profile.controller.js';
import { ProfileService } from './profile.service.js';

@Module({
  imports: [AuthModule, ConsentModule, DatabaseModule],
  controllers: [ProfileController],
  providers: [
    {
      provide: ProfileService,
      inject: [DatabaseService, ConsentService],
      useFactory: (database: DatabaseService, consents: ConsentService) =>
        new ProfileService(
          database.pool,
          new EnvFieldKeyProvider(process.env.FIELD_ENCRYPTION_KEY, process.env.NODE_ENV),
          consents,
        ),
    },
  ],
})
export class ProfileModule {}
