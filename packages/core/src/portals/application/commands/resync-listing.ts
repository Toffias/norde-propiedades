import { err, ok, type Actor, type Clock, type ForbiddenError, type Result } from '../../../shared';
import { ListingIdInputSchema, type ListingIdInput } from '../../contracts';
import { listingIdOf, type ListingNotFoundError } from '../listing-support';
import type { ListingSourceReader } from '../ports/listing-source';
import type { PortalNotConfiguredError } from '../ports/portal-authorizer';
import type { PortalListingCatalog, RemoteListing } from '../ports/portal-listing-catalog';
import type { PortalsUnitOfWork } from '../ports/portals-transaction';
import { parseInput, type ValidationFailedError } from '../portals-input';
import {
  checkOnlineListings,
  type ListingAlreadyOnPortalError,
  type ListingsCheckUnavailableError,
  type PropertyNotAvailableError,
} from './request-publication';

export type ResyncListingError =
  | ForbiddenError
  | ValidationFailedError
  | ListingNotFoundError
  | PropertyNotAvailableError
  | PortalNotConfiguredError
  | ListingAlreadyOnPortalError
  | ListingsCheckUnavailableError;

/**
 * "Sincronizar" desde la ficha: vuelve a llevar la publicación al portal, por ejemplo después de
 * un error, y pide leer cómo quedó el aviso allá (si se cerró o se pausó desde el portal, es la
 * forma de enterarse sin esperar a la conciliación diaria). Un alta fallida sin ID vuelve a
 * pendiente únicamente ante este pedido explícito.
 */
export class ResyncListing {
  constructor(
    private readonly deps: {
      readonly uow: PortalsUnitOfWork;
      readonly clock: Clock;
      readonly reader: ListingSourceReader;
      readonly catalog: Pick<PortalListingCatalog, 'onlineByReference'>;
    },
  ) {}

  async execute(input: ListingIdInput, actor: Actor): Promise<Result<void, ResyncListingError>> {
    if (!actor.can('portals:publish')) return err({ type: 'Forbidden' });
    const parsed = parseInput(ListingIdInputSchema, input);
    if (parsed.isErr()) return err(parsed.error);
    const id = listingIdOf(parsed.value.listingId);
    if (id === undefined) return err({ type: 'ListingNotFound' });

    // No sostener el bloqueo de la publicación durante la lectura de la cuenta en ML.
    const previous = await this.deps.uow.run((tx) => tx.listings.findById(id));
    if (!previous) return err({ type: 'ListingNotFound' });
    const snapshot = previous.toSnapshot();
    let checkedAccount: string | undefined;
    let recovered: RemoteListing | undefined;
    if (
      previous.requiresCreationRetry &&
      snapshot.intent === 'active' &&
      snapshot.portal === 'mercadolibre' &&
      snapshot.owner.kind === 'property'
    ) {
      const account = await this.deps.uow.run((tx) => tx.accounts.get(snapshot.portal));
      checkedAccount = account.toSnapshot().connection?.externalAccountId;
      if (!account.canPublish || !checkedAccount) return err({ type: 'PortalNotConfigured' });
      const source = await this.deps.reader.read(snapshot.owner.id);
      if (source?.availability !== 'active') return err({ type: 'PropertyNotAvailable' });
      if (!source.code.trim()) return err({ type: 'ListingsCheckUnavailable' });
      const check = await checkOnlineListings(this.deps, {
        portal: snapshot.portal,
        externalAccountId: checkedAccount,
        reference: source.code,
        operation: snapshot.operation,
        retryListingId: id,
      });
      if (check.isErr()) return err(check.error);
      recovered = check.value;
    }

    return this.deps.uow.run(async (tx): Promise<Result<void, ResyncListingError>> => {
      const listing = await tx.listings.lockById(id);
      if (!listing) return err({ type: 'ListingNotFound' });
      if (
        listing.requiresCreationRetry &&
        listing.portal === 'mercadolibre' &&
        listing.toSnapshot().intent === 'active'
      ) {
        const account = await tx.accounts.get(listing.portal);
        if (
          !checkedAccount ||
          !account.canPublish ||
          account.toSnapshot().connection?.externalAccountId !== checkedAccount ||
          listing.toSnapshot().lastSyncedAt?.getTime() !== snapshot.lastSyncedAt?.getTime()
        ) {
          return err({ type: 'ListingsCheckUnavailable' });
        }
      } else if (checkedAccount !== undefined) {
        // Ya se procesó el intento, o la publicación cambió mientras se revisaba el catálogo.
        return ok(undefined);
      }
      const now = this.deps.clock.now();
      if (listing.retryCreation(now, recovered)) await tx.listings.save(listing, actor.id);
      listing.requestSync(now);
      listing.requestPortalCheck(now);
      await tx.events.publish(listing.pullEvents());
      return ok(undefined);
    });
  }
}
