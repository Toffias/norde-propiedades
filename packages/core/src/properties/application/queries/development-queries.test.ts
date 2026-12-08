import { describe, expect, it } from 'vitest';

import { InMemoryAuditHistoryQuery, InMemoryHistoryReferenceNames } from '../../../audit/testing';
import { InMemoryFileStorage } from '../../../settings/testing';
import { Actor } from '../../../shared';
import { unwrap, unwrapErr } from '../../../shared/testing';
import {
  aDevelopmentItem,
  BRANCH_ID,
  DEVELOPMENT_ID,
  developmentSnapshot,
  InMemoryPropertiesUnitOfWork,
  InMemoryUserNames,
  OTHER_USER_ID,
  PRODUCER_ID,
  propertySnapshot,
  StubDevelopmentListQuery,
  StubPropertyDetailLookups,
  TEST_DEVELOPER,
  TEST_DEVELOPMENTS_MANAGER,
  TEST_NOW,
  TEST_OUTSIDER,
} from '../../testing';
import { FindDevelopmentsByCode } from './find-developments-by-code';
import { GetDevelopmentDetail } from './get-development-detail';
import { GetDevelopmentMap } from './get-development-map';
import { ListDevelopmentHistory } from './list-development-history';
import { ListDevelopments } from './list-developments';

const CLIENT = '00000000-0000-7000-8000-0000000000f3';
const users = new InMemoryUserNames(
  new Map([
    [PRODUCER_ID, 'Camila Ruiz'],
    [OTHER_USER_ID, 'Martín Gómez'],
  ]),
);

