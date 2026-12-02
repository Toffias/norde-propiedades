import { z } from 'zod';

import type { Actor } from './actor';

/**
 * Lo que recibe la reacción de cada módulo a `identity.portfolio_reassignment_requested` (#248):
 * de quién a quién pasa la cartera y quién lo pidió (los cambios quedan a su nombre).
 */
export const PortfolioReassignmentInputSchema = z.object({
  reassignmentId: z.uuid(),
  fromUserId: z.uuid(),
  toUserId: z.uuid(),
  requestedBy: z.string().min(1),
});

export type PortfolioReassignmentInput = z.input<typeof PortfolioReassignmentInputSchema>;

/** Registros por transacción al pasar la cartera de un usuario a otro. */
export const PORTFOLIO_REASSIGNMENT_BATCH_SIZE = 100;

/**
 * Por qué un módulo no pudo pasar su parte: el usuario destino ya no está activo, o quien la pidió
 * ya no tiene acceso. Los mismos valores que la corrida de identity.
 */
export type PortfolioPartFailure = 'target_unavailable' | 'requester_unavailable';

/** El actor de quien pidió un proceso en segundo plano, con sus permisos de ahora. */
export interface RequesterActors {
  /** `undefined` si ya no existe o no está activo. */
  actorFor(userId: string): Promise<Actor | undefined>;
}
