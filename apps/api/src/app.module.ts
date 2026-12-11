import { Module } from '@nestjs/common';
import { AuthModule } from './auth/auth.module.js';
import { ConsentModule } from './consent/consent.module.js';
import { HealthController } from './health/health.controller.js';
import { PhotosModule } from './photos/photos.module.js';
import { PreferencesModule } from './preferences/preferences.module.js';
import { ProfileModule } from './profile/profile.module.js';
import { VerificationModule } from './verification/verification.module.js';

@Module({
  imports: [
    AuthModule,
    ConsentModule,
    PhotosModule,
    PreferencesModule,
    ProfileModule,
    VerificationModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
