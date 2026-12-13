import { err, ok, type Actor, type Clock, type ForbiddenError, type Result } from '../../../shared';
import type { RemoteListingState } from '../../domain/listing';
import type { MercadoLibreListingCreated } from '../../domain/listing.events';
import { auditStatusChange, listingIdOf } from '../listing-support';
import type { PortalUnavailableError } from '../ports/portal-authorizer';
import type { PortalCredentialsMissingError } from '../ports/portal-connector';
import type { PortalsUnitOfWork } from '../ports/portals-transaction';

type ReadError = PortalUnavailableError | PortalCredentialsMissingError;

interface CreatedListingReader {
  /** Un único GET. Solo un estado explícito del aviso de esta cuenta puede confirmar el cierre. */
  createdState(
    externalAccountId: string,
    externalId: string,
  ): Promise<Result<RemoteListingState | undefined, ReadError>>;
}

type Observation = MercadoLibreListingCreated['payload'] & {
  readonly createdAt: Date;
  readonly delaySeconds: number;
};

/**
 * Respaldo de las notificaciones después del alta. A diferencia de la conciliación normal, no
 * corrige divergencias de pausa ni encola escrituras. Si el aviso cambió o el trabajo llegó
 * tarde, se descarta. La siguiente lectura y la conciliación habitual siguen independientes.
 */
export class ObserveCreatedListing {
  constructor(
    private readonly deps: {
      readonly uow: PortalsUnitOfWork;
      readonly reader: CreatedListingReader;
      readonly clock: Clock;
    },
  ) {}

  async execute(
    input: Observation,
    actor: Actor,
  ): Promise<Result<'skipped' | 'observed' | 'changed', ForbiddenError | ReadError>> {
    if (!actor.can('portals:sync')) return err({ type: 'Forbidden' });
    const id = listingIdOf(input.listingId);
    if (id === undefined) return ok('skipped');
    return this.deps.uow.run(async (tx) => {
      const listing = await tx.listings.lockById(id);
      if (!listing) return ok('skipped' as const);
      const before = listing.toSnapshot();
      const due = input.createdAt.getTime() + input.delaySeconds * 1000;
      const delay = this.deps.clock.now().getTime() - due;
      if (
        delay < 0 ||
        delay > 60_000 ||
        before.portal !== 'mercadolibre' ||
        before.externalId !== input.externalId ||
        before.publishedAt?.getTime() !== input.createdAt.getTime() ||
        before.intent !== 'active' ||
        (before.status !== 'processing' && before.status !== 'published') ||
        (before.lastSyncedAt !== undefined && before.lastSyncedAt.getTime() >= due)
      )
        return ok('skipped' as const);

      const account = await tx.accounts.get(before.portal);
      if (
        !account.canPublish ||
        account.needsReconnect ||
        account.toSnapshot().connection?.externalAccountId !== input.externalAccountId
      ) {
        return ok('skipped' as const);
      }

      const read = await this.deps.reader.createdState(input.externalAccountId, input.externalId);
      if (read.isErr()) return err(read.error);
      const remote = read.value;
      // No aplicar estados que requieran moderación o puedan reactivar una pausa. No se
      // publican eventos desde esta observación, aun si cambia la lógica de conciliación.
      if (!remote || (remote.state !== 'active' && remote.state !== 'closed')) {
        return ok('observed' as const);
      }
      if (!listing.reconcile(remote, this.deps.clock.now())) return ok('observed' as const);
      await tx.listings.save(listing, actor.id);
      await auditStatusChange(tx, actor, listing, before.status, { lastError: before.lastError });
      return ok('changed' as const);
    });
  }
}
