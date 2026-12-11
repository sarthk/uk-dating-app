import { Module } from '@nestjs/common';
import { AuthModule } from './auth/auth.module.js';
import { HealthController } from './health/health.controller.js';
import { ProfileModule } from './profile/profile.module.js';
import { VerificationModule } from './verification/verification.module.js';

@Module({
  imports: [AuthModule, ProfileModule, VerificationModule],
  controllers: [HealthController],
})
export class AppModule {}
