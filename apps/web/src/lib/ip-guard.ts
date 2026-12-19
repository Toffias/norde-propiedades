// Límite por IP y bloqueo de los formularios públicos y del login del admin (ADR 0063). Lo arma
// `container.ts` con la configuración del entorno y el IP del request.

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

export const IP_BLOCKED_MESSAGE =
  'Recibimos demasiados pedidos desde tu conexión. Probá de nuevo más tarde o escribinos por WhatsApp.';
