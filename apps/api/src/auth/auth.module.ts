import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { DatabaseService } from '../database/database.service.js';
import { AuthController } from './auth.controller.js';
import { AuthHasher } from './auth-hasher.js';
import { MemberAuthGuard } from './member-auth.guard.js';
import { MemberLookup } from './member-lookup.js';
import { OtpService } from './otp.service.js';
import { SessionTokens } from './session-tokens.js';
import { createSmsProvider, SMS_PROVIDER, type SmsProvider } from './sms/sms-provider.js';

@Module({
  imports: [DatabaseModule],
  controllers: [AuthController],
  providers: [
    { provide: AuthHasher, useFactory: () => new AuthHasher(process.env.AUTH_HASH_KEY) },
    {
      provide: SessionTokens,
      useFactory: () => new SessionTokens(process.env.SESSION_JWT_KEY),
    },
    { provide: SMS_PROVIDER, useFactory: () => createSmsProvider(process.env.NODE_ENV) },
    {
      provide: OtpService,
      inject: [DatabaseService, AuthHasher, SMS_PROVIDER],
      useFactory: (database: DatabaseService, hasher: AuthHasher, sms: SmsProvider) =>
        new OtpService(database.pool, hasher, sms),
    },
    {
      provide: MemberLookup,
      inject: [DatabaseService],
      useFactory: (database: DatabaseService) => new MemberLookup(database.pool),
    },
    MemberAuthGuard,
  ],
  exports: [MemberAuthGuard, SessionTokens, MemberLookup],
})
export class AuthModule {}
