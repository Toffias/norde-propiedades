import {
  APPROXIMATE_DECIMALS,
  CURRENCIES,
  FEATURE_KINDS,
  MEDIA_KINDS,
  MEDIA_PROCESSING_STATUSES,
  OPERATIONS,
  PROPERTY_STATUSES,
  PROPERTY_TYPES,
  type PropertyMediaRecord,
  type PropertyOperationRecord,
  type PropertyRecord,
  type AgeRange,
  type CountFacet,
  type CountRange,
  type FeatureCount,
  type PropertyFilterCriteria,
  type PropertySearchCriteria,
  type PropertySearchQuery,
  type MapArea,
  type PriceBounds,
} from '@norde/core/properties';
import {
  type AnyColumn,
  and,
  asc,
  count,
  eq,
  gte,
  inArray,
  isNull,
  lte,
  ne,
  not,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { z } from 'zod';

import type { DbExecutor } from '../db/executor';
import {
  features,
  locations,
  mediaItems,
  properties,
  propertyFeatures,
  propertyOperations,
} from '../db/schema';

// Búsqueda y ficha públicas (web y agente de IA). Lee `property_operations`, `property_features`
// y `media_items`; no las columnas viejas de `properties` (#33).

// Columnas `text` de la base → uniones del core. Si alguien carga un valor fuera de catálogo,
// falla fuerte en lugar de propagar un tipo mentiroso.
const PropertyEnums = z.object({
  propertyType: z.enum(PROPERTY_TYPES),
  status: z.enum(PROPERTY_STATUSES),
});
const OperationEnums = z.object({ operation: z.enum(OPERATIONS), currency: z.enum(CURRENCIES) });
const MediaEnums = z.object({
  kind: z.enum(MEDIA_KINDS),
  processingStatus: z.enum(MEDIA_PROCESSING_STATUSES),
});
const VariantsSchema = z.object({
  thumbnail: z.string().optional(),
  web: z.string().optional(),
  watermarked: z.string().optional(),
  reserved: z.string().optional(),
});
const FeatureKindSchema = z.enum(FEATURE_KINDS);

const ACCENTED = 'áéíóúüñàèìòùâêîôû';
const PLAIN = 'aeiouunaeiouaeiou';

/** Minúsculas y sin acentos, igual que `normalizeTerm`, para comparar texto libre. */
function normalized(expression: SQL): SQL {
  return sql`translate(lower(${expression}), ${ACCENTED}, ${PLAIN})`;
}

export function normalizeTerm(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim();
}

function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, (c) => `\\${c}`);
}

function contains(expression: SQL, term: string): SQL {
  return sql`${normalized(expression)} like ${`%${escapeLike(term)}%`}`;
}

function textArray(values: readonly string[]): SQL {
  return sql`array[${sql.join(
    values.map((value) => sql`${value}`),
    sql`, `,
  )}]::text[]`;
}

/** Posición de una operación en el catálogo: la principal es la primera que ofrece. */
const OPERATION_ORDER = sql`array_position(${textArray(OPERATIONS)}, ${propertyOperations.operation})`;

export class DrizzlePropertySearchQuery implements PropertySearchQuery {
  constructor(private readonly db: DbExecutor) {}

  /** Una sola consulta con un `count(*) filter` por rango. */
  async countByRanges(
    criteria: PropertyFilterCriteria,
    facet: CountFacet,
    ranges: readonly CountRange[],
  ): Promise<number[]> {
    if (ranges.length === 0) return [];
    const column = COUNT_COLUMNS[facet];
    const [row] = await this.db
      .select({
        counts: sql<number[]>`array[${sql.join(
          ranges.map((range) => sql`count(*) filter (where ${inCountRange(column, range)})::int`),
          sql`, `,
        )}]`,
      })
      .from(properties)
      .where(and(...this.filters(criteria)));
    return z.array(z.number()).parse(row?.counts ?? ranges.map(() => 0));
  }

