import { getContainer } from '../../../../container';
import { guardAuthRequest } from '../../../../features/identity/auth-request-guard';

// Endpoints de Better Auth: ingreso, segundo factor, salida y sesión. Pasan por acá (y no por
// Server Actions) para que apliquen el límite por IP (ADR 0063) y los hooks de auditoría.
// El container se arma en el request, no al importar el módulo: el build no tiene base.

function handle(request: Request): Promise<Response> {
  const container = getContainer();
  return guardAuthRequest(request, {
    guard: container.ipGuard,
    handle: container.handleAuthRequest,
  });
}

export function GET(request: Request): Promise<Response> {
  return handle(request);
}

export function POST(request: Request): Promise<Response> {
  return handle(request);
}
