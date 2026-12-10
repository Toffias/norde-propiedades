// Fakes del módulo properties para tests (`@norde/core/properties/testing`).

import {
  Actor,
  err,
  ok,
  parseId,
  type OwnedBatch,
  type OwnerBranchMove,
  type PageSlice,
  type Result,
} from '../../shared';
import {
  InMemoryAuditLog,
  InMemoryEventPublisher,
  InMemoryIdempotencyKeys,
} from '../../shared/testing';
import type {
  DevelopmentMapPin,
  DevelopmentRef,
  FeatureRow,
  LocationRow,
  PanelPropertyCustomAttribute,
  PropertyExportDetails,
  PropertyExportFormat,
  PropertyExportRow,
  ReservationListRow,
} from '../contracts';
import type { DevelopmentCodeAllocator } from '../application/ports/development-code-allocator';
import type { PropertyOwnerLinks } from '../application/ports/property-owner-links';
import type { PartyOwnership, ReservationParties } from '../application/ports/reservation-parties';
import type {
  DevelopmentUnitImportItem,
  DevelopmentUnitImportQuery,
} from '../application/ports/development-unit-import-query';
import type { DevelopmentUnitsExportWriter } from '../application/ports/development-units-export-writer';
import type {
  DevelopmentFilterCriteria,
  DevelopmentListCriteria,
  DevelopmentListItem,
  DevelopmentListQuery,
} from '../application/ports/development-list-query';
import type {
  GeocodedAddress,
  GeocodingFailedError,
  Geocoder,
} from '../application/ports/geocoder';
import type {
  DownloadedPhoto,
  TokkoApiDevelopment,
  TokkoApiProperty,
  TokkoPropertySource,
} from '../application/ports/tokko-property-source';
import type {
  PropertyReservationsQuery,
  ReservationListItem,
} from '../application/ports/property-reservations-query';
import type { ReservationExportWriter } from '../application/ports/reservation-export-writer';
import type {
  ReservationFilterCriteria,
  ReservationListQuery,
  ReservationSearchItem,
} from '../application/ports/reservation-list-query';
import { Reservation, type ReservationId, type ReservationSnapshot } from '../domain/reservation';
import type { ReservationRepository } from '../domain/reservation.repository';
import type {
  BoundingBox,
  PanelPropertyFilterCriteria,
  PanelPropertyListCriteria,
  PanelPropertyListItem,
  PanelPropertyListQuery,
} from '../application/ports/panel-property-list-query';
import type { PropertyCatalogQuery } from '../application/ports/property-catalog-query';
import type {
  PublishedDevelopmentCriteria,
  PublishedDevelopmentLocationCriteria,
  PublishedDevelopmentLocationRecord,
  PublishedDevelopmentQuery,
  PublishedDevelopmentRecord,
} from '../application/ports/published-development-query';
import type {
  MovedClientLinks,
  PropertyClientMerge,
} from '../application/ports/property-client-merge';
import type { PropertyExportDetailsQuery } from '../application/ports/property-export-details-query';
import type { ExportFile, PropertyExportWriter } from '../application/ports/property-export-writer';
import type {
  PropertiesTransaction,
  PropertiesUnitOfWork,
} from '../application/ports/properties-transaction';
import type {
  FeatureCount,
  PropertyFilterCriteria,
  PropertyMediaRecord,
  PropertyRecord,
  PropertySearchCriteria,
  PropertySearchQuery,
} from '../application/ports/property-search-query';
import type { AmenityCriterion, CountFacet, CountRange } from '../domain/public-search';
import type {
  PublicLocationCriteria,
  PublicLocationQuery,
  PublicLocationRecord,
} from '../application/ports/public-location-query';
import type {
  ReferenceCodeAllocator,
  ReferenceCodeUnavailableError,
} from '../application/ports/reference-code-allocator';
import type { Producers, UserNames } from '../application/ports/user-names';
import type { DocumentContact, DocumentContacts } from '../application/ports/document-contacts';
import type {
  CustomAttributeRepository,
  FeatureRepository,
  LocationRepository,
  PropertySettingsRepository,
  PropertyTypeSettingsRepository,
  TagGroupRepository,
  TagRepository,
} from '../domain/catalog.repository';
import {
  FavoriteSearch,
  type FavoriteSearchId,
  type FavoriteSearchRepository,
  type FavoriteSearchSnapshot,
} from '../domain/favorite-search';
import {
  CustomAttribute,
  type CustomAttributeId,
  type CustomAttributeSnapshot,
} from '../domain/custom-attribute';
import {
  Development,
  EMPTY_DEVELOPMENT_DEAL,
  type DevelopmentId,
  type DevelopmentSnapshot,
  type DevelopmentStatus,
} from '../domain/development';
import {
  DevelopmentUnitImport,
  normalizeUnitDesignation,
  type DevelopmentUnitImportId,
  type DevelopmentUnitImportSnapshot,
  type UnitDesignation,
  type UnitImportRowProblem,
} from '../domain/development-unit-import';
import type { DevelopmentUnitImportRepository } from '../domain/development-unit-import.repository';
import {
  PropertyImport,
  type PropertyImportId,
  type PropertyImportRowProblem,
  type PropertyImportSnapshot,
} from '../domain/property-import';
import type { PropertyImportRepository } from '../domain/property-import.repository';
import type {
  ImportDevelopmentCandidate,
  ImportOwner,
  ImportProducerCandidate,
  PropertyImportDirectory,
} from '../application/ports/property-import-directory';
import type {
  PropertyImportItem,
  PropertyImportQuery,
} from '../application/ports/property-import-query';
import type { DevelopmentRepository } from '../domain/development.repository';
import { Feature, type FeatureId, type FeatureKind, type FeatureSnapshot } from '../domain/feature';
import type { GridColumn } from '../domain/grid-columns';
import { Location, type LocationId, type LocationSnapshot } from '../domain/location';
import type { PropertyKind } from '../domain/property-catalog';
import {
  PropertyTag,
  TagGroup,
  type TagGroupId,
  type TagGroupSnapshot,
  type TagId,
  type TagSnapshot,
} from '../domain/property-tag';
import { defaultTypeSetting, type PropertyTypeSetting } from '../domain/property-type-settings';
import {
  Property,
  type PriceChange,
  type PropertyId,
  type PropertySnapshot,
} from '../domain/property';
import type { PropertyRepository } from '../domain/property.repository';
import { MediaItem, type MediaItemId, type MediaItemSnapshot } from '../domain/media-item';
import { sameOwner, type MediaOwner } from '../domain/media-owner';
import type { MediaItemRepository, AttachmentRepository } from '../domain/media.repository';
import { Attachment, type AttachmentId, type AttachmentSnapshot } from '../domain/attachment';
import type { ImageVariantGenerator } from '../application/ports/image-variant-generator';
import type { ReservedBannerRenderer } from '../application/ports/reserved-banner-renderer';
import type { MediaQuery } from '../application/ports/media-query';
import type {
  OwnerReports,
  OwnerReportContent,
  PropertyDocumentQuery,
  OwnerReportRenderer,
} from '../application/ports/property-documents';
import type { PropertyDetailLookups } from '../application/ports/property-detail-lookups';
import type {
  DescriptionWriterFailedError,
  DescriptionWriterUnavailableError,
  PropertyDescriptionWriter,
} from '../application/ports/description-writer';
import type { DescriptionPrompt } from '../domain/description-draft';
import {
  PropertyDocument,
  type PropertyDocumentId,
  type PropertyDocumentSnapshot,
} from '../domain/property-document';
import type { PropertyDocumentRepository } from '../domain/property-document.repository';
import {
  PropertyListDocument,
  type PropertyListDocumentId,
  type PropertyListDocumentSnapshot,
} from '../domain/property-list-document';
import type { PropertyListDocumentRepository } from '../domain/property-list-document.repository';
import type {
  PropertySheet,
  PropertySheetRenderer,
  PropertySheetsContent,
  StaticMaps,
} from '../application/ports/property-sheets';
import type { ShowcaseContent, ShowcaseRenderer } from '../application/ports/property-showcase';
import type {
  AppraisalSheetContent,
  AppraisalSheetRenderer,
  OwnerContact,
  OwnerContacts,
} from '../application/ports/appraisal-sheet';
import type { OwnerReport } from '../../reporting';
import {
  DEFAULT_PUBLICATION,
  EMPTY_CHARACTERISTICS,
  EMPTY_DEAL_ATTRIBUTES,
  EMPTY_INTERNAL_INFO,
} from '../domain/property-details';

let sequence = 0;

/** Propiedad publicada y disponible, con valores razonables; se pisan los campos que importan. */
export function aPropertyRecord(overrides: Partial<PropertyRecord> = {}): PropertyRecord {
  sequence += 1;
  const suffix = sequence.toString().padStart(12, '0');
  return {
    id: `00000000-0000-7000-8000-${suffix}`,
    code: `P-${sequence.toString().padStart(3, '0')}`,
    slug: `propiedad-${sequence}`,
    title: `Propiedad ${sequence}`,
    description: 'Descripción de prueba',
    propertyType: 'apartment',
    status: 'available',
    publishedOnWeb: true,
    featured: false,
    showPriceOnWeb: true,
    operations: [
      { operation: 'rent', priceCents: 55_000_000n, currency: 'ARS', priceOnRequest: false },
    ],
    address: 'Gurruchaga 1834',
    showExactAddress: false,
    publishAddress: 'Gurruchaga al 1800',
    neighborhood: 'Palermo',
    city: 'CABA',
    province: 'Buenos Aires',
    latitude: null,
    longitude: null,
    expensesCents: null,
    rooms: 2,
    bedrooms: 1,
    bathrooms: 1,
    toilets: null,
    parkingSpaces: null,
    ageYears: null,
    condition: null,
    disposition: null,
    orientation: null,
    surfaceTotalM2: 48,
    surfaceCoveredM2: 44,
    surfaceSemiCoveredM2: null,
    surfaceLandM2: null,
    frontM: null,
    depthM: null,
    isFurnished: false,
    creditEligible: false,
    professionalUse: false,
    developmentId: null,
    features: [],
    media: [aPropertyMediaRecord()],
    updatedAt: new Date('2026-10-01T12:00:00Z'),
    ...overrides,
  };
}

/** Foto publicada con su versión web lista. */
export function aPropertyMediaRecord(
  overrides: Partial<PropertyMediaRecord> = {},
): PropertyMediaRecord {
  sequence += 1;
  return {
    id: `00000000-0000-7000-8003-${sequence.toString().padStart(12, '0')}`,
    kind: 'photo',
    storageKey: `media/${sequence}/original`,
    externalUrl: null,
    showOnWeb: true,
    isCover: false,
    processing: 'ready',
    variants: { thumbnail: `media/${sequence}/thumbnail`, web: `media/${sequence}/web` },
    width: 1600,
    height: 1200,
    description: null,
    updatedAt: new Date('2026-10-01T12:00:00Z'),
    ...overrides,
  };
}