  async countFeatures(
    criteria: PropertyFilterCriteria,
    options: { readonly limit: number; readonly includeIds: readonly string[] },
  ): Promise<FeatureCount[]> {
    const matching = this.db
      .select({ id: properties.id })
      .from(properties)
      .where(and(...this.filters(criteria)));
    const total = sql<number>`count(${propertyFeatures.propertyId})::int`;
    const countOf = (where: SQL | undefined, limit: number) =>
      this.db
        .select({ id: features.id, name: features.name, count: total })
        .from(features)
        .leftJoin(
          propertyFeatures,
          and(
            eq(propertyFeatures.featureId, features.id),
            inArray(propertyFeatures.propertyId, matching),
          ),
        )
        .where(and(eq(features.isActive, true), where))
        .groupBy(features.id)
        .orderBy(sql`${total} desc`, asc(features.name), asc(features.id))
        .limit(limit);

    const top = (await countOf(undefined, options.limit)).filter((f) => f.count > 0);
    const missing = options.includeIds.filter((id) => !top.some((f) => f.id === id));
    const chosen =
      missing.length === 0 ? [] : await countOf(inArray(features.id, missing), missing.length);
    return [...top, ...chosen];
  }

  /** Agrupa el stock que cumple los filtros (unas centenas de filas) por tipo. */
  async countByType(criteria: PropertyFilterCriteria) {
    const total = sql<number>`count(*)::int`;
    const rows = await this.db
      .select({ propertyType: properties.propertyType, count: total })
      .from(properties)
      .where(and(...this.filters(criteria)))
      .groupBy(properties.propertyType)
      .orderBy(sql`${total} desc`, asc(properties.propertyType))
      .limit(PROPERTY_TYPES.length);
    return rows.map((row) => ({
      propertyType: z.enum(PROPERTY_TYPES).parse(row.propertyType),
      count: row.count,
    }));
  }

  async countFlags(criteria: PropertyFilterCriteria) {
    const [row] = await this.db
      .select({
        furnished: sql<number>`count(*) filter (where ${properties.isFurnished})::int`,
        withParking: sql<number>`count(*) filter (where ${properties.parkingSpaces} > 0)::int`,
      })
      .from(properties)
      .where(and(...this.filters(criteria)));
    return { furnished: row?.furnished ?? 0, withParking: row?.withParking ?? 0 };
  }

  async search(criteria: PropertySearchCriteria) {
    const where = and(...this.filters(criteria));
    const [rows, totals] = await Promise.all([
      this.db
        .select({ id: properties.id })
        .from(properties)
        .where(where)
        .orderBy(...this.order(criteria))
        .limit(criteria.limit)
        .offset(criteria.offset),
      this.db.select({ total: count() }).from(properties).where(where),
    ]);
    return { items: await this.load(rows.map((r) => r.id)), total: totals[0]?.total ?? 0 };
  }

  findById(id: string) {
    return this.findOne(eq(properties.id, id));
  }

  findBySlug(slug: string) {
    return this.findOne(eq(properties.slug, slug));
  }

  /** Usa el índice único de `code`. */
  findByCode(code: string) {
    return this.findOne(eq(properties.code, code));
  }

  /** `mediaId` ya validado como UUID por el caso de uso. */
  findByMediaId(mediaId: string) {
    const owner = this.db
      .select({ id: mediaItems.propertyId })
      .from(mediaItems)
      .where(eq(mediaItems.id, mediaId));
    return this.findOne(inArray(properties.id, owner));
  }

  /** Por la clave primaria: a lo sumo las pocas propiedades que vio un contacto. */
  async findVisibility(ids: readonly string[]) {
    if (ids.length === 0) return [];
    const rows = await this.db
      .select({
        id: properties.id,
        status: properties.status,
        publishedOnWeb: properties.publishedOnWeb,
      })
      .from(properties)
      .where(and(inArray(properties.id, [...ids]), isNull(properties.deletedAt)));
    return rows.map((row) => ({
      id: row.id,
      status: PropertyEnums.shape.status.parse(row.status),
      publishedOnWeb: row.publishedOnWeb,
    }));
  }

  private async findOne(condition: SQL): Promise<PropertyRecord | undefined> {
    const [row] = await this.db
      .select({ id: properties.id })
      .from(properties)
      .where(and(condition, isNull(properties.deletedAt)))
      .limit(1);
    if (!row) return undefined;
    const [record] = await this.load([row.id]);
    return record;
  }

