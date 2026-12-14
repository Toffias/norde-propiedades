import type { PageSlice, Result } from '../../../shared';
import type { ListingOperation, ListingType } from '../../domain/listing';
import type { PortalId } from '../../domain/portal';
import type { PortalSyncError } from './portal-connector';
import type { PortalNotConfiguredError, PortalUnavailableError } from './portal-authorizer';

/** Un aviso que está online en el portal, publicado por Norde o por otro sistema (Tokko). */
export interface RemoteListing {
  /** El portal confirmó que el aviso es del intento consultado, aun si se perdió su respuesta. */
  readonly matchesAttempt?: boolean;
  /** El ID del aviso en el portal (en Zonaprop, `idAvisoNavplat`). */
  readonly remoteId: string;
  /** El código con que Norde ve el aviso, si ya tiene uno (`codigoAviso`). */
  readonly code: string | undefined;
  /** La clave interna con la que lo cargó la inmobiliaria (en Tokko, el código de referencia). */
  readonly reference: string | undefined;
  readonly title: string;
  /**
   * La operación del aviso, en los portales con un aviso por operación (en MercadoLibre, la de su
   * categoría). Sin operación: el aviso lleva todas (Zonaprop), o el portal no la informa.
   */
  readonly operation: ListingOperation | undefined;
  /** Simple o destacado, si el portal lo informa (en MercadoLibre, `listing_type_id`). */
  readonly listingType: ListingType | undefined;
  /** El plan con el que está publicado. */
  readonly plan: string | undefined;
  /** La ubicación como la muestra el portal ("Mataderos, Capital Federal"). */
  readonly location: string | undefined;
  readonly permalink: string | undefined;
  /** Un emprendimiento (o una de sus unidades): se vincula con los emprendimientos. */
  readonly isDevelopment: boolean;
  /** Pausado en el portal: se puede vincular, pero no se muestra hasta reactivarlo. */
  readonly paused: boolean;
}

/** Una unidad de un emprendimiento que está online en el portal. */
export interface RemoteDevelopmentUnit {
  readonly remoteId: string;
  readonly code: string | undefined;
  /**
   * El código de la propiedad con que la cargó otro sistema (en Tokko, el último tramo del código
   * del aviso: `DEV53838-NBU71286 AP8090293` → `AP8090293`).
   */
  readonly reference: string | undefined;
  readonly title: string;
}

/** Un emprendimiento online en el portal, con sus unidades. */
export interface RemoteDevelopment {
  readonly remoteId: string;
  readonly code: string | undefined;
  /** La clave interna con la que lo cargó la inmobiliaria (en Tokko, el código del emprendimiento). */
  readonly reference: string | undefined;
  readonly title: string;
  readonly plan: string | undefined;
  readonly location: string | undefined;
  readonly permalink: string | undefined;
  readonly units: readonly RemoteDevelopmentUnit[];
}

/**
 * El aviso buscado existe, pero es de otra cuenta del portal (en MercadoLibre, la lectura responde
 * 403): no se puede vincular con la cuenta conectada (#321).
 */
export interface RemoteListingOfOtherAccountError {
  readonly type: 'RemoteListingOfOtherAccount';
}

/**
 * Los avisos que la cuenta tiene online en el portal, para vincular los que publicó otro sistema
 * sin republicarlos.
 */
export interface PortalListingCatalog {
  /**
   * Una página de avisos online. Con `remoteId`, solo ese aviso; si es de otra cuenta del portal,
   * `RemoteListingOfOtherAccount`.
   */
  online(input: {
    readonly portal: PortalId;
    readonly externalAccountId: string;
    readonly offset: number;
    readonly limit: number;
    readonly remoteId?: string;
  }): Promise<
    Result<
      PageSlice<RemoteListing>,
      PortalNotConfiguredError | PortalUnavailableError | RemoteListingOfOtherAccountError
    >
  >;

  /**
   * Los avisos online cuya clave interna o código es `reference` (el código de una propiedad):
   * los que ya publicó otro sistema, para no duplicarlos. Incluye los de Norde; el caso de uso los
   * distingue por su código.
   */
  onlineByReference(input: {
    readonly portal: PortalId;
    readonly externalAccountId: string;
    readonly reference: string;
    /** Si se reintenta un alta, buscar también por el ID propio con que se envió. */
    readonly retryListingId?: string;
  }): Promise<Result<readonly RemoteListing[], PortalNotConfiguredError | PortalUnavailableError>>;

  /**
   * Toma el aviso para la publicación `listingId`: desde ahí, Norde lo maneja con el código que usa
   * para sus avisos. Devuelve ese código (el `externalId` de la publicación) y el link del aviso.
   */
  link(input: {
    readonly portal: PortalId;
    readonly externalAccountId: string;
    readonly remoteId: string;
    readonly listingId: string;
  }): Promise<
    Result<{ readonly externalId: string; readonly permalink: string | undefined }, PortalSyncError>
  >;

  /** Una página de emprendimientos online, con sus unidades. Con `remoteId`, solo ese. */
  onlineDevelopments(input: {
    readonly portal: PortalId;
    readonly externalAccountId: string;
    readonly offset: number;
    readonly limit: number;
    readonly remoteId?: string;
  }): Promise<
    Result<PageSlice<RemoteDevelopment>, PortalNotConfiguredError | PortalUnavailableError>
  >;

  /**
   * Toma el emprendimiento para la publicación `listingId`, y cada unidad de `units` para la unidad
   * de Norde que le corresponde. Una unidad que no se pudo tomar no frena el vínculo: el próximo
   * envío manda las unidades de Norde, que reemplazan a las del portal. Devuelve el código del aviso
   * (el `externalId`), su link y cuántas unidades se tomaron.
   */
  linkDevelopment(input: {
    readonly portal: PortalId;
    readonly externalAccountId: string;
    readonly remoteId: string;
    readonly listingId: string;
    readonly units: readonly { readonly remoteId: string; readonly propertyId: string }[];
  }): Promise<
    Result<
      {
        readonly externalId: string;
        readonly permalink: string | undefined;
        readonly linkedUnits: number;
      },
      PortalSyncError
    >
  >;
}

/** Un emprendimiento con su código (módulo properties, por ID). */
export interface DevelopmentByCode {
  readonly developmentId: string;
  readonly code: string;
  readonly name: string;
}

/** Busca emprendimientos por código: lo implementa el panel con el módulo properties. */
export interface DevelopmentCodeLookup {
  byCodes(codes: readonly string[]): Promise<readonly DevelopmentByCode[]>;
}

/** Una propiedad de la cartera con su código de referencia (módulo properties, por ID). */
export interface PropertyByCode {
  readonly propertyId: string;
  readonly code: string;
  readonly title: string;
  readonly developmentId: string | undefined;
}

/** Busca propiedades por código de referencia: lo implementa el panel con el módulo properties. */
export interface PropertyCodeLookup {
  byCodes(codes: readonly string[]): Promise<readonly PropertyByCode[]>;
}
