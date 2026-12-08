import {
  Coordinates,
  Development,
  Property,
  type DevelopmentId,
  type DevelopmentListCriteria,
  type PanelPropertyListCriteria,
} from '@norde/core/properties';
import { parseId, type Result } from '@norde/core/shared';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { describe, expect, inject, it } from 'vitest';

import { useTestDatabase } from '../../test/database';
import * as schema from '../db/schema';
import {
  developments,
  features,
  locations,
  mediaItems,
  properties,
  propertyOperations,
  propertyTags,
} from '../db/schema';
import { UuidV7IdGenerator } from '../shared/uuid-v7-id-generator';

import { DrizzleDevelopmentListQuery } from './drizzle-development-list-query';
import { DrizzleDevelopmentRepository } from './drizzle-development-repository';
import { DrizzlePanelPropertyListQuery } from './drizzle-panel-property-list-query';
import { DrizzlePropertyDetailLookups } from './drizzle-property-detail-lookups';
import { DrizzlePropertyRepository } from './drizzle-property-repository';

const db = useTestDatabase();
const ids = new UuidV7IdGenerator();
const repository = new DrizzleDevelopmentRepository(db);
const propertyRepository = new DrizzlePropertyRepository(db, ids);
const list = new DrizzleDevelopmentListQuery(db);

const PRODUCER = '00000000-0000-7000-8000-0000000000a1';
const OTHER = '00000000-0000-7000-8000-0000000000a2';
const BRANCH = '00000000-0000-7000-8000-0000000000b1';
const NOW = new Date('2026-10-01T12:00:00Z');

function unwrap<T, E>(result: Result<T, E>): T {
  if (result.isErr()) throw new Error(`Expected Ok: ${JSON.stringify(result.error)}`);
  return result.value;
}

function newId(): DevelopmentId {
  return unwrap(parseId<'Development'>(ids.next()));
}

/** Un barrio suelto: la base se vacía antes de cada test. */
async function aLocation(): Promise<string> {
  const id = ids.next();
  await db.insert(locations).values({
    id,
    kind: 'neighborhood',
    name: 'Palermo',
    // Un barrio por emprendimiento: el nombre normalizado es único entre hermanos.
    normalizedName: `palermo-${id}`,
    path: `/${id}/`,
    createdAt: NOW,
    updatedAt: NOW,
    createdBy: PRODUCER,
    updatedBy: PRODUCER,
  });
  return id;
}

async function aDevelopment(
  code: string,
  name = 'Torre Gurruchaga',
  coordinates = unwrap(Coordinates.create(-34.5861, -58.4321)),
) {
  return Development.create({
    id: newId(),
    code,
    name,
    kind: 'building',
    privateAddress: 'Gurruchaga 1834',
    publishAddress: undefined,
    portalTitle: undefined,
    developerName: 'Constructora Sur',
    commercialContactClientId: undefined,
    locationId: await aLocation(),
    coordinates,
    producerUserId: PRODUCER,
    branchId: BRANCH,
    now: NOW,
  });
}

function aUnit(code: string, developmentId: string | undefined) {
  return unwrap(
    Property.create({
      id: unwrap(parseId<'Property'>(ids.next())),
      code,
      kind: 'apartment',
      operation: { operation: 'sale', currency: 'USD', priceCents: 12_000_000n },
      address: {
        street: 'Gurruchaga 1834',
        streetNumber: undefined,
        floor: '3',
        unit: 'B',
        neighborhood: 'Palermo',
        city: 'CABA',
        province: 'Buenos Aires',
      },
      publishAddress: undefined,
      portalTitle: undefined,
      coordinates: undefined,
      locationId: undefined,
      developmentId,
      producerUserId: PRODUCER,
      branchId: BRANCH,
      now: NOW,
    }),
  );
}

async function aFeature(): Promise<string> {
  const id = ids.next();
  await db.insert(features).values({
    id,
    kind: 'amenity',
    key: `amenity-${id}`,
    name: 'Pileta',
    position: 0,
    createdAt: NOW,
    updatedAt: NOW,
    createdBy: PRODUCER,
    updatedBy: PRODUCER,
  });
  return id;
}