/** Implementación simple en memoria: suficiente para probar casos de uso, no la búsqueda SQL. */
/** Como la consulta real: una característica con ese nombre o, si corresponde, el dato. */
function matchesAmenity(record: PropertyRecord, amenity: AmenityCriterion): boolean {
  const term = amenity.term.toLowerCase();
  if (record.features.some((f) => f.name.toLowerCase().includes(term))) return true;
  if (amenity.orField === 'parkingSpaces') return (record.parkingSpaces ?? 0) > 0;
  if (amenity.orField === 'professionalUse') return record.professionalUse;
  return false;
}

/** Como la consulta real: el dato marcado o, con términos, el título que lo publica. */
function matchesCredit(record: PropertyRecord, criteria: PropertyFilterCriteria): boolean {
  if (criteria.creditEligible === undefined) return true;
  if (record.creditEligible === criteria.creditEligible) return true;
  const terms = criteria.creditEligibleTitle;
  if (!criteria.creditEligible || terms === undefined) return false;
  const title = record.title
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
  return (
    terms.mentions.some((term) => title.includes(term)) &&
    !terms.denials.some((term) => title.includes(term))
  );
}

export class InMemoryPropertySearchQuery implements PropertySearchQuery {
  readonly criteria: PropertyFilterCriteria[] = [];

  constructor(readonly records: PropertyRecord[] = []) {}

  search(criteria: PropertySearchCriteria) {
    this.criteria.push(criteria);
    const matches = this.matching(criteria);
    return Promise.resolve({
      items: matches.slice(criteria.offset, criteria.offset + criteria.limit),
      total: matches.length,
    });
  }

  countByRanges(
    criteria: PropertyFilterCriteria,
    facet: CountFacet,
    ranges: readonly CountRange[],
  ): Promise<number[]> {
    this.criteria.push(criteria);
    const matches = this.matching(criteria);
    const column = { rooms: 'rooms', bedrooms: 'bedrooms', bathrooms: 'bathrooms' } as const;
    return Promise.resolve(
      ranges.map((range) => matches.filter((r) => inRange(r[column[facet]], range)).length),
    );
  }

  countFeatures(
    criteria: PropertyFilterCriteria,
    options: { readonly limit: number; readonly includeIds: readonly string[] },
  ): Promise<FeatureCount[]> {
    this.criteria.push(criteria);
    // Los registros guardan el nombre, no el ID: el fake usa el nombre como ID.
    const counts = new Map<string, number>();
    for (const record of this.matching(criteria)) {
      for (const feature of record.features) {
        counts.set(feature.name, (counts.get(feature.name) ?? 0) + 1);
      }
    }
    const top = [...counts]
      .sort((a, b) => b[1] - a[1])
      .slice(0, options.limit)
      .map(([name, count]) => ({ id: name, name, count }));
    const missing = options.includeIds
      .filter((id) => !top.some((f) => f.id === id))
      .map((id) => ({ id, name: id, count: counts.get(id) ?? 0 }));
    return Promise.resolve([...top, ...missing]);
  }

  countByType(criteria: PropertyFilterCriteria) {
    this.criteria.push(criteria);
    const counts = new Map<PropertyRecord['propertyType'], number>();
    for (const record of this.matching(criteria)) {
      counts.set(record.propertyType, (counts.get(record.propertyType) ?? 0) + 1);
    }
    return Promise.resolve(
      [...counts]
        .sort((a, b) => b[1] - a[1])
        .map(([propertyType, count]) => ({ propertyType, count })),
    );
  }

  countFlags(criteria: PropertyFilterCriteria) {
    this.criteria.push(criteria);
    const matches = this.matching(criteria);
    return Promise.resolve({
      furnished: matches.filter((r) => r.isFurnished).length,
      withParking: matches.filter((r) => (r.parkingSpaces ?? 0) > 0).length,
    });
  }

  private matching(criteria: PropertyFilterCriteria): PropertyRecord[] {
    return this.records.filter(
      (r) =>
        r.operations.length > 0 &&
        criteria.statuses.includes(r.status) &&
        (!criteria.publishedOnWebOnly || r.publishedOnWeb) &&
        (criteria.operation === undefined ||
          r.operations.some((o) => o.operation === criteria.operation)) &&
        (criteria.propertyType === undefined || r.propertyType === criteria.propertyType) &&
        (criteria.propertyTypes === undefined || criteria.propertyTypes.includes(r.propertyType)) &&
        (criteria.developmentId === undefined || r.developmentId === criteria.developmentId) &&
        (criteria.location === undefined ||
          `${r.neighborhood} ${r.city}`.toLowerCase().includes(criteria.location.toLowerCase())) &&
        (criteria.withCoordinates !== true || (r.latitude !== null && r.longitude !== null)) &&
        (criteria.priceBounds === undefined ||
          r.operations.some(
            (o) =>
              (criteria.operation === undefined || o.operation === criteria.operation) &&
              o.priceCents !== null &&
              criteria.priceBounds?.some(
                (b) =>
                  b.currency === o.currency &&
                  (b.minCents === undefined || (o.priceCents ?? 0n) >= b.minCents) &&
                  (b.maxCents === undefined || (o.priceCents ?? 0n) <= b.maxCents),
              ) &&
              (criteria.maxArsPriceWithExpensesCents === undefined ||
                o.currency !== 'ARS' ||
                o.priceCents + (r.expensesCents ?? 0n) <= criteria.maxArsPriceWithExpensesCents),
          )) &&
        matchesRanges(r.rooms, criteria.roomRanges) &&
        matchesRanges(r.bedrooms, criteria.bedroomRanges) &&
        matchesRanges(r.bathrooms, criteria.bathroomRanges) &&
        (criteria.furnished !== true || r.isFurnished) &&
        (criteria.withParking !== true || (r.parkingSpaces ?? 0) > 0) &&
        (criteria.minBedrooms === undefined || (r.bedrooms ?? 0) >= criteria.minBedrooms) &&
        (criteria.maxExpensesCents === undefined ||
          (r.expensesCents ?? 0n) <= criteria.maxExpensesCents) &&
        (criteria.professionalUse !== true || r.professionalUse) &&
        (criteria.amenities ?? []).every((amenity) => matchesAmenity(r, amenity)) &&
        matchesCredit(r, criteria),
    );
  }

  findById(id: string) {
    return Promise.resolve(this.records.find((r) => r.id === id));
  }

  findBySlug(slug: string) {
    return Promise.resolve(this.records.find((r) => r.slug === slug));
  }

  findByCode(code: string) {
    return Promise.resolve(this.records.find((r) => r.code === code));
  }

  findByMediaId(mediaId: string) {
    return Promise.resolve(this.records.find((r) => r.media.some((m) => m.id === mediaId)));
  }

  findVisibility(ids: readonly string[]) {
    return Promise.resolve(
      this.records
        .filter((r) => ids.includes(r.id))
        .map(({ id, status, publishedOnWeb }) => ({ id, status, publishedOnWeb })),
    );
  }
}

function inRange(value: number | null, range: CountRange): boolean {
  return value !== null && value >= range.min && (range.max === undefined || value <= range.max);
}

function matchesRanges(value: number | null, ranges: readonly CountRange[] | undefined): boolean {
  return ranges === undefined || ranges.some((range) => inRange(value, range));
}

/** Ubicaciones con propiedades publicadas, ya resueltas; guarda los criterios de cada pedido. */
export class InMemoryPublicLocationQuery implements PublicLocationQuery {
  readonly criteria: PublicLocationCriteria[] = [];

  constructor(readonly records: PublicLocationRecord[] = []) {}

  search(criteria: PublicLocationCriteria) {
    this.criteria.push(criteria);
    const text = criteria.text?.toLowerCase();
    const matches = this.records.filter(
      (r) =>
        (text === undefined || r.name.toLowerCase().includes(text)) &&
        (criteria.ids === undefined || criteria.ids.includes(r.id)),
    );
    return Promise.resolve({
      items: matches.slice(criteria.offset, criteria.offset + criteria.limit),
      total: matches.length,
    });
  }
}

/** Emprendimiento en comercialización, con una foto y sin unidades; se pisan los campos que importan. */
export function aPublishedDevelopmentRecord(
  overrides: Partial<PublishedDevelopmentRecord> = {},
): PublishedDevelopmentRecord {
  sequence += 1;
  return {
    id: `00000000-0000-7000-8004-${sequence.toString().padStart(12, '0')}`,
    code: `E-${sequence.toString().padStart(3, '0')}`,
    slug: `emprendimiento-${sequence}`,
    name: `Emprendimiento ${sequence}`,
    developmentType: 'building',
    status: 'marketing',
    constructionStatus: 'under_construction',
    deliveryDate: '2027-12-01',
    publishAddress: 'Gurruchaga al 1800',
    locationPath: [
      { kind: 'country', name: 'Argentina' },
      { kind: 'province', name: 'Buenos Aires' },
      { kind: 'city', name: 'CABA' },
      { kind: 'neighborhood', name: 'Palermo' },
    ],
    latitude: null,
    longitude: null,
    description: 'Descripción de prueba',
    financingDetails: null,
    isFinanced: false,
    acceptsSwap: false,
    immediateDeed: false,
    features: [],
    media: [aPropertyMediaRecord()],
    listedUnitCount: 0,
    unitPricesFrom: [],
    deletedAt: null,
    updatedAt: new Date('2026-10-01T12:00:00Z'),
    ...overrides,
  };
}

/** En memoria: filtra por estado, tipo y estado de obra; el orden lo prueba el test de integración. */
export class InMemoryPublishedDevelopmentQuery implements PublishedDevelopmentQuery {
  readonly criteria: PublishedDevelopmentCriteria[] = [];
  readonly locationCriteria: PublishedDevelopmentLocationCriteria[] = [];
  /** Lo que devuelve `locations`, ya ordenado (el agrupado lo resuelve SQL). */
  locationRecords: PublishedDevelopmentLocationRecord[] = [];
  /** El ID del destacado en la web (el registro no lo trae: lo resuelve SQL). */
  featuredId: string | undefined;

  constructor(readonly records: PublishedDevelopmentRecord[] = []) {}

  locations(
    criteria: PublishedDevelopmentLocationCriteria,
  ): Promise<PageSlice<PublishedDevelopmentLocationRecord>> {
    this.locationCriteria.push(criteria);
    return Promise.resolve({
      items: this.locationRecords.slice(criteria.offset, criteria.offset + criteria.limit),
      total: this.locationRecords.length,
    });
  }

  search(criteria: PublishedDevelopmentCriteria): Promise<PageSlice<PublishedDevelopmentRecord>> {
    this.criteria.push(criteria);
    const matches = this.records.filter(
      (r) =>
        r.deletedAt === null &&
        criteria.statuses.includes(r.status) &&
        (criteria.developmentType === undefined ||
          r.developmentType === criteria.developmentType) &&
        (criteria.constructionStatus === undefined ||
          r.constructionStatus === criteria.constructionStatus),
    );
    return Promise.resolve({
      items: matches.slice(criteria.offset, criteria.offset + criteria.limit),
      total: matches.length,
    });
  }

