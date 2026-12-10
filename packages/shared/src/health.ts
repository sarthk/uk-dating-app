export type ServiceName = 'api' | 'admin';

export interface HealthStatus {
  status: 'ok';
  service: ServiceName;
  timestamp: string;
}

export function buildHealthStatus(service: ServiceName, now: Date = new Date()): HealthStatus {
  return { status: 'ok', service, timestamp: now.toISOString() };
}