describe('ListDevelopments', () => {
  it('passes the filters, sort and page to the query and resolves who deleted', async () => {
    const developments = new StubDevelopmentListQuery({
      items: [aDevelopmentItem({ deletedAt: TEST_NOW, deletedBy: OTHER_USER_ID })],
      total: 26,
    });
    const query = new ListDevelopments({ developments, users, storage: new InMemoryFileStorage() });

    const page = unwrap(
      await query.execute(
        {
          q: 'torre',
          // Un param repetido en la URL llega como lista.
          status: ['marketing', 'loading'],
          developmentType: 'building',
          sort: '-deliveryDate',
          page: 2,
          pageSize: 25,
          view: 'trash',
        },
        TEST_DEVELOPMENTS_MANAGER,
      ),
    );

    expect(developments.calls).toEqual([
      {
        view: 'trash',
        text: 'torre',
        status: ['marketing', 'loading'],
        developmentType: ['building'],
        constructionStatus: undefined,
        tagId: undefined,
        sort: { field: 'deliveryDate', direction: 'desc' },
        offset: 25,
        limit: 25,
      },
    ]);
    expect(page).toMatchObject({ total: 26, page: 2, pageSize: 25 });
    expect(page.items[0]?.deletedBy).toEqual({ id: OTHER_USER_ID, name: 'Martín Gómez' });
  });

  it('filters by the rooms and the price of the units (#270)', async () => {
    const developments = new StubDevelopmentListQuery();
    const query = new ListDevelopments({ developments, users, storage: new InMemoryFileStorage() });

    unwrap(
      await query.execute(
        // Ambientes: 2 y "4 o más"; precio en dólares hasta 150.000,50.
        { rooms: ['4', '2'], currency: 'USD', maxPrice: '150000,5' },
        TEST_DEVELOPER,
      ),
    );
    unwrap(await query.execute({ rooms: '1' }, TEST_DEVELOPER));
    unwrap(await query.execute({ currency: 'ARS' }, TEST_DEVELOPER));

    expect(developments.calls.map((call) => call.units)).toEqual([
      {
        roomRanges: [{ min: 2, max: 2 }, { min: 4 }],
        price: { currency: 'USD', minCents: undefined, maxCents: 15_000_050n },
      },
      { roomRanges: [{ min: 1, max: 1 }], price: undefined },
      {
        roomRanges: undefined,
        price: { currency: 'ARS', minCents: undefined, maxCents: undefined },
      },
    ]);
  });

  it('does not filter the units without rooms or price', async () => {
    const developments = new StubDevelopmentListQuery();
    const query = new ListDevelopments({ developments, users, storage: new InMemoryFileStorage() });
    unwrap(await query.execute({}, TEST_DEVELOPER));
    expect(developments.calls[0]?.units).toBeUndefined();
  });

  it('requires a currency to filter by price and rejects a rooms option outside 1 to 4', async () => {
    const developments = new StubDevelopmentListQuery();
    const query = new ListDevelopments({ developments, users, storage: new InMemoryFileStorage() });
    expect(unwrapErr(await query.execute({ minPrice: '1000' }, TEST_DEVELOPER)).type).toBe(
      'InvalidSearch',
    );
    // @ts-expect-error: una URL armada a mano puede traer una opción que el contract no tiene.
    const outside = await query.execute({ rooms: '5' }, TEST_DEVELOPER);
    expect(unwrapErr(outside).type).toBe('InvalidSearch');
    expect(developments.calls).toEqual([]);
  });

  it('signs the cover thumbnail of each development', async () => {
    const storage = new InMemoryFileStorage();
    storage.signing = true;
    const cover = { mediaId: DEVELOPMENT_ID, hasThumbnail: true, fileKey: 'thumbnail-key' };
    const developments = new StubDevelopmentListQuery({
      items: [aDevelopmentItem({ cover })],
      total: 1,
    });
    const query = new ListDevelopments({ developments, users, storage });

    const page = unwrap(await query.execute({}, TEST_DEVELOPER));

    expect(page.items[0]?.cover).toEqual({
      mediaId: DEVELOPMENT_ID,
      hasThumbnail: true,
      url: 'signed:thumbnail-key',
    });
  });

  it('rejects an invalid sort and needs developments:read; the trash needs delete', async () => {
    const query = new ListDevelopments({
      developments: new StubDevelopmentListQuery(),
      users,
      storage: new InMemoryFileStorage(),
    });
    expect(unwrapErr(await query.execute({ sort: 'price' }, TEST_DEVELOPER)).type).toBe(
      'InvalidSearch',
    );
    expect(unwrapErr(await query.execute({}, TEST_OUTSIDER))).toEqual({ type: 'Forbidden' });
    expect(unwrapErr(await query.execute({ view: 'trash' }, TEST_DEVELOPER))).toEqual({
      type: 'Forbidden',
    });
  });
});

describe('FindDevelopmentsByCode', () => {
  it('finds the active developments with those codes, once each', async () => {
    const developments = new StubDevelopmentListQuery({ items: [aDevelopmentItem()], total: 1 });
    const query = new FindDevelopmentsByCode({ developments });

    const rows = unwrap(
      await query.execute({ codes: ['EMP0009', 'EMP0009', 'NBU1'] }, TEST_DEVELOPER),
    );

    expect(developments.calls).toEqual([
      expect.objectContaining({ view: 'active', codes: ['EMP0009', 'NBU1'], offset: 0 }),
    ]);
    expect(rows).toEqual([
      { id: aDevelopmentItem().id, code: aDevelopmentItem().code, name: aDevelopmentItem().name },
    ]);
  });

  it('does not search without codes and needs developments:read', async () => {
    const developments = new StubDevelopmentListQuery();
    const query = new FindDevelopmentsByCode({ developments });
    expect(unwrap(await query.execute({ codes: [] }, TEST_DEVELOPER))).toEqual([]);
    expect(developments.calls).toEqual([]);
    expect(unwrapErr(await query.execute({ codes: ['A'] }, TEST_OUTSIDER))).toEqual({
      type: 'Forbidden',
    });
  });
});