  findBySlug(slug: string) {
    return Promise.resolve(this.records.find((r) => r.slug === slug));
  }

  findByMediaId(mediaId: string) {
    return Promise.resolve(this.records.find((r) => r.media.some((m) => m.id === mediaId)));
  }

  findFeatured(statuses: readonly DevelopmentStatus[]) {
    return Promise.resolve(
      this.records.find(
        (r) => r.id === this.featuredId && r.deletedAt === null && statuses.includes(r.status),
      ),
    );
  }
}

// ---------- Panel de gestión ----------

export const TEST_NOW = new Date('2026-10-01T12:00:00Z');
export const PRODUCER_ID = '00000000-0000-7000-8000-0000000000a1';
export const OTHER_USER_ID = '00000000-0000-7000-8000-0000000000a2';
export const BRANCH_ID = '00000000-0000-7000-8000-0000000000b1';
export const PROPERTY_ID = '00000000-0000-7000-8000-0000000000c1';

/** Agente con su cartera: crea, ve y borra lo propio. */
export const TEST_PRODUCER = Actor.user(PRODUCER_ID, [
  'properties:read',
  'properties:create',
  'properties:delete',
])
  .withBranch(BRANCH_ID)
  .withCorrelation('req-1');
/** Gerente: borra y restaura propiedades de cualquiera. */
export const TEST_MANAGER = Actor.user(OTHER_USER_ID, ['properties:*']);
/** Sin permisos sobre propiedades. */
export const TEST_OUTSIDER = Actor.user('00000000-0000-7000-8000-0000000000a3', ['clients:read']);

function unwrapId(raw: string): PropertyId {
  const id = parseId<'Property'>(raw);
  if (id.isErr()) throw new Error('Invalid test fixture');
  return id.value;
}

export function propertySnapshot(
  overrides: Partial<Omit<PropertySnapshot, 'id'>> & { readonly id?: string } = {},
): PropertySnapshot {
  const { id, ...rest } = overrides;
  return {
    id: unwrapId(id ?? PROPERTY_ID),
    code: 'DEP0001',
    slug: 'departamento-en-venta-en-palermo-dep0001',
    kind: 'apartment',
    status: 'draft',
    address: {
      street: 'Gurruchaga',
      streetNumber: '1834',
      floor: '3',
      unit: 'B',
      neighborhood: 'Palermo',
      city: 'CABA',
      province: 'Buenos Aires',
    },
    publishAddress: 'Gurruchaga al 1800',
    portalTitle: 'Departamento en venta en Palermo',
    coordinates: undefined,
    locationId: undefined,
    developmentId: undefined,
    operations: [
      {
        operation: 'sale',
        currency: 'USD',
        priceCents: 12_000_000n,
        priceOnRequest: false,
        commissionPct: undefined,
      },
    ],
    tagIds: [],
    producerUserId: PRODUCER_ID,
    branchId: BRANCH_ID,
    description: '',
    characteristics: EMPTY_CHARACTERISTICS,
    deal: EMPTY_DEAL_ATTRIBUTES,
    featureIds: [],
    customAttributes: [],
    internal: EMPTY_INTERNAL_INFO,
    publication: DEFAULT_PUBLICATION,
    statusChangedAt: new Date('2026-09-01T12:00:00Z'),
    deletedAt: undefined,
    deletedBy: undefined,
    createdAt: new Date('2026-09-01T12:00:00Z'),
    updatedAt: new Date('2026-09-01T12:00:00Z'),
    ...rest,
  };
}