async function aTag(name: string): Promise<string> {
  const id = ids.next();
  await db.insert(propertyTags).values({
    id,
    name,
    createdAt: NOW,
    updatedAt: NOW,
    createdBy: PRODUCER,
    updatedBy: PRODUCER,
  });
  return id;
}

describe('DrizzleDevelopmentRepository', () => {
  it('round-trips a development with its features and tags', async () => {
    const development = await aDevelopment('EMP0001');
    const [feature, tag] = [await aFeature(), await aTag('Pozo')];
    development.updateFeatures([feature], NOW);
    development.setTags([tag], NOW);
    development.updateDetails(
      {
        constructionStatus: 'under_construction',
        deliveryDate: '2027-12-01',
        description: 'Torre de 12 pisos',
        financingDetails: '36 cuotas',
        deal: { isFinanced: true, acceptsSwap: true, immediateDeed: false },
      },
      NOW,
    );
    await repository.save(development, PRODUCER);

    const loaded = await repository.findById(development.id);
    expect(loaded?.toSnapshot()).toEqual(development.toSnapshot());

    development.updateFeatures([], NOW);
    development.setTags([], NOW);
    unwrap(development.changeStatus('marketing', NOW));
    await repository.save(development, OTHER);
    expect((await repository.findById(development.id))?.toSnapshot()).toMatchObject({
      featureIds: [],
      tagIds: [],
      status: 'marketing',
    });
  });

  it('counts only the active units, and the units keep their development', async () => {
    const development = await aDevelopment('EMP0001');
    await repository.save(development, PRODUCER);
    const active = aUnit('DEP0001', development.id);
    const trashed = aUnit('DEP0002', development.id);
    unwrap(trashed.delete(PRODUCER, NOW));
    await propertyRepository.save(active, PRODUCER);
    await propertyRepository.save(trashed, PRODUCER);
    await propertyRepository.save(aUnit('DEP0003', undefined), PRODUCER);

    expect(await repository.countActiveUnits(development.id)).toBe(1);
    expect(await repository.countAvailableUnits(development.id)).toBe(0);
    await db.update(properties).set({ status: 'available' });
    expect(await repository.countAvailableUnits(development.id)).toBe(1);
    expect((await propertyRepository.findById(active.id))?.developmentId).toBe(development.id);

    const lookups = new DrizzlePropertyDetailLookups(db);
    expect(await lookups.development(development.id)).toEqual({
      id: development.id,
      code: 'EMP0001',
      name: 'Torre Gurruchaga',
    });

    const units = await new DrizzlePanelPropertyListQuery(db).search({
      view: 'active',
      owner: { kind: 'all' },
      text: undefined,
      operation: undefined,
      propertyType: undefined,
      status: undefined,
      location: undefined,
      price: undefined,
      ids: undefined,
      developmentId: development.id,
      sort: { field: 'updatedAt', direction: 'desc' },
      offset: 0,
      limit: 25,
    } satisfies PanelPropertyListCriteria);
    expect(units.items.map((item) => item.code)).toEqual(['DEP0001']);
  });
});

const BASE: DevelopmentListCriteria = {
  view: 'active',
  text: undefined,
  status: undefined,
  developmentType: undefined,
  constructionStatus: undefined,
  tagId: undefined,
  sort: { field: 'updatedAt', direction: 'desc' },
  offset: 0,
  limit: 25,
};

const TOTAL = 300;