  /** Apta crédito: el dato marcado o, si vienen los términos, el título que lo publica. */
  private creditEligibility(c: PropertyFilterCriteria): SQL | undefined {
    if (c.creditEligible === undefined) return undefined;
    const marked = eq(properties.creditEligible, c.creditEligible);
    const title = c.creditEligibleTitle;
    if (!c.creditEligible || title === undefined || title.mentions.length === 0) return marked;
    // `search_text` (título, dirección y zona) ya está en minúsculas y sin acentos, con índice
    // trigram. Los términos no aparecen en una dirección ni en un barrio.
    const has = (term: string) => sql`${properties.searchText} like ${`%${escapeLike(term)}%`}`;
    return or(
      marked,
      and(or(...title.mentions.map(has)), ...title.denials.map((term) => not(has(term)))),
    );
  }

  private filters(c: PropertyFilterCriteria): (SQL | undefined)[] {
    const location = c.location === undefined ? [] : this.locationWords(c.location);
    // La dirección que se publica (`publicAddress`): con la exacta oculta, buscar una calle o una
    // altura no tiene que confirmar dónde está la propiedad.
    const address = sql`coalesce(case when ${properties.showExactAddress} then ${properties.address} end, ${properties.publishAddress}, '')`;
    const place = sql`${properties.neighborhood} || ' ' || ${properties.city} || ' ' || ${address}`;
    const surface = sql`coalesce(${properties.surfaceTotalM2}, ${properties.surfaceCoveredM2})`;

    return [
      // Las de la papelera no existen para la web ni para el agente.
      isNull(properties.deletedAt),
      inArray(properties.status, [...c.statuses]),
      c.publishedOnWebOnly ? eq(properties.publishedOnWeb, true) : undefined,
      this.offersOperation(c),
      c.propertyType === undefined ? undefined : eq(properties.propertyType, c.propertyType),
      c.propertyTypes === undefined || c.propertyTypes.length === 0
        ? undefined
        : inArray(properties.propertyType, [...c.propertyTypes]),
      c.minRooms === undefined ? undefined : gte(properties.rooms, c.minRooms),
      c.maxRooms === undefined ? undefined : lte(properties.rooms, c.maxRooms),
      c.minBedrooms === undefined ? undefined : gte(properties.bedrooms, c.minBedrooms),
      c.minBathrooms === undefined ? undefined : gte(properties.bathrooms, c.minBathrooms),
      c.minSurfaceM2 === undefined ? undefined : sql`${surface} >= ${c.minSurfaceM2}`,
      c.maxSurfaceM2 === undefined ? undefined : sql`${surface} <= ${c.maxSurfaceM2}`,
      anyCountRange(properties.rooms, c.roomRanges),
      anyCountRange(properties.bedrooms, c.bedroomRanges),
      anyCountRange(properties.bathrooms, c.bathroomRanges),
      c.age === undefined ? undefined : withinAge(c.age),
      c.furnished === true ? eq(properties.isFurnished, true) : undefined,
      c.withParking === true ? sql`${properties.parkingSpaces} > 0` : undefined,
      c.professionalUse === true ? eq(properties.professionalUse, true) : undefined,
      c.maxExpensesCents === undefined
        ? undefined
        : sql`coalesce(${properties.expensesCents}, 0) <= ${c.maxExpensesCents}`,
      this.creditEligibility(c),
      c.featuredOnly === true ? eq(properties.featured, true) : undefined,
      c.excludePropertyId === undefined ? undefined : ne(properties.id, c.excludePropertyId),
      // Las unidades de la ficha de un emprendimiento, por `properties_development_idx`.
      c.developmentId === undefined ? undefined : eq(properties.developmentId, c.developmentId),
      // "Palermo Soho", "Vicente López": alcanza con que coincida alguna palabra.
      location.length === 0 ? undefined : or(...location.map((w) => contains(place, w))),
      c.locationIds === undefined || c.locationIds.length === 0
        ? undefined
        : or(...c.locationIds.map((id) => this.withinLocation(id))),
      c.withCoordinates === true
        ? sql`${properties.latitude} is not null and ${properties.longitude} is not null`
        : undefined,
      c.area === undefined ? undefined : this.withinArea(c.area),
      ...(c.featureIds ?? []).map(
        (featureId) =>
          sql`exists (select 1 from ${propertyFeatures} where ${propertyFeatures.propertyId} = ${properties.id} and ${propertyFeatures.featureId} = ${featureId})`,
      ),
      ...(c.amenities ?? []).map((amenity) => {
        const term = normalizeTerm(amenity.term);
        const name = sql`${features.name}`;
        // Coincidencia parcial en los dos sentidos: "pileta" ~ "Pileta climatizada".
        const feature = sql`exists (select 1 from ${propertyFeatures} join ${features} on ${features.id} = ${propertyFeatures.featureId} where ${propertyFeatures.propertyId} = ${properties.id} and ${features.isActive} and (${contains(name, term)} or ${term} like '%' || ${normalized(name)} || '%'))`;
        if (amenity.orField === 'parkingSpaces') {
          return or(feature, sql`${properties.parkingSpaces} > 0`);
        }
        if (amenity.orField === 'professionalUse') {
          return or(feature, eq(properties.professionalUse, true));
        }
        return feature;
      }),
    ];
  }

