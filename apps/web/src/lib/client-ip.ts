import 'server-only';

import { headers } from 'next/headers';

import { getContainer } from '../container';
import type { IpGuardDecision, IpGuardGroup } from './ip-guard';
import { rateLimitKey } from './rate-limit';

/**
 * El IP de quien envía. Nginx, en el mismo servidor, es el único proxy: agrega el IP real al
 * final de `X-Forwarded-For`, así que lo que vino antes lo pudo escribir cualquiera.
 */
async function clientIp(): Promise<string> {
  const list = await headers();
  return list.get('x-forwarded-for')?.split(',').at(-1)?.trim() ?? list.get('x-real-ip') ?? '';
}

/** La clave de los límites por IP: el IPv4 o el /64 del IPv6 (ver `rateLimitKey`). */
export async function clientRateKey(): Promise<string> {
  return rateLimitKey(await clientIp());
}

/** Cuenta el pedido en su grupo del guard de IP (ADR 0063): pasar el tope bloquea al IP. */
export async function hitIpGuard(group: IpGuardGroup): Promise<IpGuardDecision> {
  return getContainer().ipGuard.hit(await headers(), group);
}

/** Si el IP de quien envía está bloqueado, sin contar el pedido. */
export async function checkIpGuard(): Promise<IpGuardDecision> {
  return getContainer().ipGuard.check(await headers());
}
