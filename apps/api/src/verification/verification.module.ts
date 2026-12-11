import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { EnvFieldKeyProvider, type FieldKeyProvider } from '../crypto/field-encryption.js';
import { ConsentModule } from '../consent/consent.module.js';
import { ConsentService } from '../consent/consent.service.js';
import { DatabaseModule } from '../database/database.module.js';
import { DatabaseService } from '../database/database.service.js';
import { VendorSecret } from './vendor-secret.js';
import { VendorSecretGuard } from './vendor-secret.guard.js';
import { VerificationController } from './verification.controller.js';
import { VerificationResultController } from './verification-result.controller.js';
import {
  createVerificationProvider,
  VERIFICATION_PROVIDER,
  type VerificationProvider,
} from './verification-provider.js';
import { VerificationService } from './verification.service.js';

const FIELD_KEY_PROVIDER = Symbol('FIELD_KEY_PROVIDER');

@Module({
  imports: [AuthModule, ConsentModule, DatabaseModule],
  controllers: [VerificationController, VerificationResultController],
  providers: [
    VendorSecretGuard,
    {
      provide: VendorSecret,
      useFactory: () => new VendorSecret(process.env.VERIFICATION_VENDOR_SECRET),
    },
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
      inject: [DatabaseService, VERIFICATION_PROVIDER, FIELD_KEY_PROVIDER, ConsentService],
      useFactory: (
        database: DatabaseService,
        provider: VerificationProvider,
        keys: FieldKeyProvider,
        consent: ConsentService,
      ) => new VerificationService(database.pool, provider, keys, consent),
    },
  ],
})
export class VerificationModule {}
