import { ipBlockedResponse, type RequestIpGuard } from '../../lib/ip-guard';

// La API de auth (`/api/auth/*`) es anónima: pasa por el guard de IP antes que Better Auth
// (ADR 0063). El ingreso y cada paso del segundo factor cuentan en el grupo `login`; el resto de
// los pedidos solo se rechaza si el IP ya está bloqueado.

const AUTH_PREFIX = '/api/auth';

/** El ingreso: la contraseña y cada forma de verificar o pedir el segundo factor. */
const LOGIN_PATHS: ReadonlySet<string> = new Set([
  '/sign-in/email',
  '/two-factor/verify-totp',
  '/two-factor/verify-otp',
  '/two-factor/verify-backup-code',
  '/two-factor/send-otp',
]);

export function isLoginRequest(request: Request): boolean {
  if (request.method !== 'POST') return false;
  const { pathname } = new URL(request.url);
  if (!pathname.startsWith(AUTH_PREFIX)) return false;
  return LOGIN_PATHS.has(pathname.slice(AUTH_PREFIX.length).replace(/\/+$/, ''));
}

export async function guardAuthRequest(
  request: Request,
  deps: {
    readonly guard: RequestIpGuard;
    readonly handle: (request: Request) => Promise<Response>;
  },
): Promise<Response> {
  const decision = isLoginRequest(request)
    ? deps.guard.hit(request.headers, 'login')
    : deps.guard.check(request.headers);
  if (!decision.allowed) return ipBlockedResponse(decision.retryAfterSeconds);
  return deps.handle(request);
}