/** 300 emprendimientos: 1 de cada 10 en la papelera, tipos y estados repartidos. */
async function seedDevelopments(tag: string) {
  const kinds = ['building', 'gated_community', 'lots'] as const;
  for (let start = 0; start < TOTAL; start += 100) {
    const rows = Array.from({ length: 100 }, (_, offset) => {
      const n = start + offset;
      return {
        id: ids.next(),
        code: `EMP${n.toString().padStart(4, '0')}`,
        slug: `emp-${n}`,
        name: `Emprendimiento ${n.toString().padStart(4, '0')}`,
        developmentType: kinds[n % 3] ?? 'building',
        status: n % 2 === 0 ? 'marketing' : 'loading',
        constructionStatus: n % 5 === 0 ? 'finished' : 'pre_sale',
        deliveryDate: n % 7 === 0 ? null : `2027-${((n % 12) + 1).toString().padStart(2, '0')}-01`,
        privateAddress: `Calle ${n} 1234`,
        publishAddress: `Calle ${n} al 1200`,
        // Repartidos por la ciudad, para el mapa.
        latitude: -34.55 - (n % 30) * 0.004,
        longitude: -58.38 - (n % 25) * 0.004,
        updatedAt: new Date(NOW.getTime() + n * 60_000),
        createdAt: NOW,
        createdBy: PRODUCER,
        updatedBy: PRODUCER,
        deletedAt: n % 10 === 9 ? NOW : null,
        deletedBy: n % 10 === 9 ? OTHER : null,
      };
    });
    await db.insert(developments).values(rows);
  }
  await db.execute(sql`
    insert into core.development_tag_assignments (development_id, tag_id, created_at, created_by)
    select id, ${tag}, now(), ${PRODUCER} from core.developments where code like 'EMP00%'
  `);
}

interface PlanNode {
  readonly 'Node Type': string;
  readonly 'Relation Name'?: string;
  readonly Plans?: readonly PlanNode[];
}

function flatten(node: PlanNode): PlanNode[] {
  return [node, ...(node.Plans ?? []).flatMap(flatten)];
}

/**
 * El plan de la consulta de la página, con `enable_seqscan = off`: Postgres solo recorre la tabla
 * entera si no tiene un índice que resuelva el filtro y el orden.
 */
function pagePlan(criteria: DevelopmentListCriteria): Promise<PlanNode[]> {
  return planOf((query) => query.search(criteria));
}

/** Lo mismo para la consulta paginada que haga `run` (la del listado o la del mapa). */
async function planOf(
  run: (query: DrizzleDevelopmentListQuery) => Promise<unknown>,
): Promise<PlanNode[]> {
  const captured: { sql: string; params: unknown[] }[] = [];
  const pool = new pg.Pool({ connectionString: inject('databaseUrl'), max: 2 });
  try {
    const logged = drizzle(pool, {
      schema,
      logger: { logQuery: (statement, params) => captured.push({ sql: statement, params }) },
    });
    await run(new DrizzleDevelopmentListQuery(logged));
    const page = captured.find(
      (q) => /\blimit\b/i.test(q.sql) && /"unit_?count"|count\(\*\)::int/i.test(q.sql),
    );
    if (!page) throw new Error('No page query captured');
    const client = await pool.connect();
    try {
      await client.query('begin');
      await client.query('set local enable_seqscan = off');
      const result = await client.query<{ 'QUERY PLAN': { Plan: PlanNode }[] }>(
        `explain (format json) ${page.sql}`,
        page.params,
      );
      await client.query('rollback');
      const [plan] = result.rows[0]?.['QUERY PLAN'] ?? [];
      if (!plan) throw new Error('No plan');
      return flatten(plan.Plan);
    } finally {
      client.release();
    }
  } finally {
    await pool.end();
  }
}

function scansWithIndex(nodes: readonly PlanNode[]): boolean {
  return !nodes.some(
    (n) =>
      n['Node Type'] === 'Seq Scan' &&
      (n['Relation Name'] === 'developments' || n['Relation Name'] === 'properties'),
  );
}

