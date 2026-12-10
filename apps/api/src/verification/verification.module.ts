import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { DatabaseModule } from '../database/database.module.js';
import { DatabaseService } from '../database/database.service.js';
import { VerificationController } from './verification.controller.js';
import {
  createVerificationProvider,
  VERIFICATION_PROVIDER,
  type VerificationProvider,
} from './verification-provider.js';
import { VerificationService } from './verification.service.js';

@Module({
  imports: [AuthModule, DatabaseModule],
  controllers: [VerificationController],
  providers: [
    {
      provide: VERIFICATION_PROVIDER,
      useFactory: () => createVerificationProvider(process.env.NODE_ENV),
    },
    {
      provide: VerificationService,
      inject: [DatabaseService, VERIFICATION_PROVIDER],
      useFactory: (database: DatabaseService, provider: VerificationProvider) =>
        new VerificationService(database.pool, provider),
    },
  ],
})
export class VerificationModule {}
