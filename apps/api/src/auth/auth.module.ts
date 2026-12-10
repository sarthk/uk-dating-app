import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { DatabaseService } from '../database/database.service.js';
import {
  CLIENT_RATE_LIMITER,
  ClientRateLimitGuard,
} from '../common/rate-limit/client-rate-limit.guard.js';
import { FixedWindowLimiter } from '../common/rate-limit/fixed-window-limiter.js';
import {
  AGE_ASSURANCE_PROVIDER,
  createAgeAssuranceProvider,
  type AgeAssuranceProvider,
} from './age-assurance/age-assurance-provider.js';
import { AuthController } from './auth.controller.js';
import { AuthRecordRetention, AuthRecordRetentionScheduler } from './auth-record-retention.js';
import { readAuthRateLimitConfig } from './auth-rate-limit-config.js';
import { AuthHasher } from './auth-hasher.js';
import { MemberAuthGuard } from './member-auth.guard.js';
import { MemberLookup } from './member-lookup.js';
import { OtpService } from './otp.service.js';
import { SessionTokens } from './session-tokens.js';
import { SignupAuthGuard } from './signup-auth.guard.js';
import { SignupService } from './signup.service.js';
import { readUnder18LockoutDays } from './under-18-lockout-config.js';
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
      provide: AGE_ASSURANCE_PROVIDER,
      useFactory: () => createAgeAssuranceProvider(process.env.NODE_ENV),
    },
    {
      provide: SignupService,
      inject: [DatabaseService, AGE_ASSURANCE_PROVIDER],
      useFactory: (database: DatabaseService, ageAssurance: AgeAssuranceProvider) =>
        new SignupService(database.pool, ageAssurance, readUnder18LockoutDays(process.env)),
    },
    SignupAuthGuard,
    {
      provide: AuthRecordRetention,
      inject: [DatabaseService],
      useFactory: (database: DatabaseService) => new AuthRecordRetention(database.pool),
    },
    {
      provide: AuthRecordRetentionScheduler,
      inject: [AuthRecordRetention],
      useFactory: (retention: AuthRecordRetention) =>
        new AuthRecordRetentionScheduler(retention, process.env.NODE_ENV !== 'test'),
    },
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
    {
      provide: CLIENT_RATE_LIMITER,
      useFactory: () => {
        const { limit, windowSeconds } = readAuthRateLimitConfig(process.env);
        return new FixedWindowLimiter(limit, windowSeconds * 1000);
      },
    },
    ClientRateLimitGuard,
    MemberAuthGuard,
  ],
  exports: [MemberAuthGuard, SessionTokens, MemberLookup],
})
export class AuthModule {}
