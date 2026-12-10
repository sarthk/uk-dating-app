import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { EnvFieldKeyProvider, type FieldKeyProvider } from '../crypto/field-encryption.js';
import { DatabaseModule } from '../database/database.module.js';
import { DatabaseService } from '../database/database.service.js';
import { VerificationController } from './verification.controller.js';
import {
  createVerificationProvider,
  VERIFICATION_PROVIDER,
  type VerificationProvider,
} from './verification-provider.js';
import { VerificationService } from './verification.service.js';

const FIELD_KEY_PROVIDER = Symbol('FIELD_KEY_PROVIDER');

@Module({
  imports: [AuthModule, DatabaseModule],
  controllers: [VerificationController],
  providers: [
    {
      provide: VERIFICATION_PROVIDER,
      useFactory: () => createVerificationProvider(process.env.NODE_ENV),
    },
    {
      provide: FIELD_KEY_PROVIDER,
      useFactory: () =>
        new EnvFieldKeyProvider(process.env.FIELD_ENCRYPTION_KEY, process.env.NODE_ENV),
    },
    {
      provide: VerificationService,
      inject: [DatabaseService, VERIFICATION_PROVIDER, FIELD_KEY_PROVIDER],
      useFactory: (
        database: DatabaseService,
        provider: VerificationProvider,
        keys: FieldKeyProvider,
      ) => new VerificationService(database.pool, provider, keys),
    },
  ],
})
export class VerificationModule {}
