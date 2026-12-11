import { Module } from '@nestjs/common';
import { AuthModule } from './auth/auth.module.js';
import { ConsentModule } from './consent/consent.module.js';
import { HealthController } from './health/health.controller.js';
import { VerificationModule } from './verification/verification.module.js';

@Module({
  imports: [AuthModule, ConsentModule, VerificationModule],
  controllers: [HealthController],
})
export class AppModule {}
