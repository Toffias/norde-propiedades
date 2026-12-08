import { describe, expect, it } from 'vitest';

import { InMemoryFileStorage } from '../../../settings/testing';
import { Actor } from '../../../shared';
import { unwrap, unwrapErr } from '../../../shared/testing';
import { ListPanelPropertiesQuerySchema } from '../../contracts';
import {
  aPanelItem,
  BRANCH_ID,
  InMemoryUserNames,
  OTHER_USER_ID,
  PRODUCER_ID,
  PROPERTY_ID,
  StubPanelPropertyListQuery,
  TEST_MANAGER,
  TEST_NOW,
  TEST_OUTSIDER,
  TEST_PRODUCER,
} from '../../testing';
import type { PanelPropertyListItem } from '../ports/panel-property-list-query';
import { ListPanelProperties } from './list-panel-properties';

const ITEM: PanelPropertyListItem = aPanelItem({
  id: PROPERTY_ID,
  producerUserId: PRODUCER_ID,
  createdAt: TEST_NOW,
  updatedAt: TEST_NOW,
  deletedAt: TEST_NOW,
  deletedBy: OTHER_USER_ID,
});

const PALERMO_ID = '00000000-0000-7000-8000-0000000000e1';
const BELGRANO_ID = '00000000-0000-7000-8000-0000000000e2';

function setup(items: readonly PanelPropertyListItem[] = []) {
  const properties = new StubPanelPropertyListQuery({ items, total: 41 });
  const users = new InMemoryUserNames(new Map([[PRODUCER_ID, 'Camila Ruiz']]));
  const storage = new InMemoryFileStorage();
  return { properties, storage, list: new ListPanelProperties({ properties, users, storage }) };
}

