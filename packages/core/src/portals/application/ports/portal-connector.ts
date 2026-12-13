import type { Result } from '../../../shared';
import type {
  AwaitingListingStatus,
  CreatedListingState,
  ListingOperation,
  ListingType,
} from '../../domain/listing';
import type { PortalAccountChangedError } from '../../domain/portal-account';
import type { ListingOwnerKind, PortalId } from '../../domain/portal';
import type { DevelopmentListingSource } from './development-listing-source';
import type { PortalUnavailableError } from './portal-authorizer';
import type { ListingSource } from './listing-source';

/** El portal rechazó el aviso: el motivo, en español, para mostrar en la publicación. */
export interface PortalRejectedError {
  readonly type: 'PortalRejected';
  readonly reason: string;
}

/** La cuenta no tiene credenciales o el portal las revocó: hay que volver a conectarla. */
export interface PortalCredentialsMissingError {
  readonly type: 'PortalCredentialsMissing';
}

export type PortalSyncError =
  PortalRejectedError | PortalUnavailableError | PortalCredentialsMissingError;

/** Lo que se manda al portal de una propiedad: la operación que se publica y el tipo de aviso. */
export interface PropertyListingContent {
  readonly kind: 'property';
  /** La publicación: los portales donde Norde elige el código del aviso (Zonaprop) lo usan. */
  readonly listingId: string;
  readonly source: ListingSource;
  /** Sin operación: el aviso lleva todas las operaciones con precio (Zonaprop). */
  readonly operation: ListingOperation | undefined;
  readonly listingType: ListingType;
  /** El plan del portal, si el portal lo pide (Zonaprop). */
  readonly plan: string | undefined;
}

/** Lo que se manda al portal de un emprendimiento: un aviso con todas sus unidades publicables. */
export interface DevelopmentListingContent {
  readonly kind: 'development';
  readonly listingId: string;
  readonly source: DevelopmentListingSource;
  readonly listingType: ListingType;
  readonly plan: string | undefined;
}

export type PortalListingContent = PropertyListingContent | DevelopmentListingContent;

/** HTTP y códigos del validador. Los valores enviados no forman parte del resultado. */
export interface MercadoLibreValidationOutcome {
  readonly httpStatus: number;
  readonly requestId: string | undefined;
  readonly errorCode: string | undefined;
  readonly messageCode: string | undefined;
  readonly causes: readonly {
    readonly code: string | undefined;
    readonly type: string | undefined;
    readonly references: readonly string[];
    readonly attributeIds: readonly string[];
  }[];
  readonly warnings: readonly string[];
}

export interface MercadoLibrePropertyValidation extends MercadoLibreValidationOutcome {
  readonly payload: {
    readonly categoryId: string;
    readonly officialStoreId: number | null;
    readonly listingTypeId: string;
    readonly pictureCount: number;
    readonly attributeCount: number;
    readonly descriptionLength: number;
  };
  readonly comparison?: MercadoLibreValidationOutcome & { readonly omittedAttribute: string };
}

/** Valida el alta de una propiedad sin crear ni actualizar ítems en MercadoLibre. */
export interface MercadoLibrePropertyValidator {
  validatePropertyCreate(
    content: PropertyListingContent,
    expectedSellerId: string,
    compareWithoutAttribute?: string,
  ): Promise<Result<MercadoLibrePropertyValidation, PortalSyncError | PortalAccountChangedError>>;
}

/**
 * Estado del aviso en el portal después de un cambio. `processing` y `payment_required`: se pidió
 * activarlo, pero el portal todavía lo procesa o espera un pago.
 */
export type PortalListingState = 'active' | 'paused' | 'closed' | AwaitingListingStatus;

/**
 * El aviso creado (o encontrado, si ya se había creado antes). Sin `state`, quedó activo; si no,
 * el portal todavía lo procesa o espera un pago, con el motivo para mostrar.
 */
export interface PortalCreatedListing {
  readonly externalId: string;
  readonly permalink: string | undefined;
  readonly state?: CreatedListingState;
  readonly reason?: string;
  /**
   * El aviso existe, pero el portal no confirmó todo su contenido (datos, descripción o fotos): un
   * envío falló o no se pudo comprobar. La próxima sincronización lo vuelve a mandar al mismo aviso.
   */
  readonly contentPending?: boolean;
}

/** Cómo quedó el aviso, y su link si el portal lo informa (Zonaprop lo da al mandar el aviso). */
export interface PortalListingUpdate {
  readonly state: PortalListingState;
  readonly permalink: string | undefined;
  /**
   * Por qué quedó pausado aunque se pidió activarlo (el portal lo está moderando o espera un pago)
   * o por qué está cerrado sin que Norde lo pidiera, para mostrarlo en la publicación.
   */
  readonly reason?: string;
}

/**
 * Conector de un portal. Traduce la publicación a su API: el core decide qué hacer (crear,
 * actualizar, pausar, cerrar) y el conector cómo.
 */
export interface PortalConnector {
  /**
   * Lo que le falta a la propiedad o al emprendimiento para este portal ("Falta la superficie
   * cubierta"), sin llamarlo. Vacío: se puede publicar.
   */
  problems(portal: PortalId, content: PortalListingContent): readonly string[];
  create(
    portal: PortalId,
    content: PortalListingContent,
  ): Promise<Result<PortalCreatedListing, PortalSyncError>>;
  /**
   * Lleva el aviso al estado pedido. `contentChanged` dice si hay que mandar el contenido; el
   * contenido va siempre, porque hay portales que lo piden para volver a ponerlo online (Zonaprop
   * no pausa: lo saca y lo vuelve a publicar). Si el portal ya lo había cerrado (vencido, dado de
   * baja allá), devuelve `closed`. `picturesChanged` dice si las fotos cambiaron desde el último
   * envío: si no, el portal que puede reusa las que ya tiene (MercadoLibre, por su ID).
   */
  update(
    portal: PortalId,
    externalId: string,
    change: {
      readonly content: PortalListingContent;
      readonly contentChanged: boolean;
      readonly picturesChanged: boolean;
      readonly state: 'active' | 'paused';
    },
  ): Promise<Result<PortalListingUpdate, PortalSyncError>>;
  /** Lo da de baja. `kind` dice si es el aviso de una propiedad o el de un emprendimiento. */
  close(
    portal: PortalId,
    externalId: string,
    kind: ListingOwnerKind,
  ): Promise<Result<void, PortalSyncError>>;
}
