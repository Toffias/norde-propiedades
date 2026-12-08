import {
  CONSTRUCTION_STATUSES,
  DEVELOPMENT_KINDS,
  DEVELOPMENT_STATUSES,
  type BoundingBox,
  type DevelopmentFilterCriteria,
  type DevelopmentListCriteria,
  type DevelopmentListItem,
  type DevelopmentListQuery,
  type DevelopmentMapPin,
  type DevelopmentTagRef,
  type DevelopmentUnitFilter,
} from '@norde/core/properties';
import type { PageSlice } from '@norde/core/shared';
import {
  and,
  asc,
  between,
  count,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  or,
  sql,
  type AnyColumn,
  type SQL,
} from 'drizzle-orm';
import { z } from 'zod';

import type { DbExecutor } from '../db/executor';
import {
  developments,
  developmentTagAssignments,
  mediaItems,
  properties,
  propertyOperations,
  propertyTags,
} from '../db/schema';
import { matchesSearchText } from '../db/text-search';

const RowEnums = z.object({
  developmentType: z.enum(DEVELOPMENT_KINDS).nullable(),
  status: z.enum(DEVELOPMENT_STATUSES),
  constructionStatus: z.enum(CONSTRUCTION_STATUSES).nullable(),
});

/** Columna de la fila exterior dentro de una subconsulta del `select` (drizzle no la califica). */
const outerDevelopmentId = sql.raw('"developments"."id"');

/** Unidades activas, por `properties_development_idx`. */
const unitCount = sql<number>`(
  select count(*)::int from ${properties} p
  where p.development_id = ${outerDevelopmentId} and p.deleted_at is null
)`;

/** Portada o primera foto (índice `media_items_development_position_idx`). */
const cover = sql<unknown>`(
  select json_build_object(
    'mediaId', m.id,
    'hasThumbnail', m.variants ? 'thumbnail',
    'fileKey', coalesce(m.variants ->> 'thumbnail', m.storage_key)
  )
  from ${mediaItems} m
  where m.development_id = ${outerDevelopmentId} and m.kind = 'photo'
  order by m.is_cover desc, m.position asc
  limit 1
)`;

/** La clave de la miniatura, o de la original mientras se genera: el caso de uso la firma. */
const CoverRow = z
  .object({
    mediaId: z.string(),
    hasThumbnail: z.boolean(),
    fileKey: z
      .string()
      .nullable()
      .transform((key) => key ?? undefined),
  })
  .nullable();

const listColumns = {
  id: developments.id,
  code: developments.code,
  name: developments.name,
  developmentType: developments.developmentType,
  status: developments.status,
  constructionStatus: developments.constructionStatus,
  publishAddress: developments.publishAddress,
  deliveryDate: developments.deliveryDate,
  websiteUrl: developments.websiteUrl,
  unitCount,
  cover,
  updatedAt: developments.updatedAt,
  deletedAt: developments.deletedAt,
  deletedBy: developments.deletedBy,
};

/** Más etiquetas que esto no entran en una fila del listado. */
const MAX_TAGS_PER_ROW = 20;

function by(direction: 'asc' | 'desc', expression: SQL | AnyColumn): SQL {
  return direction === 'asc' ? asc(expression) : desc(expression);
}

const undefinedIfNull = <T>(value: T | null): T | undefined => value ?? undefined;

/**
 * Listado de emprendimientos del panel. Cada filtro y orden tiene su índice (`schema/properties.ts`,
 * migraciones 0001 y 0023); el test de integración lo cubre.
 */
export class DrizzleDevelopmentListQuery implements DevelopmentListQuery {
  constructor(private readonly db: DbExecutor) {}

  async search(criteria: DevelopmentListCriteria): Promise<PageSlice<DevelopmentListItem>> {
    const where = and(...this.filters(criteria));
    const [rows, total] = await Promise.all([
      this.db
        .select(listColumns)
        .from(developments)
        .where(where)
        .orderBy(...this.order(criteria))
        .limit(criteria.limit)
        .offset(criteria.offset),
      this.db
        .select({ total: count() })
        .from(developments)
        .where(where)
        .then(([row]) => row?.total ?? 0),
    ]);
    const tags = await this.tagsOf(rows.map((row) => row.id));
    const items = rows.map((row): DevelopmentListItem => {
      const enums = RowEnums.parse(row);
      return {
        id: row.id,
        code: row.code,
        name: row.name,
        developmentType: undefinedIfNull(enums.developmentType),
        status: enums.status,
        constructionStatus: undefinedIfNull(enums.constructionStatus),
        publishAddress: undefinedIfNull(row.publishAddress),
        deliveryDate: undefinedIfNull(row.deliveryDate),
        websiteUrl: undefinedIfNull(row.websiteUrl),
        cover: CoverRow.parse(row.cover) ?? undefined,
        tags: tags.get(row.id) ?? [],
        unitCount: row.unitCount,
        updatedAt: row.updatedAt,
        deletedAt: undefinedIfNull(row.deletedAt),
        deletedBy: undefinedIfNull(row.deletedBy),
      };
    });
    return { items, total };
  }

