import type { Currency, MapArea, Operation, PropertyType, PublicSort } from '../../contracts';
import type { FeatureKind } from '../../domain/feature';
import type { MediaKind, MediaProcessingStatus, MediaVariants } from '../../domain/media-item';
import type { ListingVisibility, PropertyStatus } from '../../domain/property-status';
import type {
  AgeRange,
  AmenityCriterion,
  CountFacet,
  CountRange,
  PriceBounds,
} from '../../domain/public-search';

export interface PropertyOperationRecord {
  readonly operation: Operation;
  readonly priceCents: bigint | null;
  readonly currency: Currency;
  readonly priceOnRequest: boolean;
}

/** Foto, plano, video o recorrido, con lo necesario para decidir si se publica. */
export interface PropertyMediaRecord {
  readonly id: string;
  readonly kind: MediaKind;
  readonly storageKey: string | null;
  /** Link de videos y recorridos, o de fotos importadas sin archivo propio. */
  readonly externalUrl: string | null;
  readonly showOnWeb: boolean;
  /** La portada de la galería (la primera foto si nadie la eligió). */
  readonly isCover: boolean;
  readonly processing: MediaProcessingStatus;
  readonly variants: MediaVariants;
  readonly width: number | null;
  readonly height: number | null;
  readonly description: string | null;
  readonly updatedAt: Date;
}

/**
 * Fila de lectura de una propiedad, tal como la guarda el sistema (incluye datos internos). Qué
 * se publica lo decide el dominio (`public-listing.ts`).
 */
export interface PropertyRecord {
  readonly id: string;
  readonly code: string;
  readonly slug: string;
  readonly title: string;
  readonly description: string;
  readonly propertyType: PropertyType;
  readonly status: PropertyStatus;
  readonly publishedOnWeb: boolean;
  readonly featured: boolean;
  readonly showPriceOnWeb: boolean;
  /** En el orden del catálogo (venta, alquiler, temporario). */
  readonly operations: readonly PropertyOperationRecord[];
  /** Calle y altura. */
  readonly address: string | null;
  readonly showExactAddress: boolean;
  readonly publishAddress: string | null;
  readonly neighborhood: string;
  readonly city: string;
  readonly province: string;
  readonly latitude: number | null;
  readonly longitude: number | null;
  readonly expensesCents: bigint | null;
  readonly rooms: number | null;
  readonly bedrooms: number | null;
  readonly bathrooms: number | null;
  readonly toilets: number | null;
  readonly parkingSpaces: number | null;
  readonly ageYears: number | null;
  readonly condition: string | null;
  readonly disposition: string | null;
  readonly orientation: string | null;
  readonly surfaceTotalM2: number | null;
  readonly surfaceCoveredM2: number | null;
  readonly surfaceSemiCoveredM2: number | null;
  readonly surfaceLandM2: number | null;
  readonly frontM: number | null;
  readonly depthM: number | null;
  readonly isFurnished: boolean;
  readonly creditEligible: boolean;
  readonly professionalUse: boolean;
  readonly developmentId: string | null;
  /** Características activas del catálogo, en su orden. */
  readonly features: readonly { readonly kind: FeatureKind; readonly name: string }[];
  /** En el orden de la galería; la portada primero. */
  readonly media: readonly PropertyMediaRecord[];
  readonly updatedAt: Date;
}