  /**
   * Ofrece la operación buscada (o alguna), con el precio en alguno de los rangos pedidos (cada
   * uno en su moneda). El filtro de precio deja afuera los precios ocultos: no puede revelar un
   * precio que no se muestra.
   */
  private offersOperation(c: PropertyFilterCriteria): SQL {
    const bounds = c.priceBounds ?? [];
    const filtersPrice = bounds.length > 0;
    const conditions = and(
      sql`${propertyOperations.propertyId} = ${properties.id}`,
      c.operation === undefined ? undefined : eq(propertyOperations.operation, c.operation),
      filtersPrice ? eq(properties.priceOnWeb, true) : undefined,
      filtersPrice ? eq(propertyOperations.priceOnRequest, false) : undefined,
      filtersPrice ? or(...bounds.map(inPriceBounds)) : undefined,
      // Las expensas están en pesos: el tope "con expensas" solo aplica a las publicadas en pesos.
      c.maxArsPriceWithExpensesCents === undefined
        ? undefined
        : sql`(${propertyOperations.currency} <> 'ARS' or ${propertyOperations.priceCents} + coalesce(${properties.expensesCents}, 0) <= ${c.maxArsPriceWithExpensesCents})`,
    );
    return sql`exists (select 1 from ${propertyOperations} where ${conditions})`;
  }

  /** La ubicación o cualquiera de sus descendientes, por la ruta materializada. */
  private withinLocation(locationId: string): SQL {
    return sql`exists (select 1 from ${locations} where ${locations.id} = ${properties.locationId} and ${locations.path} like (select root.path from ${locations} as root where root.id = ${locationId}) || '%')`;
  }

  /**
   * Dentro del área, con las coordenadas que publica la ficha: las exactas o, si la dirección no
   * se muestra, las redondeadas. Así achicar el área no revela la dirección.
   */
  private withinArea(area: MapArea): SQL {
    const shown = (column: AnyColumn) =>
      sql`case when ${properties.showExactAddress} then ${column} else round(${column}, ${APPROXIMATE_DECIMALS}) end`;
    return sql`${shown(properties.latitude)} between ${area.south} and ${area.north} and ${shown(properties.longitude)} between ${area.west} and ${area.east}`;
  }

