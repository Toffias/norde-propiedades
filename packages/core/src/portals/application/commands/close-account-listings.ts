import { err, ok, type Actor, type Clock, type ForbiddenError, type Result } from '../../../shared';
import { PortalInputSchema, type PortalInput } from '../../contracts';
import type { ListingId } from '../../domain/listing';
import type { PortalId } from '../../domain/portal';
import { auditStatusChange, SYNC_RECONNECT, SYNC_UNAVAILABLE } from '../listing-support';
import type { PortalConnector, PortalSyncError } from '../ports/portal-connector';
import type { PortalsUnitOfWork } from '../ports/portals-transaction';
import { parseInput, type ValidationFailedError } from '../portals-input';
import { disconnectAccount } from './disconnect-portal-account';

export type CloseAccountListingsError = ForbiddenError | ValidationFailedError;

/**
 * Cómo terminó: cuántos avisos se cerraron en el portal, cuántos rechazó el portal (quedan en
 * error, con el motivo), cuántos no se pudieron cerrar porque el portal no respondió (el job
 * reintenta) y si la cuenta quedó desconectada.
 */
export interface CloseAccountListingsOutcome {
  readonly closed: number;
  readonly failed: number;
  readonly retry: number;
  readonly disconnected: boolean;
}

/** Publicaciones por tanda: cada una se cierra en su transacción. */
const BATCH_SIZE = 50;
/** Tope de tandas por corrida: diez mil avisos vivos en un portal no son de una inmobiliaria. */
const MAX_BATCHES = 200;

type CloseResult = 'closed' | 'failed' | 'retry' | 'skipped';

function reasonOf(error: PortalSyncError): string {
  switch (error.type) {
    case 'PortalRejected':
      return error.reason;
    case 'PortalCredentialsMissing':
      return SYNC_RECONNECT;
    case 'PortalUnavailable':
      return SYNC_UNAVAILABLE;
  }
}

/**
 * El job que sigue a "Desconectar y cerrar los avisos": cierra en el portal cada aviso vivo de la
 * cuenta (publicado, pausado o con error) y, si los cerró todos, desconecta la cuenta. En Norde la
 * propiedad o el emprendimiento no cambian: solo su publicación queda dada de baja. Si el portal
 * rechaza alguno, la cuenta sigue conectada (y desactivada), para no dejar avisos sin dueño: el
 * motivo queda en la publicación y se puede volver a pedir. Se audita por quien lo corre
 * (`system:portal-sync`); el pedido ya quedó a nombre del usuario.
 */
export class CloseAccountListings {
  constructor(
    private readonly deps: {
      readonly uow: PortalsUnitOfWork;
      readonly connector: PortalConnector;
      readonly clock: Clock;
    },
  ) {}

  async execute(
    input: PortalInput,
    actor: Actor,
  ): Promise<Result<CloseAccountListingsOutcome, CloseAccountListingsError>> {
    if (!actor.can('portals:sync')) return err({ type: 'Forbidden' });
    const parsed = parseInput(PortalInputSchema, input);
    if (parsed.isErr()) return err(parsed.error);
    const { portal } = parsed.value;

    const account = await this.deps.uow.run((tx) => tx.accounts.get(portal));
    // Ya desconectada (un reintento después de terminar): no queda nada por hacer.
    if (!account.isConnected) return ok({ closed: 0, failed: 0, retry: 0, disconnected: false });

    const counts = { closed: 0, failed: 0, retry: 0 };
    let after: ListingId | undefined;
    for (let batch = 0; batch < MAX_BATCHES; batch += 1) {
      const listings = await this.deps.uow.run((tx) =>
        tx.listings.findLiveOnPortal(portal, { after, limit: BATCH_SIZE }),
      );
      for (const listing of listings) {
        const result = await this.#close(portal, listing.id, actor);
        if (result !== 'skipped') counts[result] += 1;
      }
      const last = listings.at(-1);
      if (last === undefined || listings.length < BATCH_SIZE) break;
      after = last.id;
    }

    if (counts.failed > 0 || counts.retry > 0) return ok({ ...counts, disconnected: false });
    const disconnected = await this.deps.uow.run(async (tx) =>
      disconnectAccount(tx, await tx.accounts.get(portal), actor),
    );
    return ok({ ...counts, disconnected: disconnected.isOk() });
  }

  /**
   * Cierra un aviso con la publicación bloqueada: una sincronización en curso termina antes. Si
   * el portal no respondió, no se toca la publicación (el reintento del job lo vuelve a intentar).
   */
  async #close(portal: PortalId, id: ListingId, actor: Actor): Promise<CloseResult> {
    return this.deps.uow.run(async (tx): Promise<CloseResult> => {
      const listing = await tx.listings.lockById(id);
      if (!listing || listing.isFinished) return 'skipped';
      const before = listing.toSnapshot();
      if (before.externalId === undefined) return 'skipped';

      const closed = await this.deps.connector.close(portal, before.externalId, before.owner.kind);
      const now = this.deps.clock.now();
      let result: CloseResult;
      if (closed.isOk()) {
        listing.recordClosed(now);
        result = 'closed';
      } else if (closed.error.type === 'PortalUnavailable') {
        return 'retry';
      } else {
        listing.recordFailure(reasonOf(closed.error), now);
        result = 'failed';
      }
      await tx.listings.save(listing, actor.id);
      await tx.events.publish(listing.pullEvents());
      await auditStatusChange(tx, actor, listing, before.status);
      return result;
    });
  }
}