  async mapPins(
    criteria: DevelopmentFilterCriteria,
    area: BoundingBox,
    limit: number,
  ): Promise<PageSlice<DevelopmentMapPin>> {
    // Sin PostGIS: el rectángulo se resuelve con `developments_coordinates_idx` (lat, long).
    const where = and(
      ...this.filters({ ...criteria, view: 'active' }),
      isNotNull(developments.latitude),
      isNotNull(developments.longitude),
      between(developments.latitude, area.south, area.north),
      between(developments.longitude, area.west, area.east),
    );
    const [rows, total] = await Promise.all([
      this.db
        .select({
          id: developments.id,
          code: developments.code,
          name: developments.name,
          status: developments.status,
          publishAddress: developments.publishAddress,
          unitCount,
          latitude: developments.latitude,
          longitude: developments.longitude,
        })
        .from(developments)
        .where(where)
        .orderBy(desc(developments.updatedAt), desc(developments.id))
        .limit(limit),
      this.db
        .select({ total: count() })
        .from(developments)
        .where(where)
        .then(([row]) => row?.total ?? 0),
    ]);
    const items = rows.flatMap((row): DevelopmentMapPin[] =>
      row.latitude === null || row.longitude === null
        ? []
        : [
            {
              id: row.id,
              code: row.code,
              name: row.name,
              status: RowEnums.shape.status.parse(row.status),
              publishAddress: undefinedIfNull(row.publishAddress),
              unitCount: row.unitCount,
              latitude: row.latitude,
              longitude: row.longitude,
            },
          ],
    );
    return { items, total };
  }

  private filters(
    c: DevelopmentFilterCriteria & Pick<DevelopmentListCriteria, 'view' | 'codes'>,
  ): (SQL | undefined)[] {
    return [
      c.view === 'trash' ? isNotNull(developments.deletedAt) : isNull(developments.deletedAt),
      // Por `developments_code_uq`.
      c.codes === undefined ? undefined : inArray(developments.code, [...c.codes]),
      c.text === undefined ? undefined : matchesSearchText(developments.searchText, c.text),
      c.status === undefined ? undefined : inArray(developments.status, [...c.status]),
      c.developmentType === undefined
        ? undefined
        : inArray(developments.developmentType, [...c.developmentType]),
      c.constructionStatus === undefined
        ? undefined
        : inArray(developments.constructionStatus, [...c.constructionStatus]),
      // Por la clave (development_id, tag_id) de `development_tag_assignments`.
      c.tagId === undefined
        ? undefined
        : sql`exists (select 1 from ${developmentTagAssignments} dt where dt.development_id = ${developments.id} and dt.tag_id = ${c.tagId})`,
      c.units === undefined ? undefined : withMatchingUnit(c.units),
    ];
  }

  private order(c: DevelopmentListCriteria): SQL[] {
    const { field, direction } = c.sort;
    const tiebreak = by(direction, developments.id);
    switch (field) {
      case 'updatedAt':
        return [by(direction, developments.updatedAt), tiebreak];
      case 'name':
        return [by(direction, developments.name), tiebreak];
      case 'code':
        return [by(direction, developments.code), tiebreak];
      case 'deliveryDate':
        // Sin fecha de entrega, al final.
        return [sql`${by(direction, developments.deliveryDate)} nulls last`, tiebreak];
    }
  }

  /** Las etiquetas de los emprendimientos de la página, con su nombre. */
  private async tagsOf(ids: readonly string[]): Promise<Map<string, DevelopmentTagRef[]>> {
    const byDevelopment = new Map<string, DevelopmentTagRef[]>();
    if (ids.length === 0) return byDevelopment;
    const rows = await this.db
      .select({
        developmentId: developmentTagAssignments.developmentId,
        id: propertyTags.id,
        name: propertyTags.name,
      })
      .from(developmentTagAssignments)
      .innerJoin(propertyTags, eq(propertyTags.id, developmentTagAssignments.tagId))
      .where(inArray(developmentTagAssignments.developmentId, [...ids]))
      .orderBy(asc(propertyTags.name))
      .limit(ids.length * MAX_TAGS_PER_ROW);
    for (const row of rows) {
      const list = byDevelopment.get(row.developmentId) ?? [];
      if (list.length < MAX_TAGS_PER_ROW) list.push({ id: row.id, name: row.name });
      byDevelopment.set(row.developmentId, list);
    }
    return byDevelopment;
  }
}

/**
 * Alguna unidad activa del emprendimiento cumple los ambientes y el precio a la vez: las unidades
 * por `properties_development_idx` (y `properties_rooms_idx`), el precio por
 * `property_operations_property_currency_idx`.
 */
function withMatchingUnit(units: DevelopmentUnitFilter): SQL {
  const rooms =
    units.roomRanges === undefined || units.roomRanges.length === 0
      ? undefined
      : or(
          ...units.roomRanges.map((range) =>
            range.max === undefined
              ? sql`u.rooms >= ${range.min}`
              : sql`u.rooms between ${range.min} and ${range.max}`,
          ),
        );
  const { price } = units;
  const priced =
    price === undefined
      ? undefined
      : sql`exists (select 1 from ${propertyOperations} po where ${and(
          sql`po.property_id = u.id`,
          sql`po.currency = ${price.currency}`,
          price.minCents === undefined ? undefined : sql`po.price_cents >= ${price.minCents}`,
          price.maxCents === undefined ? undefined : sql`po.price_cents <= ${price.maxCents}`,
        )})`;
  return sql`exists (select 1 from ${properties} u where ${and(
    sql`u.development_id = ${developments.id}`,
    sql`u.deleted_at is null`,
    rooms,
    priced,
  )})`;
}