  private order(c: PropertySearchCriteria): SQL[] {
    const newest = [sql`${properties.createdAt} desc`, sql`${properties.id} asc`];
    switch (c.sort) {
      case 'featured':
        return [sql`${properties.featured} desc`, ...newest];
      case 'newest':
        return newest;
      case 'surface_desc':
        return [
          sql`coalesce(${properties.surfaceTotalM2}, ${properties.surfaceCoveredM2}) desc nulls last`,
          ...newest,
        ];
      case 'price_asc':
      case 'price_desc': {
        // Precio público de la operación buscada (o la principal), agrupado por moneda; los
        // ocultos van al final.
        const ofSortOperation = (column: SQL) =>
          sql`(select ${column} from ${propertyOperations} where ${propertyOperations.propertyId} = ${properties.id}${
            c.operation === undefined
              ? sql``
              : sql` and ${propertyOperations.operation} = ${c.operation}`
          } order by ${OPERATION_ORDER} limit 1)`;
        const visiblePrice = ofSortOperation(
          sql`case when ${properties.priceOnWeb} and not ${propertyOperations.priceOnRequest} then ${propertyOperations.priceCents} end`,
        );
        const direction = c.sort === 'price_asc' ? sql`asc` : sql`desc`;
        return [
          sql`${visiblePrice} is null`,
          sql`${ofSortOperation(sql`${propertyOperations.currency}`)} asc`,
          sql`${visiblePrice} ${direction}`,
          ...newest,
        ];
      }
    }
  }

  /** "Capital (CABA)" → `capital`, `caba`: la puntuación no forma parte de ninguna palabra. */
  private locationWords(location: string): string[] {
    return normalizeTerm(location)
      .split(/[^\p{L}\p{N}]+/u)
      .filter((word) => word.length > 2);
  }

  /** Arma las filas completas de una página (a lo sumo una página), en el orden de `ids`. */
  private async load(ids: readonly string[]): Promise<PropertyRecord[]> {
    if (ids.length === 0) return [];
    const list = [...ids];
    const [rows, operations, featureRows, media] = await Promise.all([
      this.db.select().from(properties).where(inArray(properties.id, list)),
      this.db
        .select()
        .from(propertyOperations)
        .where(inArray(propertyOperations.propertyId, list))
        .orderBy(OPERATION_ORDER),
      this.db
        .select({
          propertyId: propertyFeatures.propertyId,
          kind: features.kind,
          name: features.name,
        })
        .from(propertyFeatures)
        .innerJoin(features, eq(features.id, propertyFeatures.featureId))
        .where(and(inArray(propertyFeatures.propertyId, list), eq(features.isActive, true)))
        .orderBy(
          sql`array_position(${textArray(FEATURE_KINDS)}, ${features.kind})`,
          asc(features.position),
          asc(features.name),
        ),
      this.db
        .select()
        .from(mediaItems)
        .where(inArray(mediaItems.propertyId, list))
        .orderBy(sql`${mediaItems.isCover} desc`, asc(mediaItems.position), asc(mediaItems.id)),
    ]);

    const operationsOf = groupByProperty(operations);
    const featuresOf = groupByProperty(featureRows);
    const mediaOf = groupByProperty(media);
    const rowsById = new Map(rows.map((row) => [row.id, row]));

    return list.flatMap((id) => {
      const row = rowsById.get(id);
      if (!row) return [];
      return [
        toRecord(row, {
          operations: (operationsOf.get(id) ?? []).map(toOperation),
          features: (featuresOf.get(id) ?? []).map((f) => ({
            kind: FeatureKindSchema.parse(f.kind),
            name: f.name,
          })),
          media: (mediaOf.get(id) ?? []).map(toPropertyMediaRecord),
        }),
      ];
    });
  }
}

const COUNT_COLUMNS = {
  rooms: properties.rooms,
  bedrooms: properties.bedrooms,
  bathrooms: properties.bathrooms,
} as const satisfies Record<CountFacet, AnyColumn>;

function inCountRange(column: AnyColumn, range: CountRange): SQL {
  return range.max === undefined
    ? sql`${column} >= ${range.min}`
    : sql`${column} between ${range.min} and ${range.max}`;
}

/** En alguno de los rangos de ambientes, dormitorios o baños; los que no los cargaron, afuera. */
export function anyCountRange(column: AnyColumn, ranges: readonly CountRange[] | undefined) {
  if (ranges === undefined || ranges.length === 0) return undefined;
  return or(...ranges.map((range) => inCountRange(column, range)));
}

/** "A estrenar": 0 años o en estado a estrenar. Por años: las que no la cargaron quedan afuera. */
function withinAge(age: AgeRange): SQL | undefined {
  if (age.kind === 'brand_new') {
    return or(eq(properties.ageYears, 0), eq(properties.condition, 'brand_new'));
  }
  return and(
    age.min === undefined ? undefined : gte(properties.ageYears, age.min),
    age.max === undefined ? undefined : lte(properties.ageYears, age.max),
  );
}