describe('GetDevelopmentDetail', () => {
  it('builds the record with names, catalogs and the active units', async () => {
    const uow = new InMemoryPropertiesUnitOfWork();
    const snapshot = developmentSnapshot({
      locationId: 'loc-1',
      featureIds: ['f1'],
      tagIds: ['t1'],
      commercialContactClientId: CLIENT,
    });
    uow.developments.rows.set(snapshot.id, snapshot);
    const active = propertySnapshot({ developmentId: DEVELOPMENT_ID, status: 'available' });
    const reserved = propertySnapshot({
      id: '00000000-0000-7000-8000-0000000000c3',
      developmentId: DEVELOPMENT_ID,
      status: 'reserved',
    });
    const trashed = propertySnapshot({
      id: '00000000-0000-7000-8000-0000000000c2',
      developmentId: DEVELOPMENT_ID,
      deletedAt: TEST_NOW,
    });
    uow.properties.rows.set(active.id, active).set(reserved.id, reserved).set(trashed.id, trashed);
    const lookups = new StubPropertyDetailLookups();
    lookups.clients_.set(CLIENT, 'Ana Pérez');
    lookups.developmentCovers_.set(DEVELOPMENT_ID, { mediaId: 'm1', hasThumbnail: true });

    const detail = unwrap(
      await new GetDevelopmentDetail({ uow, lookups, users }).execute(
        { developmentId: DEVELOPMENT_ID },
        TEST_DEVELOPER,
      ),
    );

    expect(detail).toMatchObject({
      name: 'Torre Gurruchaga',
      locationPath: [{ id: 'loc-1', name: 'Palermo' }],
      features: [{ id: 'f1' }],
      tags: [{ id: 't1' }],
      commercialContact: { id: CLIENT, name: 'Ana Pérez' },
      producer: { id: PRODUCER_ID, name: 'Camila Ruiz' },
      unitCount: 2,
      availableUnitCount: 1,
      cover: { mediaId: 'm1', hasThumbnail: true },
    });
  });

  it('reports a missing development and needs developments:read', async () => {
    const query = new GetDevelopmentDetail({
      uow: new InMemoryPropertiesUnitOfWork(),
      lookups: new StubPropertyDetailLookups(),
      users,
    });
    expect(
      unwrapErr(await query.execute({ developmentId: DEVELOPMENT_ID }, TEST_DEVELOPER)),
    ).toEqual({ type: 'DevelopmentNotFound' });
    expect(
      unwrapErr(await query.execute({ developmentId: DEVELOPMENT_ID }, TEST_OUTSIDER)),
    ).toEqual({ type: 'Forbidden' });
  });
});

describe('GetDevelopmentMap', () => {
  const AREA = { south: -34.7, west: -58.5, north: -34.5, east: -58.3 };

  it('passes the filters and the visible area, and says when there are more pins', async () => {
    const developments = new StubDevelopmentListQuery();
    const pin = {
      id: DEVELOPMENT_ID,
      code: 'EMP0001',
      name: 'Torre Gurruchaga',
      status: 'marketing' as const,
      publishAddress: 'Gurruchaga al 1800',
      unitCount: 4,
      latitude: -34.58,
      longitude: -58.43,
    };
    developments.pins = { items: [pin], total: 3 };
    const query = new GetDevelopmentMap({ developments });

    const result = unwrap(
      await query.execute({ ...AREA, q: 'torre', status: 'marketing' }, TEST_DEVELOPER),
    );

    expect(developments.mapCalls).toEqual([
      {
        criteria: {
          text: 'torre',
          status: ['marketing'],
          developmentType: undefined,
          constructionStatus: undefined,
          tagId: undefined,
        },
        area: AREA,
        limit: 500,
      },
    ]);
    expect(result).toEqual({ pins: [pin], total: 3, truncated: true });
  });

  it('passes the rooms and the price of the units to the map', async () => {
    const developments = new StubDevelopmentListQuery();
    const query = new GetDevelopmentMap({ developments });

    unwrap(
      await query.execute(
        { ...AREA, rooms: '3', currency: 'USD', minPrice: '90000' },
        TEST_DEVELOPER,
      ),
    );

    expect(developments.mapCalls[0]?.criteria.units).toEqual({
      roomRanges: [{ min: 3, max: 3 }],
      price: { currency: 'USD', minCents: 9_000_000n, maxCents: undefined },
    });
    expect(
      unwrapErr(await query.execute({ ...AREA, maxPrice: '90000' }, TEST_DEVELOPER)).type,
    ).toBe('InvalidSearch');
  });

  it('rejects an inverted area and needs developments:read', async () => {
    const query = new GetDevelopmentMap({ developments: new StubDevelopmentListQuery() });
    expect(unwrapErr(await query.execute({ ...AREA, north: -35 }, TEST_DEVELOPER))).toMatchObject({
      type: 'InvalidSearch',
    });
    expect(unwrapErr(await query.execute(AREA, TEST_OUTSIDER))).toEqual({ type: 'Forbidden' });
  });
});