describe('DrizzleDevelopmentListQuery', () => {
  it('pages, sorts and shows the trash without losing or repeating rows', async () => {
    await seedDevelopments(await aTag('Pozo'));

    const first = await list.search(BASE);
    expect(first.total).toBe(TOTAL - TOTAL / 10);
    expect(first.items).toHaveLength(25);
    const seen = new Set<string>();
    for (let offset = 0; offset < first.total; offset += 25) {
      const page = await list.search({ ...BASE, offset });
      for (const item of page.items) seen.add(item.id);
    }
    expect(seen.size).toBe(first.total);

    const byName = await list.search({ ...BASE, sort: { field: 'name', direction: 'asc' } });
    expect(byName.items[0]?.name).toBe('Emprendimiento 0000');

    const byDelivery = await list.search({
      ...BASE,
      sort: { field: 'deliveryDate', direction: 'asc' },
      offset: first.total - 1,
    });
    expect(byDelivery.items[0]?.deliveryDate).toBeUndefined();

    const trash = await list.search({ ...BASE, view: 'trash' });
    expect(trash.total).toBe(TOTAL / 10);
    expect(trash.items[0]).toMatchObject({ deletedBy: OTHER, deletedAt: NOW });
  });

  it('filters by text, status, type, construction status and tag', async () => {
    const tag = await aTag('Pozo');
    await seedDevelopments(tag);

    const byText = await list.search({ ...BASE, text: 'emprendimiento 0042' });
    expect(byText.items.map((item) => item.code)).toEqual(['EMP0042']);

    const combined = await list.search({
      ...BASE,
      status: ['marketing'],
      developmentType: ['building'],
      constructionStatus: ['finished'],
    });
    expect(combined.total).toBeGreaterThan(0);
    expect(
      combined.items.every(
        (i) =>
          i.status === 'marketing' &&
          i.developmentType === 'building' &&
          i.constructionStatus === 'finished',
      ),
    ).toBe(true);

    // Varios valores: alcanza con que coincida uno.
    const buildingsOrLots = await list.search({ ...BASE, developmentType: ['building', 'lots'] });
    expect(new Set(buildingsOrLots.items.map((i) => i.developmentType))).toEqual(
      new Set(['building', 'lots']),
    );
    expect(buildingsOrLots.total).toBe(
      (await list.search({ ...BASE, developmentType: ['building'] })).total +
        (await list.search({ ...BASE, developmentType: ['lots'] })).total,
    );

    const tagged = await list.search({ ...BASE, tagId: tag });
    expect(tagged.total).toBe(90);
    expect(tagged.items[0]?.tags).toEqual([{ id: tag, name: 'Pozo' }]);

    const byCode = await list.search({ ...BASE, codes: ['EMP0042', 'EMP0007', 'NBU1'] });
    expect(byCode.items.map((item) => item.code).sort()).toEqual(['EMP0007', 'EMP0042']);
  });

  it('counts the active units of each row', async () => {
    const development = await aDevelopment('EMP9999');
    await repository.save(development, PRODUCER);
    await propertyRepository.save(aUnit('DEP0001', development.id), PRODUCER);
    await propertyRepository.save(aUnit('DEP0002', development.id), PRODUCER);
    const page = await list.search(BASE);
    expect(page.items[0]).toMatchObject({ code: 'EMP9999', unitCount: 2 });
  });

  it('filters by the rooms and the price of a same active unit (#270)', async () => {
    /** Una unidad con sus ambientes y su precio de venta. */
    const unitOf = async (
      code: string,
      developmentId: string,
      rooms: number,
      currency: 'USD' | 'ARS',
      priceCents: bigint,
    ) => {
      const unit = aUnit(code, developmentId);
      await propertyRepository.save(unit, PRODUCER);
      await db
        .update(properties)
        .set({ rooms })
        .where(sql`${properties.id} = ${unit.id}`);
      await db
        .update(propertyOperations)
        .set({ currency, priceCents })
        .where(sql`${propertyOperations.propertyId} = ${unit.id}`);
      return unit;
    };
    const twoRooms = await aDevelopment('EMP0001');
    const fourRooms = await aDevelopment('EMP0002');
    const trashedUnit = await aDevelopment('EMP0003');
    const noUnits = await aDevelopment('EMP0004');
    for (const development of [twoRooms, fourRooms, trashedUnit, noUnits]) {
      await repository.save(development, PRODUCER);
    }
    await unitOf('DEP0001', twoRooms.id, 2, 'USD', 12_000_000n);
    await unitOf('DEP0002', fourRooms.id, 5, 'USD', 25_000_000n);
    await unitOf('DEP0003', fourRooms.id, 1, 'ARS', 9_000_000_000n);
    const trashed = await unitOf('DEP0004', trashedUnit.id, 2, 'USD', 12_000_000n);
    await db
      .update(properties)
      .set({ deletedAt: NOW, deletedBy: PRODUCER })
      .where(sql`${properties.id} = ${trashed.id}`);

    const codes = async (units: DevelopmentListCriteria['units']) =>
      (await list.search({ ...BASE, units, sort: { field: 'code', direction: 'asc' } })).items.map(
        (item) => item.code,
      );
    const usd = (minCents?: bigint, maxCents?: bigint) => ({
      currency: 'USD' as const,
      minCents,
      maxCents,
    });

    expect(await codes({ roomRanges: [{ min: 2, max: 2 }], price: undefined })).toEqual([
      'EMP0001',
    ]);
    // "4 o más".
    expect(await codes({ roomRanges: [{ min: 4 }], price: undefined })).toEqual(['EMP0002']);
    expect(await codes({ roomRanges: undefined, price: usd(10_000_000n) })).toEqual([
      'EMP0001',
      'EMP0002',
    ]);
    expect(await codes({ roomRanges: undefined, price: usd(undefined, 15_000_000n) })).toEqual([
      'EMP0001',
    ]);
    expect(
      await codes({
        roomRanges: undefined,
        price: { currency: 'ARS', minCents: undefined, maxCents: undefined },
      }),
    ).toEqual(['EMP0002']);
    // La misma unidad cumple los dos: la de 1 ambiente de EMP0002 está en pesos.
    expect(await codes({ roomRanges: [{ min: 1, max: 1 }], price: usd() })).toEqual([]);
    expect(
      (
        await list.mapPins(
          { ...MAP_FILTERS, units: { roomRanges: [{ min: 4 }], price: undefined } },
          { south: -34.6, west: -58.45, north: -34.57, east: -58.42 },
          10,
        )
      ).items.map((pin) => pin.code),
    ).toEqual(['EMP0002']);
  });

  it('shows the cover of each row, or its first photo', async () => {
    const development = await aDevelopment('EMP9998');
    await repository.save(development, PRODUCER);
    const [first, cover] = [ids.next(), ids.next()];
    const photo = (id: string, position: number, isCover = false) => ({
      id,
      developmentId: development.id,
      kind: 'photo',
      storageKey: `developments/${development.id}/${id}.jpg`,
      url: `developments/${development.id}/${id}.jpg`,
      position,
      isCover,
      uploadedBy: PRODUCER,
      createdAt: NOW,
      updatedAt: NOW,
      createdBy: PRODUCER,
      updatedBy: PRODUCER,
    });
    await db.insert(mediaItems).values([photo(first, 0), photo(cover, 1)]);

    const firstPhoto = await list.search(BASE);
    // Sin miniatura todavía: la clave de la original, para firmarla.
    expect(firstPhoto.items[0]?.cover).toEqual({
      mediaId: first,
      hasThumbnail: false,
      fileKey: `developments/${development.id}/${first}.jpg`,
    });

    await db
      .update(mediaItems)
      .set({ isCover: true, variants: { thumbnail: 'thumb.jpg' } })
      .where(sql`${mediaItems.id} = ${cover}`);
    const withCover = await list.search(BASE);
    expect(withCover.items[0]?.cover).toEqual({
      mediaId: cover,
      hasThumbnail: true,
      fileKey: 'thumb.jpg',
    });
  });

  it('gives the detail the same cover as the list, or nothing without photos', async () => {
    const lookups = new DrizzlePropertyDetailLookups(db);
    const development = await aDevelopment('EMP9997');
    await repository.save(development, PRODUCER);
    expect(await lookups.developmentCover(development.id)).toBeUndefined();

    const [first, cover] = [ids.next(), ids.next()];
    const photo = (id: string, position: number, isCover = false) => ({
      id,
      developmentId: development.id,
      kind: 'photo',
      storageKey: `developments/${development.id}/${id}.jpg`,
      url: `developments/${development.id}/${id}.jpg`,
      position,
      isCover,
      uploadedBy: PRODUCER,
      createdAt: NOW,
      updatedAt: NOW,
      createdBy: PRODUCER,
      updatedBy: PRODUCER,
    });
    await db.insert(mediaItems).values([photo(first, 0), photo(cover, 1)]);
    expect(await lookups.developmentCover(development.id)).toEqual({
      mediaId: first,
      hasThumbnail: false,
    });

    await db
      .update(mediaItems)
      .set({ isCover: true, variants: { thumbnail: 'thumb.jpg' } })
      .where(sql`${mediaItems.id} = ${cover}`);
    expect(await lookups.developmentCover(development.id)).toEqual({
      mediaId: cover,
      hasThumbnail: true,
    });
  });

  it('resolves every filter and sort with an index', async () => {
    const tag = await aTag('Pozo');
    await seedDevelopments(tag);
    const cases: DevelopmentListCriteria[] = [
      BASE,
      { ...BASE, view: 'trash' },
      { ...BASE, text: 'torre' },
      { ...BASE, status: ['marketing'] },
      { ...BASE, developmentType: ['lots', 'building'] },
      { ...BASE, constructionStatus: ['finished'] },
      { ...BASE, tagId: tag },
      { ...BASE, codes: ['EMP0042', 'EMP0007'] },
      {
        ...BASE,
        units: {
          roomRanges: [{ min: 2, max: 2 }, { min: 4 }],
          price: { currency: 'USD', minCents: 10_000_000n, maxCents: undefined },
        },
      },
      { ...BASE, sort: { field: 'name', direction: 'asc' } },
      { ...BASE, sort: { field: 'code', direction: 'desc' } },
      { ...BASE, sort: { field: 'deliveryDate', direction: 'asc' } },
    ];
    for (const criteria of cases) {
      const label = JSON.stringify(criteria, (_, value: unknown) =>
        typeof value === 'bigint' ? value.toString() : value,
      );
      expect(scansWithIndex(await pagePlan(criteria)), label).toBe(true);
    }
  });
});

