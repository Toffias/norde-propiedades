import {
  auditAction,
  err,
  ok,
  parseId,
  type Actor,
  type Clock,
  type ForbiddenError,
  type IdGenerator,
  type Result,
} from '../../../shared';
import { RequestPublicationInputSchema, type RequestPublicationInput } from '../../contracts';
import {
  Listing,
  type ListingNotClosedError,
  type ListingOperation,
  type ListingType,
} from '../../domain/listing';
import { PORTAL_CATALOG, portalPublishes, requestedPlan, type PortalId } from '../../domain/portal';
import {
  checkListingShape,
  checkPlanCredits,
  pricedOperations,
  type ListingPlanError,
  type PlanRequiredError,
} from '../listing-plan';
import { listingAuditTarget, listingAuditValue, lockExistingListing } from '../listing-support';
import type { PortalAccountDirectory } from '../ports/portal-account-directory';
import type { PortalNotConfiguredError, PortalUnavailableError } from '../ports/portal-authorizer';
import type { PortalListingCatalog, RemoteListing } from '../ports/portal-listing-catalog';
import type { ListingSourceReader } from '../ports/listing-source';
import type { PortalConnector } from '../ports/portal-connector';
import type { PortalsUnitOfWork } from '../ports/portals-transaction';
import { parseInput, type ValidationFailedError } from '../portals-input';

/** La cuenta del portal no está conectada o no está activa. */
export interface PortalNotEnabledError {
  readonly type: 'PortalNotEnabled';
  readonly portal: PortalId;
}

/** Esa cuenta publica emprendimientos, no propiedades sueltas. */
export interface PortalNotForPropertiesError {
  readonly type: 'PortalNotForProperties';
}

export interface ListingPropertyNotFoundError {
  readonly type: 'PropertyNotFound';
}

/** Una unidad se publica dentro de su emprendimiento, no como aviso suelto. */
export interface UnitPublishedWithDevelopmentError {
  readonly type: 'UnitPublishedWithDevelopment';
}

/** Solo se publica una propiedad disponible. */
export interface PropertyNotAvailableError {
  readonly type: 'PropertyNotAvailable';
}

export interface OperationNotOfferedError {
  readonly type: 'OperationNotOffered';
}

/** El portal exige un precio: sin precio o con "precio a consultar", no se publica. */
export interface PriceRequiredError {
  readonly type: 'PriceRequired';
}

/** Le faltan datos que el portal exige ("Falta la superficie cubierta"). */
export interface MissingListingDataError {
  readonly type: 'MissingListingData';
  readonly problems: readonly string[];
}

/** Ya hay un aviso de esa operación (o de la propiedad) en ese portal. */
export interface ListingAlreadyExistsError {
  readonly type: 'ListingAlreadyExists';
}

/** Un aviso online de la propiedad que no es de ninguna publicación de Norde. */
export interface ForeignListing {
  readonly remoteId: string;
  readonly title: string;
  readonly operation: ListingOperation | undefined;
  readonly listingType: ListingType | undefined;
  readonly plan: string | undefined;
  readonly permalink: string | undefined;
  readonly paused: boolean;
}

/**
 * El portal ya tiene online avisos de la propiedad, para esa operación, que publicó otro sistema
 * (Tokko) con su código como clave interna. No se publica solo: quien publica elige vincular uno o
 * publicar igual (`allowDuplicate`), que suma un aviso y gasta un crédito.
 */
export interface ListingAlreadyOnPortalError {
  readonly type: 'ListingAlreadyOnPortal';
  readonly listings: readonly ForeignListing[];
}

/**
 * No se pudieron leer los avisos online para revisar si ya está publicada: no es lo mismo que no
 * encontrar ninguno. Se puede reintentar o publicar igual (`allowDuplicate`).
 */
export interface ListingsCheckUnavailableError {
  readonly type: 'ListingsCheckUnavailable';
}

export type RequestPublicationError =
  | ForbiddenError
  | ValidationFailedError
  | PortalNotEnabledError
  | PortalNotForPropertiesError
  | ListingPropertyNotFoundError
  | UnitPublishedWithDevelopmentError
  | PropertyNotAvailableError
  | OperationNotOfferedError
  | PriceRequiredError
  | MissingListingDataError
  | PlanRequiredError
  | ListingPlanError
  | ListingAlreadyExistsError
  | ListingAlreadyOnPortalError
  | ListingsCheckUnavailableError
  | PortalNotConfiguredError
  | PortalUnavailableError
  | ListingNotClosedError;

/**
 * Publicar una propiedad en un portal, a pedido del equipo: una operación (MercadoLibre) o todas
 * las que tienen precio en un solo aviso, con el plan elegido (Zonaprop). Revisa lo que exige el
 * portal antes de pedirlo: el aviso lo crea después un job (`SyncListing`). Si ya estuvo publicada
 * y se dio de baja, vuelve a publicarla (un aviso nuevo).
 */
export class RequestPublication {
  constructor(
    private readonly deps: {
      readonly uow: PortalsUnitOfWork;
      readonly reader: ListingSourceReader;
      readonly connector: PortalConnector;
      readonly directory: PortalAccountDirectory;
      readonly catalog: Pick<PortalListingCatalog, 'onlineByReference'>;
      readonly ids: IdGenerator;
      readonly clock: Clock;
    },
  ) {}

