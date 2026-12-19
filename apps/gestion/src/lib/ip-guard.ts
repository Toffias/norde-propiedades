// Límite por IP y bloqueo de los endpoints anónimos (ADR 0063). Lo arma `container.ts` con la
// configuración del entorno y el IP del request; acá solo se decide qué responder.

export type IpGuardGroup = 'login' | 'account' | 'token' | 'forms';

export type IpGuardDecision =
  { readonly allowed: true } | { readonly allowed: false; readonly retryAfterSeconds: number };

/** Lo que el container expone del guard: el IP ya resuelto desde los headers del request. */
export interface RequestIpGuard {
  /** Cuenta el pedido en su grupo; pasar el tope bloquea al IP. */
  hit(headers: Headers, group: IpGuardGroup): IpGuardDecision;
  /** Solo si el IP está bloqueado, sin contar el pedido. */
  check(headers: Headers): IpGuardDecision;
}

/** El código del 403 de un IP bloqueado, igual que los códigos de error de Better Auth. */
export const IP_BLOCKED_CODE = 'IP_BLOCKED';

export const IP_BLOCKED_MESSAGE =
  'Hubo demasiados intentos desde tu conexión. Probá de nuevo más tarde.';

/** El 403 de un IP bloqueado, con cuánto falta en `Retry-After`. */
export function ipBlockedResponse(retryAfterSeconds: number): Response {
  return Response.json(
    { code: IP_BLOCKED_CODE, message: IP_BLOCKED_MESSAGE },
    { status: 403, headers: { 'retry-after': String(retryAfterSeconds) } },
  );
}
