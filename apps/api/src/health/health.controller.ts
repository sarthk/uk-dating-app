import { Controller, Get } from '@nestjs/common';
import { buildHealthStatus, type HealthStatus } from '@uk-dating-app/shared';

@Controller('health')
export class HealthController {
  @Get()
  check(): HealthStatus {
    return buildHealthStatus('api');
  }
}