describe('ListPanelProperties', () => {
  it('passes the filters, the page and the sort to the query', async () => {
    const { properties, list } = setup();

    const page = unwrap(
      await list.execute(
        {
          page: '2',
          pageSize: '10',
          sort: '-price',
          q: 'gurruchaga',
          operation: 'sale',
          // Un param repetido en la URL llega como lista.
          propertyType: ['apartment', 'ph'],
          status: 'available',
          location: [PALERMO_ID, BELGRANO_ID],
          currency: 'USD',
          minPrice: '100000',
          maxPrice: '150000,5',
        },
        TEST_PRODUCER,
      ),
    );

    expect(page).toMatchObject({ page: 2, pageSize: 10, total: 41 });
    expect(properties.calls).toEqual([
      {
        view: 'active',
        owner: { kind: 'all' },
        text: 'gurruchaga',
        operation: ['sale'],
        propertyType: ['apartment', 'ph'],
        status: ['available'],
        location: [PALERMO_ID, BELGRANO_ID],
        price: { currency: 'USD', minCents: 10_000_000n, maxCents: 15_000_050n },
        sort: { field: 'price', direction: 'desc' },
        offset: 10,
        limit: 10,
      },
    ]);
  });

  it('accepts a query the page already parsed', async () => {
    const { properties, list } = setup();
    const parsed = ListPanelPropertiesQuerySchema.parse({
      currency: 'ARS',
      minPrice: '1000',
      sort: '-price',
    });
    unwrap(await list.execute(parsed, TEST_PRODUCER));
    expect(properties.calls[0]?.price).toEqual({
      currency: 'ARS',
      minCents: 100_000n,
      maxCents: undefined,
    });
  });

  it('filters by rooms: each option is its count and the last one is "or more"', async () => {
    const { properties, list } = setup();
    unwrap(await list.execute({ rooms: ['4', '2', '2'] }, TEST_PRODUCER));
    unwrap(await list.execute({ rooms: '1' }, TEST_PRODUCER));
    expect(properties.calls.map((c) => c.roomRanges)).toEqual([
      [{ min: 2, max: 2 }, { min: 4 }],
      [{ min: 1, max: 1 }],
    ]);
  });

  it('rejects a rooms option out of the list', async () => {
    const { list } = setup();
    // @ts-expect-error: una opción fuera de la lista, como la puede traer una URL editada a mano.
    expect(unwrapErr(await list.execute({ rooms: '7' }, TEST_PRODUCER))).toMatchObject({
      type: 'InvalidSearch',
    });
  });

  it('filters by the actor as producer or by their branch', async () => {
    const { properties, list } = setup();
    unwrap(await list.execute({ scope: 'mine' }, TEST_PRODUCER));
    unwrap(await list.execute({ scope: 'branch' }, TEST_PRODUCER));
    expect(properties.calls.map((c) => c.owner)).toEqual([
      { kind: 'producer', userId: PRODUCER_ID },
      { kind: 'branch', branchId: BRANCH_ID },
    ]);
  });

  it('rejects "my branch" for an actor without a branch', async () => {
    const { list } = setup();
    expect(unwrapErr(await list.execute({ scope: 'branch' }, TEST_MANAGER))).toEqual({
      type: 'NoBranchAssigned',
    });
  });

  it('resolves the names of the producer and of who deleted it', async () => {
    const { list } = setup([ITEM]);
    const page = unwrap(await list.execute({ view: 'trash' }, TEST_PRODUCER));
    expect(page.items[0]).toMatchObject({
      producer: { id: PRODUCER_ID, name: 'Camila Ruiz' },
      deletedBy: { id: OTHER_USER_ID, name: undefined },
    });
    expect(page.items[0]).not.toHaveProperty('producerUserId');
  });

  it('signs the cover thumbnails, reusable, without exposing the storage key', async () => {
    const MEDIA_ID = '01a15c18-c76d-77c7-a70b-8df8d692de55';
    const withCover = (fileKey: string | undefined) =>
      aPanelItem({ cover: { mediaId: MEDIA_ID, hasThumbnail: true, fileKey } });
    const { storage, list } = setup([withCover('thumbnail-key'), withCover(undefined)]);
    storage.signing = true;

    const page = unwrap(await list.execute({}, TEST_PRODUCER));

    expect(page.items.map((item) => item.cover)).toEqual([
      { mediaId: MEDIA_ID, hasThumbnail: true, url: 'signed:thumbnail-key' },
      { mediaId: MEDIA_ID, hasThumbnail: true },
    ]);
    expect(storage.signedWith).toEqual([{ expiresInSeconds: 7200, reusable: true }]);
  });

  it('shows the "Reservado" cover of a reserved property, once generated', async () => {
    const MEDIA_ID = '01a15c18-c76d-77c7-a70b-8df8d692de55';
    const cover = { mediaId: MEDIA_ID, hasThumbnail: true, fileKey: 'thumbnail-key' };
    const { storage, list } = setup([
      aPanelItem({ status: 'reserved', cover: { ...cover, reservedKey: 'reserved-key' } }),
      aPanelItem({ status: 'available', cover: { ...cover, reservedKey: 'reserved-key' } }),
      aPanelItem({ status: 'reserved', cover }),
    ]);
    storage.signing = true;

    const page = unwrap(await list.execute({}, TEST_PRODUCER));

    expect(page.items.map((item) => item.cover)).toEqual([
      { mediaId: MEDIA_ID, hasThumbnail: true, reserved: true, url: 'signed:reserved-key' },
      { mediaId: MEDIA_ID, hasThumbnail: true, url: 'signed:thumbnail-key' },
      { mediaId: MEDIA_ID, hasThumbnail: true, url: 'signed:thumbnail-key' },
    ]);
  });

  it('leaves the cover to the panel route when the storage does not sign (local disk)', async () => {
    const MEDIA_ID = '01a15c18-c76d-77c7-a70b-8df8d692de55';
    const { list } = setup([
      aPanelItem({ cover: { mediaId: MEDIA_ID, hasThumbnail: false, fileKey: 'original-key' } }),
    ]);

    const page = unwrap(await list.execute({}, TEST_PRODUCER));

    expect(page.items[0]?.cover).toEqual({ mediaId: MEDIA_ID, hasThumbnail: false });
  });

  it('requires a currency to filter or sort by price', async () => {
    const { properties, list } = setup();
    expect(unwrapErr(await list.execute({ minPrice: '1000' }, TEST_PRODUCER)).type).toBe(
      'InvalidSearch',
    );
    expect(unwrapErr(await list.execute({ sort: 'price' }, TEST_PRODUCER)).type).toBe(
      'InvalidSearch',
    );
    expect(properties.calls).toEqual([]);
  });

  it('rejects a page size over the maximum', async () => {
    const { list } = setup();
    expect(unwrapErr(await list.execute({ pageSize: '500' }, TEST_PRODUCER)).type).toBe(
      'InvalidSearch',
    );
  });

  it('rejects an actor without permission', async () => {
    const { list } = setup();
    expect(unwrapErr(await list.execute({}, TEST_OUTSIDER))).toEqual({ type: 'Forbidden' });
  });

  it('shows the trash only to whoever can delete', async () => {
    const { list } = setup();
    const reader = Actor.user(PRODUCER_ID, ['properties:read']);
    expect(unwrapErr(await list.execute({ view: 'trash' }, reader))).toEqual({
      type: 'Forbidden',
    });
  });
});
