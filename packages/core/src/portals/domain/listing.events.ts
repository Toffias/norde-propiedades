import type { DomainEvent } from '../../shared/domain/domain-event';

import type { ListingOwnerKind, PortalId } from './portal';

/** Hay que llevar la publicación al portal: lo hace un job, fuera del pedido del usuario. */
export type ListingSyncRequested = DomainEvent<
  'portals.listing_sync_requested',
  { readonly listingId: string; readonly ownerKind: ListingOwnerKind; readonly ownerId: string }
>;

/** El portal rechazó la publicación o no respondió: el motivo queda en la publicación. */
export type ListingSyncFailed = DomainEvent<
  'portals.listing_sync_failed',
  {
    readonly listingId: string;
    readonly ownerKind: ListingOwnerKind;
    readonly ownerId: string;
    readonly portal: PortalId;
    readonly reason: string;
  }
>;

/**
 * Hay que leer cómo quedó el aviso en el portal: el portal avisó que cambió, o el equipo pidió
 * sincronizar. Lo hace un job.
 */
export type ListingChangedOnPortal = DomainEvent<
  'portals.listing_changed_on_portal',
  { readonly listingId: string }
>;

/** Alta o republicación confirmada. Los trabajos diferidos comprueban el mismo aviso y cuenta. */
export type MercadoLibreListingCreated = DomainEvent<
  'portals.mercadolibre_listing_created',
  { readonly listingId: string; readonly externalAccountId: string; readonly externalId: string }
>;

export type ListingEvent = ListingSyncRequested | ListingSyncFailed | ListingChangedOnPortal;

/** El portal avisó que hay contactos nuevos: un job los trae a la bandeja. */
export type PortalLeadsArrived = DomainEvent<
  'portals.leads_arrived',
  { readonly portal: PortalId }
>;

/**
 * Se pidió desconectar la cuenta cerrando antes sus avisos en el portal: un job los cierra y, si
 * cierra todos, desconecta la cuenta.
 */
export type PortalAccountClosingRequested = DomainEvent<
  'portals.account_closing_requested',
  { readonly portal: PortalId }
>;