const MAP_FILTERS = {
  text: undefined,
  status: undefined,
  developmentType: undefined,
  constructionStatus: undefined,
  tagId: undefined,
};

describe('DrizzleDevelopmentListQuery.mapPins', () => {
  const FILTERS = MAP_FILTERS;
  const PALERMO = { south: -34.6, west: -58.45, north: -34.57, east: -58.42 };

  it('returns the active developments inside the area, with their units', async () => {
    const inside = await aDevelopment('EMP0001');
    await repository.save(inside, PRODUCER);
    await propertyRepository.save(aUnit('DEP0001', inside.id), PRODUCER);
    const trashed = await aDevelopment('EMP0002');
    unwrap(trashed.delete(PRODUCER, 0, NOW));
    await repository.save(trashed, PRODUCER);
    const laPlata = unwrap(Coordinates.create(-34.9, -57.95));
    await repository.save(await aDevelopment('EMP0003', 'Torre Sur', laPlata), PRODUCER);

    const page = await list.mapPins(FILTERS, PALERMO, 10);
    expect(page.total).toBe(1);
    expect(page.items).toEqual([
      {
        id: inside.id,
        code: 'EMP0001',
        name: 'Torre Gurruchaga',
        status: 'loading',
        publishAddress: 'Gurruchaga al 1800',
        unitCount: 1,
        latitude: -34.5861,
        longitude: -58.4321,
      },
    ]);
    expect((await list.mapPins({ ...FILTERS, status: ['marketing'] }, PALERMO, 10)).total).toBe(0);
  });

  it('caps the pins, counts them all and uses the coordinates index', async () => {
    await seedDevelopments(await aTag('Pozo'));
    const city = { south: -34.7, west: -58.5, north: -34.5, east: -58.3 };
    const page = await list.mapPins(FILTERS, city, 50);
    expect(page.items).toHaveLength(50);
    expect(page.total).toBe(270);
    const plan = await planOf((query) =>
      query.mapPins({ ...FILTERS, status: ['marketing'] }, city, 50),
    );
    expect(scansWithIndex(plan)).toBe(true);
  });
});