/** Nombre en minúsculas y sin acentos, como `core.search_normalize`. */
function normalized(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

/** Un repositorio en memoria guarda snapshots: se puede copiar para deshacer una transacción. */
interface Snapshotting {
  readonly rows: Map<string, unknown>;
}

export class InMemoryPropertyRepository implements PropertyRepository {
  readonly rows = new Map<string, PropertySnapshot>();
  /** Quién guardó cada propiedad por última vez. */
  readonly savedBy = new Map<string, string>();
  /** Historial de precios guardado, por propiedad. */
  readonly priceChanges: { readonly propertyId: string; readonly change: PriceChange }[] = [];

  moveOwnerBranch(move: OwnerBranchMove) {
    const moved = [...this.rows.values()]
      .filter((row) => row.producerUserId === move.ownerId && row.branchId === move.fromBranchId)
      .slice(0, move.limit);
    for (const row of moved) {
      this.rows.set(row.id, { ...row, branchId: move.toBranchId, updatedAt: move.now });
    }
    return Promise.resolve(moved.map((row) => row.id));
  }

  findIdsByProducer(batch: OwnedBatch) {
    const ids = [...this.rows.values()]
      .filter((row) => row.producerUserId === batch.ownerId && row.deletedAt === undefined)
      .map((row) => row.id)
      .filter((id) => batch.afterId === undefined || id > batch.afterId)
      .sort()
      .slice(0, batch.limit);
    return Promise.resolve(ids);
  }

  findById(id: PropertyId) {
    const row = this.rows.get(id);
    return Promise.resolve(row ? Property.restore(row) : undefined);
  }

  findByCode(code: string) {
    const row = [...this.rows.values()].find((r) => r.code === code);
    return Promise.resolve(row ? Property.restore(row) : undefined);
  }

  findUnitsByDesignation(developmentId: string, designation: UnitDesignation, limit: number) {
    const matches = [...this.rows.values()]
      .filter(
        (r) =>
          r.developmentId === developmentId &&
          normalizeUnitDesignation(r.address.floor) === designation.floor &&
          normalizeUnitDesignation(r.address.unit) === designation.unit,
      )
      // Las activas primero, como el adaptador.
      .sort((a, b) => Number(a.deletedAt !== undefined) - Number(b.deletedAt !== undefined))
      .slice(0, limit);
    return Promise.resolve(matches.map((row) => Property.restore(row)));
  }

  save(property: Property, actorId: string) {
    this.rows.set(property.id, property.toSnapshot());
    this.savedBy.set(property.id, actorId);
    for (const change of property.priceChanges) {
      this.priceChanges.push({ propertyId: property.id, change });
    }
    return Promise.resolve();
  }
}

export class InMemoryLocationRepository implements LocationRepository {
  readonly rows = new Map<string, LocationSnapshot>();

  add(snapshot: LocationSnapshot): this {
    this.rows.set(snapshot.id, snapshot);
    return this;
  }

  findById(id: LocationId) {
    const row = this.rows.get(id);
    return Promise.resolve(row ? Location.restore(row) : undefined);
  }

  findSibling(parentId: LocationId | undefined, name: string) {
    const row = [...this.rows.values()].find(
      (r) => r.parentId === parentId && normalized(r.name) === normalized(name),
    );
    return Promise.resolve(row ? Location.restore(row) : undefined);
  }

  findLineage(id: LocationId) {
    const row = this.rows.get(id);
    if (!row) return Promise.resolve([]);
    const ids = row.path.split('/').filter((part) => part !== '');
    return Promise.resolve(
      ids.flatMap((ancestor) => {
        const found = this.rows.get(ancestor);
        return found ? [Location.restore(found)] : [];
      }),
    );
  }

  save(location: Location) {
    this.rows.set(location.id, location.toSnapshot());
    return Promise.resolve();
  }
}

export class InMemoryFeatureRepository implements FeatureRepository {
  readonly rows = new Map<string, FeatureSnapshot>();

  findById(id: FeatureId) {
    const row = this.rows.get(id);
    return Promise.resolve(row ? Feature.restore(row) : undefined);
  }

  findByKey(key: string) {
    const row = [...this.rows.values()].find((r) => r.key === key);
    return Promise.resolve(row ? Feature.restore(row) : undefined);
  }

  findExistingIds(ids: readonly string[]) {
    return Promise.resolve(ids.filter((id) => this.rows.has(id)));
  }

  findByName(kind: FeatureKind, name: string) {
    const row = [...this.rows.values()].find(
      (r) => r.kind === kind && normalized(r.name) === normalized(name),
    );
    return Promise.resolve(row ? Feature.restore(row) : undefined);
  }

  nextPosition(kind: FeatureKind) {
    const positions = [...this.rows.values()].filter((r) => r.kind === kind).map((r) => r.position);
    return Promise.resolve(positions.length === 0 ? 0 : Math.max(...positions) + 1);
  }

  save(feature: Feature) {
    this.rows.set(feature.id, feature.toSnapshot());
    return Promise.resolve();
  }
}

export class InMemoryCustomAttributeRepository implements CustomAttributeRepository {
  readonly rows = new Map<string, CustomAttributeSnapshot>();

  add(snapshot: CustomAttributeSnapshot): this {
    this.rows.set(snapshot.id, snapshot);
    return this;
  }

  findById(id: CustomAttributeId) {
    const row = this.rows.get(id);
    return Promise.resolve(row ? CustomAttribute.restore(row) : undefined);
  }

  findByName(name: string) {
    const row = [...this.rows.values()].find((r) => normalized(r.name) === normalized(name));
    return Promise.resolve(row ? CustomAttribute.restore(row) : undefined);
  }

  findByIds(ids: readonly string[]) {
    return Promise.resolve(
      ids.flatMap((id) => {
        const row = this.rows.get(id);
        return row ? [CustomAttribute.restore(row)] : [];
      }),
    );
  }

  nextPosition() {
    return Promise.resolve(Math.max(-1, ...[...this.rows.values()].map((r) => r.position)) + 1);
  }

  save(attribute: CustomAttribute) {
    this.rows.set(attribute.id, attribute.toSnapshot());
    return Promise.resolve();
  }
}

export class InMemoryTagRepository implements TagRepository {
  readonly rows = new Map<string, TagSnapshot>();
  /** Cuántas propiedades usan cada etiqueta (las asignaciones viven en las propiedades). */
  readonly uses = new Map<string, number>();

  findById(id: TagId) {
    const row = this.rows.get(id);
    return Promise.resolve(row ? PropertyTag.restore(row) : undefined);
  }

  findInGroup(groupId: TagGroupId | undefined, name: string) {
    const row = [...this.rows.values()].find(
      (r) => r.groupId === groupId && normalized(r.name) === normalized(name),
    );
    return Promise.resolve(row ? PropertyTag.restore(row) : undefined);
  }

  findExistingIds(ids: readonly string[]) {
    return Promise.resolve(ids.filter((id) => this.rows.has(id)));
  }

  countUses(id: TagId) {
    return Promise.resolve(this.uses.get(id) ?? 0);
  }

  save(tag: PropertyTag) {
    this.rows.set(tag.id, tag.toSnapshot());
    return Promise.resolve();
  }

  delete(id: TagId) {
    this.rows.delete(id);
    return Promise.resolve();
  }
}

export class InMemoryTagGroupRepository implements TagGroupRepository {
  readonly rows = new Map<string, TagGroupSnapshot>();

  constructor(private readonly tags: InMemoryTagRepository) {}

  findById(id: TagGroupId) {
    const row = this.rows.get(id);
    return Promise.resolve(row ? TagGroup.restore(row) : undefined);
  }

  findByName(name: string) {
    const row = [...this.rows.values()].find((r) => normalized(r.name) === normalized(name));
    return Promise.resolve(row ? TagGroup.restore(row) : undefined);
  }

  nextPosition() {
    const positions = [...this.rows.values()].map((r) => r.position);
    return Promise.resolve(positions.length === 0 ? 0 : Math.max(...positions) + 1);
  }

  countTags(id: TagGroupId) {
    return Promise.resolve([...this.tags.rows.values()].filter((t) => t.groupId === id).length);
  }

  save(group: TagGroup) {
    this.rows.set(group.id, group.toSnapshot());
    return Promise.resolve();
  }

  delete(id: TagGroupId) {
    this.rows.delete(id);
    return Promise.resolve();
  }
}

export class InMemoryPropertyTypeSettingsRepository implements PropertyTypeSettingsRepository {
  readonly rows = new Map<string, PropertyTypeSetting>();

  all() {
    return Promise.resolve(
      (
        [
          'apartment',
          'house',
          'ph',
          'land',
          'office',
          'commercial',
          'garage',
          'warehouse',
          'storage',
        ] as const
      ).map((kind) => this.rows.get(kind) ?? defaultTypeSetting(kind)),
    );
  }

  find(kind: PropertyKind) {
    return Promise.resolve(this.rows.get(kind) ?? defaultTypeSetting(kind));
  }

  save(setting: PropertyTypeSetting) {
    this.rows.set(setting.kind, setting);
    return Promise.resolve();
  }
}

export class InMemoryPropertySettingsRepository implements PropertySettingsRepository {
  readonly rows = new Map<string, readonly GridColumn[]>([['gridColumns', []]]);

  gridColumns() {
    return Promise.resolve(this.rows.get('gridColumns') ?? []);
  }

  saveGridColumns(columns: readonly GridColumn[]) {
    this.rows.set('gridColumns', columns);
    return Promise.resolve();
  }
}

export class InMemoryFavoriteSearchRepository implements FavoriteSearchRepository {
  readonly rows = new Map<string, FavoriteSearchSnapshot>();

  findById(id: FavoriteSearchId) {
    const row = this.rows.get(id);
    return Promise.resolve(row ? FavoriteSearch.restore(row) : undefined);
  }

  findByName(userId: string, name: string) {
    const row = [...this.rows.values()].find(
      (r) => r.userId === userId && normalized(r.name) === normalized(name),
    );
    return Promise.resolve(row ? FavoriteSearch.restore(row) : undefined);
  }

  countByUser(userId: string) {
    return Promise.resolve([...this.rows.values()].filter((r) => r.userId === userId).length);
  }

  save(search: FavoriteSearch) {
    this.rows.set(search.id, search.toSnapshot());
    return Promise.resolve();
  }

  delete(id: FavoriteSearchId) {
    this.rows.delete(id);
    return Promise.resolve();
  }
}

/**
 * Vínculos de propietarios, con la clave `propiedad:cliente` y el autor. `clients` son los
 * clientes que pueden quedar como propietarios (existen y no están en la papelera).
 */
/** Los contactos y las oportunidades que existen, con su agente. */
export class InMemoryReservationParties implements ReservationParties {
  readonly clients = new Map<string, PartyOwnership>();
  readonly opportunities = new Map<string, PartyOwnership & { readonly clientId: string }>();

  client(clientId: string) {
    return Promise.resolve(this.clients.get(clientId));
  }

  opportunity(opportunityId: string) {
    return Promise.resolve(this.opportunities.get(opportunityId));
  }
}

export class InMemoryPropertyOwnerLinks implements PropertyOwnerLinks {
  readonly rows = new Map<string, string>();
  readonly clients = new Set<string>();

  add(propertyId: string, clientId: string, actorId: string) {
    const key = `${propertyId}:${clientId}`;
    if (!this.rows.has(key)) this.rows.set(key, actorId);
    return Promise.resolve();
  }

  remove(propertyId: string, clientId: string) {
    this.rows.delete(`${propertyId}:${clientId}`);
    return Promise.resolve();
  }

  hasAny(propertyId: string) {
    return this.count(propertyId).then((count) => count > 0);
  }

  has(propertyId: string, clientId: string) {
    return Promise.resolve(this.rows.has(`${propertyId}:${clientId}`));
  }

  count(propertyId: string) {
    return Promise.resolve(
      [...this.rows.keys()].filter((key) => key.startsWith(`${propertyId}:`)).length,
    );
  }

  isLinkable(clientId: string) {
    return Promise.resolve(this.clients.has(clientId));
  }
}

function isErrResult(value: unknown): boolean {
  return typeof value === 'object' && value !== null && 'ok' in value && value.ok === false;
}

export class InMemoryPropertiesUnitOfWork implements PropertiesUnitOfWork {
  readonly properties = new InMemoryPropertyRepository();
  readonly developments = new InMemoryDevelopmentRepository(this.properties);
  readonly unitImports = new InMemoryDevelopmentUnitImportRepository();
  readonly propertyImports = new InMemoryPropertyImportRepository();
  readonly locations = new InMemoryLocationRepository();
  readonly features = new InMemoryFeatureRepository();
  readonly customAttributes = new InMemoryCustomAttributeRepository();
  readonly tags = new InMemoryTagRepository();
  readonly tagGroups = new InMemoryTagGroupRepository(this.tags);
  readonly typeSettings = new InMemoryPropertyTypeSettingsRepository();
  readonly settings = new InMemoryPropertySettingsRepository();
  readonly favoriteSearches = new InMemoryFavoriteSearchRepository();
  readonly media = new InMemoryMediaItemRepository();
  readonly attachments = new InMemoryAttachmentRepository();
  readonly documents = new InMemoryPropertyDocumentRepository();
  readonly listDocuments = new InMemoryPropertyListDocumentRepository();
  readonly reservations = new InMemoryReservationRepository();
  readonly clientMerge = new FakePropertyClientMerge();
  readonly owners = new InMemoryPropertyOwnerLinks();
  readonly reservationParties = new InMemoryReservationParties();
  readonly events = new InMemoryEventPublisher();
  readonly audit = new InMemoryAuditLog();
  readonly idempotency = new InMemoryIdempotencyKeys();
  /** Cuántas transacciones corrieron (las acciones masivas van por lotes). */
  transactions = 0;

  private stores(): readonly Snapshotting[] {
    return [
      this.properties,
      this.developments,
      this.unitImports,
      this.propertyImports,
      this.locations,
      this.features,
      this.customAttributes,
      this.tags,
      this.tagGroups,
      this.typeSettings,
      this.settings,
      this.favoriteSearches,
      this.media,
      this.attachments,
      this.documents,
      this.listDocuments,
      this.reservations,
      this.owners,
      this.idempotency,
    ];
  }

  async run<T>(work: (tx: PropertiesTransaction) => Promise<T>): Promise<T> {
    this.transactions += 1;
    const backup = {
      stores: this.stores().map((store) => new Map(store.rows)),
      events: this.events.published.length,
      audit: this.audit.entries.length,
      priceChanges: this.properties.priceChanges.length,
      problems: this.unitImports.problems.length,
      propertyProblems: this.propertyImports.problems.length,
    };
    const rollback = () => {
      this.stores().forEach((store, index) => {
        store.rows.clear();
        for (const [key, value] of backup.stores[index] ?? []) store.rows.set(key, value);
      });
      this.events.published.splice(backup.events);
      this.audit.entries.splice(backup.audit);
      this.properties.priceChanges.splice(backup.priceChanges);
      this.unitImports.problems.splice(backup.problems);
      this.propertyImports.problems.splice(backup.propertyProblems);
    };
    try {
      const result = await work(this);
      if (isErrResult(result)) rollback();
      return result;
    } catch (error) {
      rollback();
      throw error;
    }
  }
}

/** Entrega códigos correlativos (`DEP0001`, `DEP0002`…), o falla si se lo configura así. */
export class FakeReferenceCodeAllocator implements ReferenceCodeAllocator {
  readonly requests: Parameters<ReferenceCodeAllocator['allocate']>[0][] = [];
  #next = 1;

  constructor(private readonly available = true) {}

  allocate(
    request: Parameters<ReferenceCodeAllocator['allocate']>[0],
  ): Promise<Result<string, ReferenceCodeUnavailableError>> {
    this.requests.push(request);
    if (!this.available) return Promise.resolve(err({ type: 'ReferenceCodeUnavailable' }));
    const code = `DEP${this.#next.toString().padStart(4, '0')}`;
    this.#next += 1;
    return Promise.resolve(ok(code));
  }
}

/** Fila del buscador con valores razonables; se pisan los campos que importan. */
export function aPanelItem(overrides: Partial<PanelPropertyListItem> = {}): PanelPropertyListItem {
  return {
    id: PROPERTY_ID,
    code: 'DEP0001',
    propertyType: 'apartment',
    status: 'draft',
    portalTitle: 'Departamento en venta en Palermo',
    publishAddress: 'Gurruchaga al 1800',
    floor: undefined,
    unit: undefined,
    developmentId: undefined,
    neighborhood: 'Palermo',
    city: 'CABA',
    province: 'CABA',
    operations: [{ operation: 'sale', currency: 'USD', priceCents: 12_000_000n }],
    attributes: {
      rooms: 3,
      bedrooms: 2,
      bathrooms: 1,
      parkingSpaces: undefined,
      ageYears: 10,
      surfaceTotalM2: 70,
      surfaceCoveredM2: 65,
    },
    cover: undefined,
    coordinates: undefined,
    producerUserId: PRODUCER_ID,
    createdAt: new Date('2026-09-01T12:00:00Z'),
    updatedAt: new Date('2026-09-20T12:00:00Z'),
    deletedAt: undefined,
    deletedBy: undefined,
    ...overrides,
  };
}

/**
 * Devuelve las filas dadas y registra con qué criterio se la llamó. Con `ids` en el criterio,
 * devuelve solo esas: alcanza para probar selecciones, no el SQL de los filtros.
 */
export class StubPanelPropertyListQuery implements PanelPropertyListQuery {
  readonly calls: PanelPropertyListCriteria[] = [];
  readonly mapCalls: { readonly area: BoundingBox; readonly limit: number }[] = [];

  constructor(private readonly slice: PageSlice<PanelPropertyListItem> = { items: [], total: 0 }) {}

  private matching(criteria: PanelPropertyFilterCriteria): readonly PanelPropertyListItem[] {
    const { ids, codes } = criteria;
    return this.slice.items.filter(
      (i) =>
        (ids === undefined || ids.includes(i.id)) &&
        (codes === undefined || codes.includes(i.code)),
    );
  }

  search(criteria: PanelPropertyListCriteria) {
    this.calls.push(criteria);
    if (criteria.ids === undefined && criteria.codes === undefined) {
      return Promise.resolve(this.slice);
    }
    const items = this.matching(criteria);
    return Promise.resolve({
      items: items.slice(criteria.offset, criteria.offset + criteria.limit),
      total: items.length,
    });
  }

  matchingIds(
    criteria: PanelPropertyFilterCriteria,
    page: { readonly afterId: string | undefined; readonly limit: number },
  ) {
    const { afterId } = page;
    const items = [...this.matching(criteria)]
      .sort((a, b) => a.id.localeCompare(b.id))
      .filter((item) => afterId === undefined || item.id > afterId)
      .slice(0, page.limit)
      .map((item) => ({ id: item.id, code: item.code }));
    return Promise.resolve(items);
  }

  count(criteria: PanelPropertyFilterCriteria) {
    return Promise.resolve(
      criteria.ids === undefined ? this.slice.total : this.matching(criteria).length,
    );
  }

  mapPins(_criteria: PanelPropertyFilterCriteria, area: BoundingBox, limit: number) {
    this.mapCalls.push({ area, limit });
    return Promise.resolve({ items: this.slice.items.slice(0, limit), total: this.slice.total });
  }
}

export class InMemoryUserNames implements UserNames {
  constructor(private readonly users: ReadonlyMap<string, string> = new Map()) {}

  names(ids: readonly string[]) {
    return Promise.resolve(
      new Map(
        ids.flatMap((id) => {
          const name = this.users.get(id);
          return name === undefined ? [] : [[id, name] as const];
        }),
      ),
    );
  }
}

/** Contactos de sucursales y usuarios para los PDF; sin sucursal, la casa central (`main`). */
export class InMemoryDocumentContacts implements DocumentContacts {
  constructor(
    readonly branches: ReadonlyMap<string, DocumentContact> = new Map(),
    readonly users: ReadonlyMap<string, DocumentContact> = new Map(),
  ) {}

  branch(branchId: string | undefined) {
    return Promise.resolve(this.branches.get(branchId ?? 'main') ?? this.branches.get('main'));
  }

  user(userId: string) {
    return Promise.resolve(this.users.get(userId));
  }
}

/** Usuarios activos con su sucursal. */
export class InMemoryProducers implements Producers {
  constructor(
    private readonly users: ReadonlyMap<
      string,
      { readonly branchId: string | undefined }
    > = new Map(),
  ) {}

  find(userId: string) {
    return Promise.resolve(this.users.get(userId));
  }
}

/** Devuelve siempre la misma respuesta y registra las direcciones que se le pidieron. */
export class FakeGeocoder implements Geocoder {
  readonly requests: Parameters<Geocoder['locate']>[0][] = [];

  constructor(
    private readonly answer: Result<GeocodedAddress | undefined, GeocodingFailedError> = ok(
      undefined,
    ),
  ) {}

  locate(request: Parameters<Geocoder['locate']>[0]) {
    this.requests.push(request);
    return Promise.resolve(this.answer);
  }
}

/** Contesta siempre lo mismo y guarda los pedidos que recibió. */
export class FakeDescriptionWriter implements PropertyDescriptionWriter {
  readonly prompts: DescriptionPrompt[] = [];

  constructor(
    private readonly answer: Result<
      string,
      DescriptionWriterFailedError | DescriptionWriterUnavailableError
    > = ok('Un departamento luminoso.\n\nCerca de todo.'),
  ) {}

  write(prompt: DescriptionPrompt) {
    this.prompts.push(prompt);
    return Promise.resolve(this.answer);
  }
}

/** Junta las filas que recibiría la planilla, sin armar ningún archivo. */
export class FakeExportWriter implements PropertyExportWriter {
  readonly rows: PropertyExportRow[] = [];
  format: PropertyExportFormat | undefined;

  write(
    format: PropertyExportFormat,
    batches: AsyncIterable<readonly PropertyExportRow[]>,
  ): ExportFile {
    this.format = format;
    const rows = this.rows;
    async function* body(): AsyncIterable<Uint8Array> {
      for await (const batch of batches) {
        rows.push(...batch);
        yield new Uint8Array();
      }
    }
    return { filename: `propiedades.${format}`, contentType: 'text/plain', body: body() };
  }
}

/** Los detalles de la planilla por propiedad; el propietario sale solo si se pide. */
export class InMemoryPropertyExportDetails implements PropertyExportDetailsQuery {
  readonly requests: { readonly ids: readonly string[]; readonly includeOwners: boolean }[] = [];

  constructor(private readonly rows: ReadonlyMap<string, PropertyExportDetails> = new Map()) {}

  details(propertyIds: readonly string[], options: { readonly includeOwners: boolean }) {
    this.requests.push({ ids: propertyIds, includeOwners: options.includeOwners });
    const found = new Map<string, PropertyExportDetails>();
    for (const id of propertyIds) {
      const row = this.rows.get(id);
      if (row !== undefined) {
        found.set(id, options.includeOwners ? row : { ...row, owner: undefined });
      }
    }
    return Promise.resolve(found);
  }
}

/** Devuelve páginas vacías y registra los criterios: las queries de catálogo son SQL en infra. */
export class StubPropertyCatalogQuery implements PropertyCatalogQuery {
  readonly calls: { readonly method: string; readonly criteria: unknown }[] = [];
  typeSettingRows: readonly PropertyTypeSetting[] = [];
  gridColumnRows: readonly GridColumn[] = [];
  /** Lo que devuelve `listFeatures`, filtrado por tipo y paginado. */
  featureRows: readonly FeatureRow[] = [];
  /** Los pedidos a `listFeatures`, con su tipo. */
  readonly featureRequests: Parameters<PropertyCatalogQuery['listFeatures']>[0][] = [];

  private empty<T>(method: string, criteria: unknown): Promise<PageSlice<T>> {
    this.calls.push({ method, criteria });
    return Promise.resolve({ items: [], total: 0 });
  }

  /** Lo que devuelve `searchLocations`, tal cual (sin filtrar). */
  locationRows: readonly Omit<LocationRow, 'place'>[] = [];

  searchLocations(criteria: Parameters<PropertyCatalogQuery['searchLocations']>[0]) {
    this.calls.push({ method: 'searchLocations', criteria });
    return Promise.resolve({ items: this.locationRows, total: this.locationRows.length });
  }

  /** Lo que devuelve `relatedLocationIds` por cada ubicación pedida (además de ella misma). */
  relatedLocations: ReadonlyMap<string, readonly string[]> = new Map();

  relatedLocationIds(ids: readonly string[], limit: number) {
    this.calls.push({ method: 'relatedLocationIds', criteria: { ids, limit } });
    const related = ids.flatMap((id) => [id, ...(this.relatedLocations.get(id) ?? [])]);
    return Promise.resolve([...new Set(related)].slice(0, limit));
  }

  listFeatures(criteria: Parameters<PropertyCatalogQuery['listFeatures']>[0]) {
    this.calls.push({ method: 'listFeatures', criteria });
    this.featureRequests.push(criteria);
    const rows = this.featureRows.filter((row) => row.kind === criteria.kind);
    return Promise.resolve({
      items: rows.slice(criteria.offset, criteria.offset + criteria.limit),
      total: rows.length,
    });
  }

  listCustomAttributes(criteria: Parameters<PropertyCatalogQuery['listCustomAttributes']>[0]) {
    return this.empty<never>('listCustomAttributes', criteria);
  }

  listTagGroups(criteria: Parameters<PropertyCatalogQuery['listTagGroups']>[0]) {
    return this.empty<never>('listTagGroups', criteria);
  }

  searchTags(criteria: Parameters<PropertyCatalogQuery['searchTags']>[0]) {
    return this.empty<never>('searchTags', criteria);
  }

  listFavoriteSearches(criteria: Parameters<PropertyCatalogQuery['listFavoriteSearches']>[0]) {
    return this.empty<never>('listFavoriteSearches', criteria);
  }

  typeSettings() {
    return Promise.resolve(this.typeSettingRows);
  }

  gridColumns() {
    return Promise.resolve(this.gridColumnRows);
  }
}

// ---------- Multimedia y archivos ----------

export class InMemoryMediaItemRepository implements MediaItemRepository {
  readonly rows = new Map<string, MediaItemSnapshot>();

  findById(id: MediaItemId) {
    const row = this.rows.get(id);
    return Promise.resolve(row ? MediaItem.restore(row) : undefined);
  }

  listForOwner(owner: MediaOwner) {
    return Promise.resolve(
      [...this.rows.values()]
        .filter((row) => sameOwner(row.owner, owner))
        .sort((a, b) => a.position - b.position)
        .map((row) => MediaItem.restore(row)),
    );
  }

  listPropertyCovers(after: MediaItemId | undefined, limit: number) {
    return Promise.resolve(
      [...this.rows.values()]
        .filter((row) => row.isCover && row.owner.kind === 'property')
        .filter((row) => after === undefined || row.id > after)
        .sort((a, b) => (a.id < b.id ? -1 : 1))
        .slice(0, limit)
        .map((row) => MediaItem.restore(row)),
    );
  }

  count(owner: MediaOwner) {
    return Promise.resolve([...this.rows.values()].filter((r) => sameOwner(r.owner, owner)).length);
  }

  nextPosition(owner: MediaOwner) {
    const positions = [...this.rows.values()]
      .filter((row) => sameOwner(row.owner, owner))
      .map((row) => row.position);
    return Promise.resolve(Math.max(-1, ...positions) + 1);
  }

  save(item: MediaItem) {
    this.rows.set(item.id, item.toSnapshot());
    return Promise.resolve();
  }

  delete(id: MediaItemId) {
    this.rows.delete(id);
    return Promise.resolve();
  }
}

export class InMemoryAttachmentRepository implements AttachmentRepository {
  readonly rows = new Map<string, AttachmentSnapshot>();

  findById(id: AttachmentId) {
    const row = this.rows.get(id);
    return Promise.resolve(row ? Attachment.restore(row) : undefined);
  }

  save(attachment: Attachment) {
    this.rows.set(attachment.id, attachment.toSnapshot());
    return Promise.resolve();
  }
}

/** Devuelve variantes de un byte con medidas fijas; con `invalid`, falla como una imagen dañada. */
/** Agrega el banner (o un byte 0xbb si es el de fábrica) al final de la foto. */
export class FakeReservedBannerRenderer implements ReservedBannerRenderer {
  invalid = false;
  readonly requests: Parameters<ReservedBannerRenderer['render']>[0][] = [];

  render(input: Parameters<ReservedBannerRenderer['render']>[0]) {
    this.requests.push(input);
    if (this.invalid) return Promise.resolve(err({ type: 'InvalidImage' as const }));
    return Promise.resolve(ok(new Uint8Array([...input.photo, ...(input.banner ?? [0xbb])])));
  }
}

export class FakeImageVariantGenerator implements ImageVariantGenerator {
  invalid = false;
  readonly requests: Parameters<ImageVariantGenerator['generate']>[0][] = [];

  generate(input: Parameters<ImageVariantGenerator['generate']>[0]) {
    this.requests.push(input);
    if (this.invalid) return Promise.resolve(err({ type: 'InvalidImage' as const }));
    return Promise.resolve(
      ok({
        thumbnail: new Uint8Array([1]),
        web: new Uint8Array([2]),
        width: 1600,
        height: 1200,
      }),
    );
  }
}

/** Lee las filas de los repositorios en memoria, como lo haría el SQL de la galería y los archivos. */
export class InMemoryMediaQuery implements MediaQuery {
  constructor(
    private readonly media: InMemoryMediaItemRepository,
    private readonly attachments: InMemoryAttachmentRepository,
  ) {}

  listMedia(criteria: Parameters<MediaQuery['listMedia']>[0]) {
    const rows = [...this.media.rows.values()]
      .filter((row) => sameOwner(row.owner, criteria.owner))
      .filter((row) =>
        criteria.kind === undefined
          ? true
          : criteria.kind === 'images'
            ? row.kind === 'photo' || row.kind === 'floor_plan'
            : row.kind === 'video' || row.kind === 'tour_360',
      )
      .sort((a, b) => a.position - b.position);
    return Promise.resolve({
      items: rows.slice(criteria.offset, criteria.offset + criteria.limit).map((row) => ({
        id: row.id,
        kind: row.kind,
        position: row.position,
        isCover: row.isCover,
        showOnWeb: row.showOnWeb,
        includeInPdf: row.includeInPdf,
        rotation: row.rotation,
        description: row.description,
        externalUrl: row.externalUrl,
        width: row.width,
        height: row.height,
        processing: row.processing,
        hasThumbnail: row.variants.thumbnail !== undefined,
        createdAt: row.createdAt,
      })),
      total: rows.length,
    });
  }

  listAttachments(criteria: Parameters<MediaQuery['listAttachments']>[0]) {
    const direction = criteria.sort.direction === 'asc' ? 1 : -1;
    const rows = [...this.attachments.rows.values()]
      .filter((row) => sameOwner(row.owner, criteria.owner) && row.deletedAt === undefined)
      .sort((a, b) =>
        criteria.sort.field === 'name'
          ? a.name.localeCompare(b.name) * direction
          : (a.createdAt.getTime() - b.createdAt.getTime()) * direction,
      );
    return Promise.resolve({
      items: rows.slice(criteria.offset, criteria.offset + criteria.limit).map((row) => ({
        id: row.id,
        name: row.name,
        mimeType: row.mimeType,
        sizeBytes: row.sizeBytes,
        showOnWeb: row.showOnWeb,
        uploadedBy: row.uploadedBy,
        createdAt: row.createdAt,
      })),
      total: rows.length,
    });
  }
}

// ---------- Ficha: lectura, documentos ----------

export class InMemoryPropertyDocumentRepository implements PropertyDocumentRepository {
  readonly rows = new Map<string, PropertyDocumentSnapshot>();

  findById(id: PropertyDocumentId) {
    const row = this.rows.get(id);
    return Promise.resolve(row ? PropertyDocument.restore(row) : undefined);
  }

  save(document: PropertyDocument) {
    this.rows.set(document.id, document.toSnapshot());
    return Promise.resolve();
  }
}

export class InMemoryPropertyDocumentQuery implements PropertyDocumentQuery {
  constructor(private readonly documents: InMemoryPropertyDocumentRepository) {}

  list(criteria: Parameters<PropertyDocumentQuery['list']>[0]) {
    const rows = [...this.documents.rows.values()]
      .filter((row) => row.propertyId === criteria.propertyId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    return Promise.resolve({
      items: rows.slice(criteria.offset, criteria.offset + criteria.limit).map((row) => ({
        id: row.id,
        kind: row.kind,
        status: row.status,
        period: row.period,
        layout: row.layout,
        orientation: row.showcase?.orientation,
        error: row.error,
        requestedBy: row.requestedBy,
        createdAt: row.createdAt,
      })),
      total: rows.length,
    });
  }
}

export class InMemoryPropertyListDocumentRepository implements PropertyListDocumentRepository {
  readonly rows = new Map<string, PropertyListDocumentSnapshot>();

  findById(id: PropertyListDocumentId) {
    const row = this.rows.get(id);
    return Promise.resolve(row ? PropertyListDocument.restore(row) : undefined);
  }

  save(document: PropertyListDocument) {
    this.rows.set(document.id, document.toSnapshot());
    return Promise.resolve();
  }
}

/** Registra las fichas que se le pidió imprimir (ya recorridas) y devuelve un PDF de mentira. */
export class FakeSheetRenderer implements PropertySheetRenderer {
  readonly rendered: (Omit<PropertySheetsContent, 'sheets'> & {
    readonly sheets: readonly PropertySheet[];
  })[] = [];
  fail = false;

  async render(content: PropertySheetsContent) {
    const sheets: PropertySheet[] = [];
    for await (const sheet of content.sheets) sheets.push(sheet);
    if (this.fail) throw new Error('react-pdf exploded');
    this.rendered.push({ ...content, sheets });
    return new Uint8Array([0x25, 0x50, 0x44, 0x46]);
  }
}

/** Guarda lo que se le pidió imprimir; con `fail`, explota como react-pdf. */
export class FakeShowcaseRenderer implements ShowcaseRenderer {
  readonly rendered: ShowcaseContent[] = [];
  fail = false;

  render(content: ShowcaseContent) {
    if (this.fail) return Promise.reject(new Error('react-pdf exploded'));
    this.rendered.push(content);
    return Promise.resolve(new Uint8Array([0x25, 0x50, 0x44, 0x46]));
  }
}

/** Registra lo que se le pidió imprimir y devuelve un PDF de mentira. */
export class FakeAppraisalSheetRenderer implements AppraisalSheetRenderer {
  readonly rendered: AppraisalSheetContent[] = [];

  render(content: AppraisalSheetContent) {
    this.rendered.push(content);
    return Promise.resolve(new Uint8Array([0x25, 0x50, 0x44, 0x46]));
  }
}

/** Los propietarios cargados, por ID de cliente. */
export class InMemoryOwnerContacts implements OwnerContacts {
  readonly requested: string[] = [];

  constructor(private readonly contacts: ReadonlyMap<string, OwnerContact> = new Map()) {}

  find(clientId: string) {
    this.requested.push(clientId);
    return Promise.resolve(this.contacts.get(clientId));
  }
}

/** Un mapa de mentira; con `down`, el servicio no responde. */
export class FakeStaticMaps implements StaticMaps {
  readonly requested: { readonly latitude: number; readonly longitude: number }[] = [];
  down = false;

  render(point: { readonly latitude: number; readonly longitude: number }) {
    this.requested.push(point);
    return Promise.resolve(this.down ? undefined : new Uint8Array([0x89, 0x50, 0x4e, 0x47]));
  }
}

/** Registra lo que se le pidió imprimir y devuelve un PDF de mentira. */
export class FakeOwnerReportRenderer implements OwnerReportRenderer {
  readonly rendered: OwnerReportContent[] = [];
  fail = false;

  render(content: OwnerReportContent) {
    if (this.fail) return Promise.reject(new Error('react-pdf exploded'));
    this.rendered.push(content);
    return Promise.resolve(new Uint8Array([0x25, 0x50, 0x44, 0x46]));
  }
}

export class StubOwnerReports implements OwnerReports {
  report: OwnerReport | undefined = {
    from: '2026-09-01',
    to: '2026-09-30',
    publications: [],
    emailSends: 2,
    whatsappSends: 3,
    inquiries: 4,
    inquiriesByChannel: [
      { channel: 'web_form', inquiries: 3 },
      { channel: 'zonaprop', inquiries: 1 },
    ],
    interested: 1,
    portalViews: 0,
    portalContacts: 0,
    monthly: [{ month: '2026-09', emailSends: 2, whatsappSends: 3, inquiries: 4 }],
    windows: {
      last15Days: { emailSends: 1, whatsappSends: 1, inquiries: 2 },
      last30Days: { emailSends: 2, whatsappSends: 3, inquiries: 4 },
      sinceCreation: { emailSends: 5, whatsappSends: 6, inquiries: 9, from: '2026-03-10' },
    },
  };
  readonly requested: Parameters<OwnerReports['build']>[1][] = [];

  build(_propertyId: string, period: Parameters<OwnerReports['build']>[1]) {
    this.requested.push(period);
    return Promise.resolve(this.report);
  }
}

/** Nombres fijos para los catálogos: alcanza para armar la ficha en los tests. */
export class StubPropertyDetailLookups implements PropertyDetailLookups {
  owners_: { id: string; name: string }[] = [];
  definitions: Omit<PanelPropertyCustomAttribute, 'value'>[] = [];

  locationPath(locationId: string) {
    return Promise.resolve([{ id: locationId, name: 'Palermo', kind: 'neighborhood' }]);
  }

  features(ids: readonly string[]) {
    return Promise.resolve(
      ids.map((id) => ({ id, kind: 'amenity', key: `amenity-item-${id}`, name: `Ítem ${id}` })),
    );
  }

  tags(ids: readonly string[]) {
    return Promise.resolve(ids.map((id) => ({ id, name: `Etiqueta ${id}`, groupName: undefined })));
  }

  customAttributes() {
    return Promise.resolve(this.definitions);
  }

  owners() {
    return Promise.resolve(this.owners_);
  }

  cover() {
    return Promise.resolve(undefined);
  }

  /** Portadas de emprendimientos, por ID. */
  developmentCovers_ = new Map<string, { mediaId: string; hasThumbnail: boolean }>();

  developmentCover(developmentId: string) {
    return Promise.resolve(this.developmentCovers_.get(developmentId));
  }

  counts() {
    return Promise.resolve({ media: 0, attachments: 0 });
  }

  createdBy() {
    return Promise.resolve(PRODUCER_ID);
  }

  /** Emprendimientos conocidos, por ID. */
  developments_ = new Map<string, DevelopmentRef>();
  /** Clientes conocidos, por ID. */
  clients_ = new Map<string, string>();

  development(developmentId: string) {
    return Promise.resolve(this.developments_.get(developmentId));
  }

  clientName(clientId: string) {
    return Promise.resolve(this.clients_.get(clientId));
  }
}

// ---------- Emprendimientos (#7) ----------

export const DEVELOPMENT_ID = '00000000-0000-7000-8000-0000000000e1';

/** Agente con su cartera de emprendimientos: los ve, crea, edita los propios y suma unidades. */
export const TEST_DEVELOPER = Actor.user(PRODUCER_ID, [
  'developments:read',
  'developments:create',
  'developments:update',
  'properties:read',
  'properties:create',
  'audit:read',
])
  .withBranch(BRANCH_ID)
  .withCorrelation('req-2');
/** Gerente: edita y borra los emprendimientos de todos. */
export const TEST_DEVELOPMENTS_MANAGER = Actor.user(OTHER_USER_ID, [
  'developments:*',
  'properties:*',
  'audit:*',
]);

function unwrapDevelopmentId(raw: string): DevelopmentId {
  const id = parseId<'Development'>(raw);
  if (id.isErr()) throw new Error('Invalid test fixture');
  return id.value;
}

export function developmentSnapshot(
  overrides: Partial<Omit<DevelopmentSnapshot, 'id'>> & { readonly id?: string } = {},
): DevelopmentSnapshot {
  const { id, ...rest } = overrides;
  return {
    id: unwrapDevelopmentId(id ?? DEVELOPMENT_ID),
    code: 'EMP0001',
    slug: 'torre-gurruchaga-emp0001',
    name: 'Torre Gurruchaga',
    kind: 'building',
    status: 'loading',
    constructionStatus: undefined,
    deliveryDate: undefined,
    privateAddress: 'Gurruchaga 1834',
    publishAddress: 'Gurruchaga al 1800',
    portalTitle: 'Torre Gurruchaga',
    locationId: undefined,
    coordinates: undefined,
    developerName: undefined,
    commercialContactClientId: undefined,
    websiteUrl: undefined,
    description: '',
    financingDetails: undefined,
    deal: EMPTY_DEVELOPMENT_DEAL,
    featureIds: [],
    tagIds: [],
    producerUserId: PRODUCER_ID,
    branchId: BRANCH_ID,
    chances: [],
    inquiryRouteCursor: 0n,
    featured: false,
    deletedAt: undefined,
    deletedBy: undefined,
    createdAt: new Date('2026-09-01T12:00:00Z'),
    updatedAt: new Date('2026-09-01T12:00:00Z'),
    ...rest,
  };
}

export class InMemoryDevelopmentRepository implements DevelopmentRepository {
  readonly rows = new Map<string, DevelopmentSnapshot>();
  readonly savedBy = new Map<string, string>();

  constructor(private readonly properties: InMemoryPropertyRepository) {}

  moveOwnerBranch(move: OwnerBranchMove) {
    const moved = [...this.rows.values()]
      .filter((row) => row.producerUserId === move.ownerId && row.branchId === move.fromBranchId)
      .slice(0, move.limit);
    for (const row of moved) {
      this.rows.set(row.id, { ...row, branchId: move.toBranchId, updatedAt: move.now });
    }
    return Promise.resolve(moved.map((row) => row.id));
  }

  findIdsByProducer(batch: OwnedBatch) {
    const ids = [...this.rows.values()]
      .filter((row) => row.producerUserId === batch.ownerId && row.deletedAt === undefined)
      .map((row) => row.id)
      .filter((id) => batch.afterId === undefined || id > batch.afterId)
      .sort()
      .slice(0, batch.limit);
    return Promise.resolve(ids);
  }

  findById(id: DevelopmentId) {
    const row = this.rows.get(id);
    return Promise.resolve(row ? Development.restore(row) : undefined);
  }

  findByCode(code: string) {
    const row = [...this.rows.values()].find((development) => development.code === code);
    return Promise.resolve(row ? Development.restore(row) : undefined);
  }

  findFeatured() {
    const row = [...this.rows.values()].find((development) => development.featured);
    return Promise.resolve(row ? Development.restore(row) : undefined);
  }

  countActiveUnits(id: DevelopmentId) {
    const units = [...this.properties.rows.values()].filter(
      (property) => property.developmentId === id && property.deletedAt === undefined,
    );
    return Promise.resolve(units.length);
  }

  countAvailableUnits(id: DevelopmentId) {
    const units = [...this.properties.rows.values()].filter(
      (property) =>
        property.developmentId === id &&
        property.deletedAt === undefined &&
        property.status === 'available',
    );
    return Promise.resolve(units.length);
  }

  save(development: Development, actorId: string) {
    this.rows.set(development.id, development.toSnapshot());
    this.savedBy.set(development.id, actorId);
    return Promise.resolve();
  }
}

/** Entrega códigos correlativos de emprendimiento (`EMP0001`…), o falla si se lo configura así. */
export class FakeDevelopmentCodeAllocator implements DevelopmentCodeAllocator {
  readonly requests: Parameters<DevelopmentCodeAllocator['allocate']>[0][] = [];
  #next = 1;

  constructor(private readonly available = true) {}

  allocate(
    request: Parameters<DevelopmentCodeAllocator['allocate']>[0],
  ): Promise<Result<string, ReferenceCodeUnavailableError>> {
    this.requests.push(request);
    if (!this.available) return Promise.resolve(err({ type: 'ReferenceCodeUnavailable' }));
    const code = `EMP${this.#next.toString().padStart(4, '0')}`;
    this.#next += 1;
    return Promise.resolve(ok(code));
  }
}

/** Fila del listado con valores razonables; se pisan los campos que importan. */
export function aDevelopmentItem(
  overrides: Partial<DevelopmentListItem> = {},
): DevelopmentListItem {
  return {
    id: DEVELOPMENT_ID,
    code: 'EMP0001',
    name: 'Torre Gurruchaga',
    developmentType: 'building',
    status: 'marketing',
    constructionStatus: 'under_construction',
    publishAddress: 'Gurruchaga al 1800',
    deliveryDate: '2027-12-01',
    websiteUrl: undefined,
    cover: undefined,
    tags: [],
    unitCount: 0,
    updatedAt: new Date('2026-09-01T12:00:00Z'),
    deletedAt: undefined,
    deletedBy: undefined,
    ...overrides,
  };
}

export class StubDevelopmentListQuery implements DevelopmentListQuery {
  readonly calls: DevelopmentListCriteria[] = [];

  constructor(private readonly slice: PageSlice<DevelopmentListItem> = { items: [], total: 0 }) {}

  search(criteria: DevelopmentListCriteria) {
    this.calls.push(criteria);
    return Promise.resolve(this.slice);
  }

  readonly mapCalls: {
    readonly criteria: DevelopmentFilterCriteria;
    readonly area: BoundingBox;
    readonly limit: number;
  }[] = [];
  pins: PageSlice<DevelopmentMapPin> = { items: [], total: 0 };

  mapPins(criteria: DevelopmentFilterCriteria, area: BoundingBox, limit: number) {
    this.mapCalls.push({ criteria, area, limit });
    return Promise.resolve(this.pins);
  }
}

// ---------- Excel de unidades ----------

export class InMemoryDevelopmentUnitImportRepository implements DevelopmentUnitImportRepository {
  readonly rows = new Map<string, DevelopmentUnitImportSnapshot>();
  readonly problems: (UnitImportRowProblem & { readonly importId: string })[] = [];
  readonly savedBy = new Map<string, string>();

  findById(id: DevelopmentUnitImportId) {
    const row = this.rows.get(id);
    return Promise.resolve(row && DevelopmentUnitImport.restore(row));
  }

  save(job: DevelopmentUnitImport, actorId: string) {
    this.rows.set(job.id, job.toSnapshot());
    this.savedBy.set(job.id, actorId);
    return Promise.resolve();
  }

  addProblem(importId: DevelopmentUnitImportId, problem: UnitImportRowProblem) {
    this.problems.push({ importId, ...problem });
    return Promise.resolve();
  }
}

function toUnitImportItem(snapshot: DevelopmentUnitImportSnapshot): DevelopmentUnitImportItem {
  const {
    storageKey: _key,
    mapping: _mapping,
    canMarkAvailable: _canMarkAvailable,
    updatedAt: _updatedAt,
    ...item
  } = snapshot;
  return item;
}

/** El historial de importaciones de unidades sobre el repositorio en memoria. */
export class InMemoryDevelopmentUnitImportQuery implements DevelopmentUnitImportQuery {
  constructor(private readonly imports: InMemoryDevelopmentUnitImportRepository) {}

  list(query: Parameters<DevelopmentUnitImportQuery['list']>[0]) {
    const sorted = [...this.imports.rows.values()]
      .filter((row) => row.developmentId === query.developmentId)
      .sort(
        (a, b) =>
          (a.createdAt.getTime() - b.createdAt.getTime()) * (query.direction === 'asc' ? 1 : -1),
      );
    return Promise.resolve({
      items: sorted.slice(query.offset, query.offset + query.limit).map(toUnitImportItem),
      total: sorted.length,
    });
  }

  find(importId: string) {
    const row = this.imports.rows.get(importId);
    return Promise.resolve(row && toUnitImportItem(row));
  }

  problems(query: Parameters<DevelopmentUnitImportQuery['problems']>[0]) {
    const sorted = this.imports.problems
      .filter((problem) => problem.importId === query.importId)
      .sort((a, b) => (a.rowNumber - b.rowNumber) * (query.direction === 'asc' ? 1 : -1));
    return Promise.resolve({
      items: sorted
        .slice(query.offset, query.offset + query.limit)
        .map(({ importId: _importId, ...problem }) => problem),
      total: sorted.length,
    });
  }
}

// ---------- Importación de propiedades de Tokko ----------

export class InMemoryPropertyImportRepository implements PropertyImportRepository {
  readonly rows = new Map<string, PropertyImportSnapshot>();
  readonly problems: (PropertyImportRowProblem & { readonly importId: string })[] = [];

  findById(id: PropertyImportId) {
    const row = this.rows.get(id);
    return Promise.resolve(row && PropertyImport.restore(row));
  }

  save(job: PropertyImport) {
    this.rows.set(job.id, job.toSnapshot());
    return Promise.resolve();
  }

  hasActiveApiImport() {
    return Promise.resolve(
      [...this.rows.values()].some(
        (row) => row.source === 'api' && (row.status === 'pending' || row.status === 'running'),
      ),
    );
  }

  addProblem(importId: PropertyImportId, problem: PropertyImportRowProblem) {
    this.problems.push({ importId, ...problem });
    return Promise.resolve();
  }
}

/**
 * La API de Tokko en memoria: el listado, las fotos por URL y, para probar los cortes, desde qué
 * posición deja de responder.
 */
export class FakeTokkoPropertySource implements TokkoPropertySource {
  readonly pages: { readonly offset: number; readonly limit: number }[] = [];
  readonly developmentPages: { readonly offset: number; readonly limit: number }[] = [];
  readonly downloads: string[] = [];
  /** Desde esta posición del listado, Tokko no responde. */
  unavailableFrom: number | undefined;
  /** Tokko no responde el listado de emprendimientos. */
  developmentsUnavailable = false;

  constructor(
    readonly properties: TokkoApiProperty[] = [],
    readonly photos = new Map<string, DownloadedPhoto>(),
    readonly developmentList: TokkoApiDevelopment[] = [],
  ) {}

  developments(offset: number, limit: number) {
    this.developmentPages.push({ offset, limit });
    if (this.developmentsUnavailable) {
      return Promise.resolve(err({ type: 'TokkoUnavailable' as const }));
    }
    return Promise.resolve(
      ok({
        total: this.developmentList.length,
        developments: this.developmentList.slice(offset, offset + limit),
      }),
    );
  }

  page(offset: number, limit: number) {
    this.pages.push({ offset, limit });
    if (this.unavailableFrom !== undefined && offset >= this.unavailableFrom) {
      return Promise.resolve(err({ type: 'TokkoUnavailable' as const }));
    }
    return Promise.resolve(
      ok({
        total: this.properties.length,
        properties: this.properties.slice(offset, offset + limit),
      }),
    );
  }

  photo(url: string) {
    this.downloads.push(url);
    const photo = this.photos.get(url);
    return Promise.resolve(photo ? ok(photo) : err({ type: 'PhotoUnavailable' as const }));
  }
}

function toPropertyImportItem(snapshot: PropertyImportSnapshot): PropertyImportItem {
  const { storageKey: _key, columns: _columns, updatedAt: _updatedAt, ...item } = snapshot;
  return item;
}

/** El historial de importaciones de propiedades sobre el repositorio en memoria. */
export class InMemoryPropertyImportQuery implements PropertyImportQuery {
  constructor(private readonly imports: InMemoryPropertyImportRepository) {}

  list(query: Parameters<PropertyImportQuery['list']>[0]) {
    const sorted = [...this.imports.rows.values()].sort(
      (a, b) =>
        (a.createdAt.getTime() - b.createdAt.getTime()) * (query.direction === 'asc' ? 1 : -1),
    );
    return Promise.resolve({
      items: sorted.slice(query.offset, query.offset + query.limit).map(toPropertyImportItem),
      total: sorted.length,
    });
  }

  find(importId: string) {
    const row = this.imports.rows.get(importId);
    return Promise.resolve(row && toPropertyImportItem(row));
  }

  problems(query: Parameters<PropertyImportQuery['problems']>[0]) {
    const sorted = this.imports.problems
      .filter((problem) => problem.importId === query.importId)
      .sort((a, b) => (a.rowNumber - b.rowNumber) * (query.direction === 'asc' ? 1 : -1));
    return Promise.resolve({
      items: sorted
        .slice(query.offset, query.offset + query.limit)
        .map(({ importId: _importId, ...problem }) => problem),
      total: sorted.length,
    });
  }
}

/**
 * Productores, emprendimientos y propietarios para la importación de Tokko. Los propietarios se
 * buscan por ID de Tokko, teléfono o email (sin validar el formato: eso lo hace contactos) y se
 * crean con un ID correlativo; uno sin teléfono, email ni ID de Tokko no se vincula.
 */
export class FakePropertyImportDirectory implements PropertyImportDirectory {
  readonly owners: (ImportOwner & { readonly clientId: string })[] = [];
  readonly producerSearches: string[] = [];

  constructor(
    readonly producers: readonly ImportProducerCandidate[] = [],
    readonly developmentsByName: readonly ImportDevelopmentCandidate[] = [],
  ) {}

  searchProducers(name: string) {
    this.producerSearches.push(name);
    const key = name.toLowerCase();
    return Promise.resolve(this.producers.filter((p) => p.name.toLowerCase().includes(key)));
  }

  searchDevelopments(name: string) {
    const key = name.toLowerCase();
    return Promise.resolve(
      this.developmentsByName.filter((d) => d.name.toLowerCase().includes(key)),
    );
  }

  findOrCreateOwner(owner: ImportOwner) {
    const noContact = owner.phone === undefined && owner.email === undefined;
    if (noContact && owner.tokkoId === undefined) return Promise.resolve(undefined);
    const existing = this.owners.find(
      (o) =>
        (owner.tokkoId !== undefined && o.tokkoId === owner.tokkoId) ||
        (owner.phone !== undefined && o.phone === owner.phone) ||
        (owner.email !== undefined && o.email === owner.email),
    );
    if (existing) return Promise.resolve({ clientId: existing.clientId });
    const clientId = `00000000-0000-7000-8000-0000000c${String(this.owners.length + 1).padStart(4, '0')}`;
    this.owners.push({ ...owner, clientId });
    return Promise.resolve({ clientId });
  }
}

/** Junta las filas que recibiría el Excel de unidades, sin armar ningún archivo. */
export class FakeDevelopmentUnitsExportWriter implements DevelopmentUnitsExportWriter {
  readonly rows: PropertyExportRow[] = [];
  developmentCode: string | undefined;

  write(
    batches: AsyncIterable<readonly PropertyExportRow[]>,
    meta: { readonly developmentCode: string },
  ): ExportFile {
    this.developmentCode = meta.developmentCode;
    const rows = this.rows;
    async function* body(): AsyncIterable<Uint8Array> {
      for await (const batch of batches) {
        rows.push(...batch);
        yield new Uint8Array();
      }
    }
    return { filename: 'unidades.xlsx', contentType: 'text/plain', body: body() };
  }
}

// ---------- Reservas (#13) ----------

export const RESERVATION_ID = '00000000-0000-7000-8000-0000000000f1';
export const CLIENT_ID = '00000000-0000-7000-8000-0000000000d1';
export const MANAGER_USER_ID = '00000000-0000-7000-8000-0000000000a4';

/** Agente: ve las propiedades y reserva, pero no cae ni firma reservas. */
export const TEST_RESERVING_AGENT = Actor.user(PRODUCER_ID, [
  'properties:read',
  'reservations:read',
  'reservations:create',
  'clients:read',
  'opportunities:read',
]).withBranch(BRANCH_ID);
/** Gerente de reservas: hace todo con las reservas. */
export const TEST_RESERVATIONS_MANAGER = Actor.user(OTHER_USER_ID, [
  'properties:read',
  'reservations:*',
]);

export function reservationSnapshot(
  overrides: Partial<Omit<ReservationSnapshot, 'id'>> & { readonly id?: string } = {},
): ReservationSnapshot {
  const { id, ...rest } = overrides;
  const reservationId = parseId<'Reservation'>(id ?? RESERVATION_ID);
  if (reservationId.isErr()) throw new Error('Invalid test fixture');
  return {
    id: reservationId.value,
    propertyId: unwrapId(PROPERTY_ID),
    clientId: CLIENT_ID,
    opportunityId: undefined,
    operation: 'sale',
    status: 'active',
    agentUserId: PRODUCER_ID,
    branchId: BRANCH_ID,
    managerUserId: undefined,
    amount: { cents: 500_000n, currency: 'USD' },
    commissionPct: 3,
    commission: undefined,
    estimatedSigningDate: '2026-11-15',
    notes: undefined,
    reservedAt: new Date('2026-09-20T12:00:00Z'),
    fallenAt: undefined,
    fallenReason: undefined,
    signedAt: undefined,
    createdAt: new Date('2026-09-20T12:00:00Z'),
    updatedAt: new Date('2026-09-20T12:00:00Z'),
    ...rest,
  };
}

/** Simula el índice único parcial: una sola reserva activa por propiedad. */
export class InMemoryReservationRepository implements ReservationRepository {
  readonly rows = new Map<string, ReservationSnapshot>();
  /** Quién guardó cada reserva por última vez. */
  readonly savedBy = new Map<string, string>();

  add(snapshot: ReservationSnapshot): this {
    this.rows.set(snapshot.id, snapshot);
    return this;
  }

  findById(id: ReservationId) {
    const row = this.rows.get(id);
    return Promise.resolve(row ? Reservation.restore(row) : undefined);
  }

  findActiveByProperty(propertyId: PropertyId) {
    const row = [...this.rows.values()].find(
      (r) => r.propertyId === propertyId && r.status === 'active',
    );
    return Promise.resolve(row ? Reservation.restore(row) : undefined);
  }

  insert(reservation: Reservation, actorId: string) {
    const taken = [...this.rows.values()].some(
      (r) => r.propertyId === reservation.propertyId && r.status === 'active',
    );
    if (!taken) {
      this.rows.set(reservation.id, reservation.toSnapshot());
      this.savedBy.set(reservation.id, actorId);
    }
    return Promise.resolve(!taken);
  }

  save(reservation: Reservation, actorId: string) {
    this.rows.set(reservation.id, reservation.toSnapshot());
    this.savedBy.set(reservation.id, actorId);
    return Promise.resolve();
  }

  findActiveByClients(clientIds: readonly string[], limit: number) {
    const rows = [...this.rows.values()]
      .filter(
        (r) => r.clientId !== undefined && clientIds.includes(r.clientId) && r.status === 'active',
      )
      .slice(0, limit);
    return Promise.resolve(rows.map((row) => Reservation.restore(row)));
  }

  remove(reservation: Reservation) {
    this.rows.delete(reservation.id);
    return Promise.resolve();
  }

  deleteByClients(clientIds: readonly string[]) {
    const ids = [...this.rows.values()].filter(
      (r) => r.clientId !== undefined && clientIds.includes(r.clientId),
    );
    for (const row of ids) this.rows.delete(row.id);
    return Promise.resolve(ids.length);
  }
}

/** Devuelve las filas cargadas y registra lo que se le pidió. */
export class StubPropertyReservationsQuery implements PropertyReservationsQuery {
  readonly requests: Parameters<PropertyReservationsQuery['listByProperty']>[0][] = [];

  constructor(private readonly rows: readonly ReservationListItem[] = []) {}

  listByProperty(query: Parameters<PropertyReservationsQuery['listByProperty']>[0]) {
    this.requests.push(query);
    const items = this.rows.filter((r) => r.propertyId === query.propertyId);
    return Promise.resolve({
      items: items.slice(query.offset, query.offset + query.limit),
      total: items.length,
    });
  }

  findActive(propertyId: string) {
    return Promise.resolve(
      this.rows.find((r) => r.propertyId === propertyId && r.status === 'active'),
    );
  }
}

/** Listado de `/reservas`: devuelve las filas cargadas (sin filtrar) y registra lo pedido. */
export class StubReservationListQuery implements ReservationListQuery {
  readonly requests: Parameters<ReservationListQuery['search']>[0][] = [];
  readonly counts: ReservationFilterCriteria[] = [];

  constructor(private readonly rows: readonly ReservationSearchItem[] = []) {}

  search(query: Parameters<ReservationListQuery['search']>[0]) {
    this.requests.push(query);
    return Promise.resolve({
      items: this.rows.slice(query.offset, query.offset + query.limit),
      total: this.rows.length,
    });
  }

  count(criteria: ReservationFilterCriteria) {
    this.counts.push(criteria);
    return Promise.resolve(this.rows.length);
  }
}

/** Junta las filas que recibiría el Excel de reservas, sin armar ningún archivo. */
export class FakeReservationExportWriter implements ReservationExportWriter {
  readonly rows: ReservationListRow[] = [];

  write(batches: AsyncIterable<readonly ReservationListRow[]>): ExportFile {
    const rows = this.rows;
    async function* body(): AsyncIterable<Uint8Array> {
      for await (const batch of batches) {
        rows.push(...batch);
        yield new Uint8Array();
      }
    }
    return { filename: 'reservas.xlsx', contentType: 'text/plain', body: body() };
  }
}

/** Registra los pedidos de la unificación y devuelve lo que se le cargó como movido. */
export class FakePropertyClientMerge implements PropertyClientMerge {
  readonly moves: { readonly from: string; readonly to: string }[] = [];
  moved: MovedClientLinks = { propertyIds: [], developmentIds: [] };

  moveClient(fromClientId: string, toClientId: string): Promise<MovedClientLinks> {
    this.moves.push({ from: fromClientId, to: toClientId });
    return Promise.resolve(this.moved);
  }
}
