import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { DatabaseService } from '../database/database.service.js';
import { AuthController } from './auth.controller.js';
import { AuthHasher } from './auth-hasher.js';
import { OtpService } from './otp.service.js';
import { SessionTokenService } from './session-token.service.js';
import { createSmsProvider, SMS_PROVIDER, type SmsProvider } from './sms/sms-provider.js';

@Module({
  imports: [DatabaseModule],
  controllers: [AuthController],
  providers: [
    { provide: AuthHasher, useFactory: () => new AuthHasher(process.env.AUTH_HASH_KEY) },
    {
      provide: SessionTokenService,
      useFactory: () => new SessionTokenService(process.env.JWT_SECRET),
    },
    { provide: SMS_PROVIDER, useFactory: () => createSmsProvider(process.env.NODE_ENV) },
    {
      provide: OtpService,
      inject: [DatabaseService, AuthHasher, SMS_PROVIDER],
      useFactory: (database: DatabaseService, hasher: AuthHasher, sms: SmsProvider) =>
        new OtpService(database.pool, hasher, sms),
    },
  ],
})
export class AuthModule {}