  async execute(
    input: RequestPublicationInput,
    actor: Actor,
  ): Promise<Result<{ readonly listingId: string }, RequestPublicationError>> {
    if (!actor.can('portals:publish')) return err({ type: 'Forbidden' });
    const parsed = parseInput(RequestPublicationInputSchema, input);
    if (parsed.isErr()) return err(parsed.error);
    const { propertyId, portal, operation, listingType, allowDuplicate } = parsed.value;
    const plan = requestedPlan(portal, { plan: parsed.value.plan, listingType });
    if (!portalPublishes(portal, 'property')) {
      return err({ type: 'PortalNotForProperties' });
    }
    const shape = checkListingShape(portal, { operation, plan });
    if (shape.isErr()) return err(shape.error);

    const source = await this.deps.reader.read(propertyId);
    if (!source) return err({ type: 'PropertyNotFound' });
    if (source.developmentId !== undefined) return err({ type: 'UnitPublishedWithDevelopment' });
    if (source.availability !== 'active') return err({ type: 'PropertyNotAvailable' });
    if (operation !== undefined && !source.operations.some((o) => o.operation === operation)) {
      return err({ type: 'OperationNotOffered' });
    }
    if (pricedOperations(source, operation).length === 0) return err({ type: 'PriceRequired' });

    // El id se elige antes: el conector lo usa como código del aviso en algunos portales.
    const newId = parseId<'Listing'>(this.deps.ids.next());
    if (newId.isErr()) throw new Error('The id generator returned an invalid id');
    const problems = this.deps.connector.problems(portal, {
      kind: 'property',
      listingId: newId.value,
      source,
      operation,
      listingType,
      plan,
    });
    if (problems.length > 0) return err({ type: 'MissingListingData', problems });

    const account = await this.deps.uow.run((tx) => tx.accounts.get(portal));
    const connection = account.toSnapshot().connection;
    if (plan !== undefined) {
      if (!account.canPublish || connection === undefined) {
        return err({ type: 'PortalNotEnabled', portal });
      }
      const credits = await checkPlanCredits(this.deps.directory, {
        portal,
        externalAccountId: connection.externalAccountId,
        plan,
        publishes: 'property',
      });
      if (credits.isErr()) return err(credits.error);
    }
    const checked = connection !== undefined && PORTAL_CATALOG[portal].linksExisting;
    if (checked && !allowDuplicate) {
      const check = await checkOnlineListings(this.deps, {
        portal,
        externalAccountId: connection.externalAccountId,
        reference: source.code,
        operation,
      });
      if (check.isErr()) return err(check.error);
    }

    const now = this.deps.clock.now();
    return this.deps.uow.run(
      async (tx): Promise<Result<{ readonly listingId: string }, RequestPublicationError>> => {
        const account = await tx.accounts.get(portal);
        if (!account.canPublish) return err({ type: 'PortalNotEnabled', portal });

        const owner = { kind: 'property', id: propertyId } as const;
        const existing = await lockExistingListing(tx, portal, owner, operation);
        let listing: Listing;
        if (existing) {
          const republished = existing.republish({ listingType, plan }, now);
          if (republished.isErr()) return err({ type: 'ListingAlreadyExists' });
          listing = existing;
        } else {
          listing = Listing.request({
            id: newId.value,
            portal,
            owner,
            operation,
            listingType,
            plan,
            now,
          });
        }

        await tx.listings.save(listing, actor.id);
        await tx.events.publish(listing.pullEvents());
        await tx.audit.record(
          auditAction(actor, listingAuditTarget('portal_publish_requested', listing), {
            [`listings.${listing.id}`]: {
              before: null,
              // Publicar sin frenar por los avisos de otro sistema queda como decisión explícita.
              after: {
                ...listingAuditValue(listing),
                ...(checked && allowDuplicate ? { allowDuplicate: true } : {}),
              },
            },
          }),
        );
        return ok({ listingId: listing.id });
      },
    );
  }
}

/**
 * La misma revisión antes de publicar y de reintentar un alta fallida. Solo se puede recuperar un
 * intento identificado por el portal y que no esté vinculado a otra publicación.
 */
export async function checkOnlineListings(
  deps: {
    readonly uow: PortalsUnitOfWork;
    readonly catalog: Pick<PortalListingCatalog, 'onlineByReference'>;
  },
  input: Parameters<PortalListingCatalog['onlineByReference']>[0] & {
    readonly operation: ListingOperation | undefined;
  },
): Promise<
  Result<
    RemoteListing | undefined,
    ListingAlreadyOnPortalError | PortalNotConfiguredError | ListingsCheckUnavailableError
  >
> {
  const { operation, ...lookup } = input;
  const online = await deps.catalog.onlineByReference(lookup);
  if (online.isErr()) {
    return err(
      online.error.type === 'PortalUnavailable'
        ? { type: 'ListingsCheckUnavailable' }
        : online.error,
    );
  }
  const candidates = online.value.filter(
    (r) =>
      !r.isDevelopment &&
      (operation === undefined || r.operation === undefined || r.operation === operation),
  );
  if (candidates.length === 0) return ok(undefined);
  const codes = candidates.flatMap((r) => (r.code === undefined ? [] : [r.code]));
  const own = await deps.uow.run((tx) => tx.listings.findByExternalIds(input.portal, codes));
  const ownCodes = new Set(own.map((l) => l.toSnapshot().externalId));
  const unlinked = candidates.filter((r) => r.code === undefined || !ownCodes.has(r.code));
  if (input.retryListingId !== undefined) {
    const matches = candidates.filter((r) => r.matchesAttempt);
    if (matches.length > 0) {
      const [match] = matches;
      if (!match || matches.length !== 1 || !unlinked.includes(match))
        return err({ type: 'ListingsCheckUnavailable' });
      return ok(match);
    }
  }
  if (unlinked.length === 0) return ok(undefined);
  return err({
    type: 'ListingAlreadyOnPortal',
    listings: unlinked.map((r) => ({
      remoteId: r.remoteId,
      title: r.title,
      operation: r.operation,
      listingType: r.listingType,
      plan: r.plan,
      permalink: r.permalink,
      paused: r.paused,
    })),
  });
}