describe('ListDevelopmentHistory', () => {
  function setup() {
    const uow = new InMemoryPropertiesUnitOfWork();
    const snapshot = developmentSnapshot();
    uow.developments.rows.set(snapshot.id, snapshot);
    const entry = (
      id: string,
      action: string,
      day: number,
      changes: Record<string, { before: string | null; after: string | null }> = {},
    ) => ({
      id,
      entityType: 'development',
      entityId: DEVELOPMENT_ID,
      occurredAt: new Date(Date.UTC(2026, 8, day, 15)),
      actorId: PRODUCER_ID,
      source: 'gestion',
      action,
      changes,
    });
    const history = new InMemoryAuditHistoryQuery([
      entry('a1', 'development.created', 1),
      entry('a2', 'development.unit_added', 3, { unitId: { before: null, after: 'unit-1' } }),
      entry('a3', 'development.status_changed', 5),
      entry('a4', 'development.media_added', 6),
    ]);
    const references = new InMemoryHistoryReferenceNames().set('property', 'unit-1', 'DEP0002');
    return new ListDevelopmentHistory({ uow, history, users, references });
  }

  it('pages the history newest first and filters by kind of change', async () => {
    const query = setup();
    const all = unwrap(await query.execute({ developmentId: DEVELOPMENT_ID }, TEST_DEVELOPER));
    expect(all.items.map((item) => item.id)).toEqual(['a4', 'a3', 'a2', 'a1']);
    expect(all.items[0]?.actor).toEqual({ id: PRODUCER_ID, name: 'Camila Ruiz' });
    expect(all.references).toEqual({ 'unit-1': 'DEP0002' });
    const units = unwrap(
      await query.execute({ developmentId: DEVELOPMENT_ID, category: 'units' }, TEST_DEVELOPER),
    );
    expect(units.items.map((item) => item.id)).toEqual(['a2']);
    const media = unwrap(
      await query.execute({ developmentId: DEVELOPMENT_ID, category: 'media' }, TEST_DEVELOPER),
    );
    expect(media.items.map((item) => item.id)).toEqual(['a4']);
  });

  it('shows the history of others only with "ver el historial de otros"', async () => {
    const query = setup();
    const ownAudit = Actor.user(OTHER_USER_ID, ['developments:read', 'audit:read']).withBranch(
      BRANCH_ID,
    );
    expect(unwrapErr(await query.execute({ developmentId: DEVELOPMENT_ID }, ownAudit))).toEqual({
      type: 'Forbidden',
    });
    unwrap(await query.execute({ developmentId: DEVELOPMENT_ID }, TEST_DEVELOPMENTS_MANAGER));
    expect(
      unwrapErr(
        await query.execute(
          { developmentId: DEVELOPMENT_ID },
          Actor.user(PRODUCER_ID, ['developments:read']),
        ),
      ),
    ).toEqual({ type: 'Forbidden' });
  });
});