export interface PropertySearchCriteria {
  readonly statuses: readonly PropertyStatus[];
  readonly publishedOnWebOnly: boolean;
  readonly operation?: Operation | undefined;
  readonly propertyType?: PropertyType | undefined;
  /** Alguno de estos tipos. */
  readonly propertyTypes?: readonly PropertyType[] | undefined;
  /** Coincide si alguna palabra aparece en barrio, localidad o dirección (sin acentos). */
  readonly location?: string | undefined;
  /** Alguna de estas ubicaciones o cualquiera de sus descendientes. */
  readonly locationIds?: readonly string[] | undefined;
  /**
   * Dentro de esta área del mapa, comparando las coordenadas públicas: las exactas si la
   * propiedad muestra la dirección; si no, redondeadas a `APPROXIMATE_DECIMALS`.
   */
  readonly area?: MapArea | undefined;
  /** Solo las que tienen coordenadas (el mapa). */
  readonly withCoordinates?: boolean | undefined;
  /**
   * Filtro de precio sobre la operación buscada (o cualquiera): el precio cae en alguno de estos
   * rangos, cada uno en su moneda (la pedida y, con cotización, la otra). Las que no muestran el
   * precio en la web quedan afuera: el filtro no puede revelarlo.
   */
  readonly priceBounds?: readonly PriceBounds[] | undefined;
  /**
   * Tope de precio + expensas, en centavos de pesos: solo para las operaciones publicadas en pesos
   * (las expensas siempre están en pesos).
   */
  readonly maxArsPriceWithExpensesCents?: bigint | undefined;
  readonly minRooms?: number | undefined;
  readonly maxRooms?: number | undefined;
  readonly minBedrooms?: number | undefined;
  readonly minBathrooms?: number | undefined;
  /** Alguno de estos rangos (opciones de la web). */
  readonly roomRanges?: readonly CountRange[] | undefined;
  readonly bedroomRanges?: readonly CountRange[] | undefined;
  readonly bathroomRanges?: readonly CountRange[] | undefined;
  /** Sobre la superficie total o, si no tiene, la cubierta. */
  readonly minSurfaceM2?: number | undefined;
  readonly maxSurfaceM2?: number | undefined;
  readonly age?: AgeRange | undefined;
  readonly furnished?: boolean | undefined;
  readonly withParking?: boolean | undefined;
  /**
   * Tiene que tener todas (coincidencia parcial y sin acentos con el nombre de una característica
   * o, si la amenity tiene `orField`, con ese dato de Características).
   */
  readonly amenities?: readonly AmenityCriterion[] | undefined;
  /** Expensas (en pesos) hasta este monto; sin expensas cargadas, entra. */
  readonly maxExpensesCents?: bigint | undefined;
  readonly professionalUse?: boolean | undefined;
  /** Tiene que tener todas. */
  readonly featureIds?: readonly string[] | undefined;
  /** `true`: con el dato marcado o, si viene `creditEligibleTitle`, con el título que lo publica. */
  readonly creditEligible?: boolean | undefined;
  /**
   * El título (en minúsculas y sin acentos) tiene alguna de `mentions` y ninguna de `denials`
   * ("no apto crédito").
   */
  readonly creditEligibleTitle?:
    { readonly mentions: readonly string[]; readonly denials: readonly string[] } | undefined;
  readonly featuredOnly?: boolean | undefined;
  readonly excludePropertyId?: string | undefined;
  /** Solo las unidades de este emprendimiento. */
  readonly developmentId?: string | undefined;
  readonly sort: PublicSort;
  readonly offset: number;
  readonly limit: number;
}

/** Los filtros, sin orden ni página: para contar. */
export type PropertyFilterCriteria = Omit<PropertySearchCriteria, 'sort' | 'offset' | 'limit'>;

export interface FeatureCount {
  readonly id: string;
  readonly name: string;
  readonly count: number;
}

/**
 * Puerto de lectura de propiedades (CQRS liviano): infra lo implementa con SQL optimizado.
 * Solo filtra; qué es visible al público lo decide el dominio y llega en `statuses`. Una
 * propiedad sin operaciones no se ofrece: no hay nada que mostrar en la tarjeta.
 */
export interface PropertySearchQuery {
  search(
    criteria: PropertySearchCriteria,
  ): Promise<{ readonly items: readonly PropertyRecord[]; readonly total: number }>;
  /** Cuántas cumplen los filtros y caen en cada rango de `facet`, en el orden de `ranges`. */
  countByRanges(
    criteria: PropertyFilterCriteria,
    facet: CountFacet,
    ranges: readonly CountRange[],
  ): Promise<number[]>;
  /**
   * Las características activas más frecuentes entre las que cumplen los filtros (a lo sumo
   * `limit`, de más a menos), más las de `includeIds` aunque no tengan ninguna.
   */
  countFeatures(
    criteria: PropertyFilterCriteria,
    options: { readonly limit: number; readonly includeIds: readonly string[] },
  ): Promise<FeatureCount[]>;
  /** Cuántas cumplen los filtros por tipo, solo los que tienen alguna, de más a menos. */
  countByType(
    criteria: PropertyFilterCriteria,
  ): Promise<{ readonly propertyType: PropertyType; readonly count: number }[]>;
  /** Cuántas de las que cumplen los filtros están amobladas y cuántas tienen cochera. */
  countFlags(
    criteria: PropertyFilterCriteria,
  ): Promise<{ readonly furnished: number; readonly withParking: number }>;
  findById(id: string): Promise<PropertyRecord | undefined>;
  findBySlug(slug: string): Promise<PropertyRecord | undefined>;
  /** Por el código que muestra la web (`DEP0001`), ya normalizado. */
  findByCode(code: string): Promise<PropertyRecord | undefined>;
  /** La propiedad dueña de una foto, plano o link de la galería (la ruta pública de fotos). */
  findByMediaId(mediaId: string): Promise<PropertyRecord | undefined>;
  /** Estado y publicación de estas propiedades (ids ya validados). Las de la papelera no vuelven. */
  findVisibility(ids: readonly string[]): Promise<readonly PropertyVisibility[]>;
}

export interface PropertyVisibility extends ListingVisibility {
  readonly id: string;
}