/** Usa `property_operations_price_idx` (operación, moneda y precio). */
function inPriceBounds(bounds: PriceBounds): SQL | undefined {
  return and(
    eq(propertyOperations.currency, bounds.currency),
    bounds.minCents === undefined ? undefined : gte(propertyOperations.priceCents, bounds.minCents),
    bounds.maxCents === undefined ? undefined : lte(propertyOperations.priceCents, bounds.maxCents),
  );
}

function groupByProperty<T extends { readonly propertyId: string | null }>(
  items: readonly T[],
): Map<string, T[]> {
  const grouped = new Map<string, T[]>();
  for (const item of items) {
    if (item.propertyId === null) continue;
    const group = grouped.get(item.propertyId);
    if (group) group.push(item);
    else grouped.set(item.propertyId, [item]);
  }
  return grouped;
}

function toOperation(row: typeof propertyOperations.$inferSelect): PropertyOperationRecord {
  return {
    ...OperationEnums.parse(row),
    priceCents: row.priceCents,
    priceOnRequest: row.priceOnRequest,
  };
}

/** Una fila de `media_items` (de una propiedad o de un emprendimiento) para decidir qué se publica. */
export function toPropertyMediaRecord(row: typeof mediaItems.$inferSelect): PropertyMediaRecord {
  const enums = MediaEnums.parse(row);
  const isLink = enums.kind === 'video' || enums.kind === 'tour_360';
  const variants = VariantsSchema.parse(row.variants);
  return {
    id: row.id,
    kind: enums.kind,
    storageKey: row.storageKey,
    // `url` guarda el link de videos y recorridos, o de las fotos importadas sin archivo; en
    // las fotos subidas repite la clave del storage.
    externalUrl: isLink || row.storageKey === null ? row.url : null,
    showOnWeb: row.showOnWeb,
    isCover: row.isCover,
    processing: enums.processingStatus,
    variants: {
      ...(variants.thumbnail === undefined ? {} : { thumbnail: variants.thumbnail }),
      ...(variants.web === undefined ? {} : { web: variants.web }),
      ...(variants.watermarked === undefined ? {} : { watermarked: variants.watermarked }),
      ...(variants.reserved === undefined ? {} : { reserved: variants.reserved }),
    },
    width: row.width,
    height: row.height,
    description: row.description,
    updatedAt: row.updatedAt,
  };
}

function toRecord(
  row: typeof properties.$inferSelect,
  children: Pick<PropertyRecord, 'operations' | 'features' | 'media'>,
): PropertyRecord {
  return {
    id: row.id,
    code: row.code,
    slug: row.slug,
    title: row.title,
    description: row.description,
    ...PropertyEnums.parse(row),
    publishedOnWeb: row.publishedOnWeb,
    featured: row.featured,
    showPriceOnWeb: row.priceOnWeb,
    address: row.address,
    showExactAddress: row.showExactAddress,
    publishAddress: row.publishAddress,
    neighborhood: row.neighborhood,
    city: row.city,
    province: row.province,
    latitude: row.latitude,
    longitude: row.longitude,
    expensesCents: row.expensesCents,
    rooms: row.rooms,
    bedrooms: row.bedrooms,
    bathrooms: row.bathrooms,
    toilets: row.toilets,
    parkingSpaces: row.parkingSpaces,
    ageYears: row.ageYears,
    condition: row.condition,
    disposition: row.disposition,
    orientation: row.orientation,
    surfaceTotalM2: row.surfaceTotalM2,
    surfaceCoveredM2: row.surfaceCoveredM2,
    surfaceSemiCoveredM2: row.surfaceSemiCoveredM2,
    surfaceLandM2: row.surfaceLandM2,
    frontM: row.frontM,
    depthM: row.depthM,
    isFurnished: row.isFurnished,
    creditEligible: row.creditEligible,
    professionalUse: row.professionalUse,
    developmentId: row.developmentId,
    updatedAt: row.updatedAt,
    ...children,
  };
}
