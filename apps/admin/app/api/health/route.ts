import { buildHealthStatus } from '@uk-dating-app/shared';

export const dynamic = 'force-dynamic';

export function GET(): Response {
  return Response.json(buildHealthStatus('admin'));
}
