import {
  savedSearchFilter,
  savedSearchMatchesFilter,
  type MatchableSearch,
  type SavedSearchFilter,
} from '@norde/core/clients';
import { describe, expect, it } from 'vitest';

import { useTestDatabase } from '../../test/database';
import { clients, locations, savedSearches, sharedListings } from '../db/schema';
import { DrizzlePropertyCatalogQuery } from '../properties/drizzle-property-catalog-query';
import { UuidV7IdGenerator } from '../shared/uuid-v7-id-generator';

import { DrizzleSearchMatchContactsQuery } from './drizzle-search-match-contacts-query';

const db = useTestDatabase();
const ids = new UuidV7IdGenerator();
const USER = '00000000-0000-7000-8000-0000000000a1';
const OTHER_AGENT = '00000000-0000-7000-8000-0000000000a2';
const BRANCH = '00000000-0000-7000-8000-0000000000b1';
const OTHER_BRANCH = '00000000-0000-7000-8000-0000000000b2';
const NOW = new Date('2026-10-01T12:00:00Z');
const stamps = { createdAt: NOW, updatedAt: NOW, createdBy: USER, updatedBy: USER };
const PALERMO = '00000000-0000-7000-8000-00000000d001';
const BELGRANO = '00000000-0000-7000-8000-00000000d002';

type Search = MatchableSearch & { readonly name: string };

const NO_CRITERIA: Omit<Search, 'name'> = {
  operation: 'sale',
  propertyTypes: [],
  currency: undefined,
  minPriceCents: undefined,
  maxPriceCents: undefined,
  locationIds: [],
  minRooms: undefined,
};

const SEARCHES: readonly Search[] = [
  { ...NO_CRITERIA, name: 'sin filtros' },
  { ...NO_CRITERIA, name: 'alquiler', operation: 'rent' },
  { ...NO_CRITERIA, name: 'deptos', propertyTypes: ['apartment', 'ph'] },
  { ...NO_CRITERIA, name: 'casas', propertyTypes: ['house'] },
  { ...NO_CRITERIA, name: 'palermo', locationIds: [PALERMO] },
  { ...NO_CRITERIA, name: 'belgrano', locationIds: [BELGRANO] },
  { ...NO_CRITERIA, name: 'dos o más', minRooms: 2 },
  { ...NO_CRITERIA, name: 'cinco o más', minRooms: 5 },
  { ...NO_CRITERIA, name: 'hasta 150k', currency: 'USD', maxPriceCents: 15_000_000n },
  { ...NO_CRITERIA, name: 'desde 300k', currency: 'USD', minPriceCents: 30_000_000n },
  { ...NO_CRITERIA, name: 'en pesos', currency: 'ARS', maxPriceCents: 1n },
];

async function aClient(
  name: string,
  options: { agentId?: string; branchId?: string; deleted?: boolean; email?: string } = {},
) {
  const id = ids.next();
  await db.insert(clients).values({
    id,
    name,
    agentId: options.agentId ?? USER,
    branchId: options.branchId ?? BRANCH,
    email: options.email ?? null,
    phoneE164: '+5491166899124',
    ...(options.deleted === true ? { deletedAt: NOW, deletedBy: USER } : {}),
    ...stamps,
  });
  return id;
}

async function aSearch(clientId: string, search: Search, updatedAt = NOW) {
  await db.insert(savedSearches).values({
    id: ids.next(),
    clientId,
    name: search.name,
    operation: search.operation,
    propertyTypes: [...search.propertyTypes],
    currency: search.currency ?? null,
    minPriceCents: search.minPriceCents ?? null,
    maxPriceCents: search.maxPriceCents ?? null,
    locationIds: [...search.locationIds],
    minRooms: search.minRooms ?? null,
    ...stamps,
    updatedAt,
  });
}

/** Un contacto por búsqueda, con el nombre de la búsqueda. */
async function withSearches() {
  for (const search of SEARCHES) await aSearch(await aClient(search.name), search);
}

function filterOf(values: Partial<Parameters<typeof savedSearchFilter>[0]>): SavedSearchFilter {
  return savedSearchFilter({
    operation: undefined,
    propertyTypes: [],
    locationIds: [],
    currency: undefined,
    minPriceCents: undefined,
    maxPriceCents: undefined,
    rooms: [],
    openRoomOption: '4',
    ...values,
  });
}

async function namesFor(filter: SavedSearchFilter) {
  const page = await new DrizzleSearchMatchContactsQuery(db).list({
    filter,
    visibility: { kind: 'all' },
    sort: { field: 'name', direction: 'asc' },
    offset: 0,
    limit: 50,
  });
  return page.items.map((item) => item.name);
}

describe('DrizzleSearchMatchContactsQuery', () => {
  it('matches the same saved searches as the domain rule', async () => {
    await withSearches();
    const filters = [
      filterOf({}),
      filterOf({ operation: 'sale', propertyTypes: ['apartment'] }),
      filterOf({ locationIds: [PALERMO] }),
      filterOf({ rooms: ['2', '3'] }),
      filterOf({ currency: 'USD', minPriceCents: 10_000_000n, maxPriceCents: 20_000_000n }),
      filterOf({ currency: 'USD', minPriceCents: 40_000_000n }),
    ];
    for (const filter of filters) {
      const expected = SEARCHES.filter((search) => savedSearchMatchesFilter(search, filter))
        .map((search) => search.name)
        .sort();
      expect((await namesFor(filter)).sort()).toEqual(expected);
    }
    expect(
      (
        await namesFor(
          filterOf({
            operation: 'sale',
            propertyTypes: ['apartment'],
            locationIds: [PALERMO],
            rooms: ['3'],
            currency: 'USD',
            maxPriceCents: 20_000_000n,
          }),
        )
      ).sort(),
    ).toEqual(['deptos', 'dos o más', 'hasta 150k', 'palermo', 'sin filtros']);
  });

  it('shows one row per contact with its newest matching search and last send', async () => {
    const ana = await aClient('Ana Pérez', { email: 'ana@example.com' });
    await aSearch(ana, { ...NO_CRITERIA, name: 'vieja' }, new Date('2026-09-01T12:00:00Z'));
    await aSearch(ana, { ...NO_CRITERIA, name: 'nueva', locationIds: [PALERMO, BELGRANO] });
    for (const [day, clientId] of [
      [3, ana],
      [9, ana],
    ] as const) {
      const id = ids.next();
      await db.insert(sharedListings).values({
        id,
        tokenHash: `hash-${id}`,
        clientId,
        channel: 'whatsapp',
        sentBy: USER,
        sentAt: new Date(Date.UTC(2026, 8, day, 15)),
        ...stamps,
      });
    }

    const page = await new DrizzleSearchMatchContactsQuery(db).list({
      filter: filterOf({}),
      visibility: { kind: 'all' },
      sort: { field: 'searchUpdatedAt', direction: 'desc' },
      offset: 0,
      limit: 50,
    });

    expect(page.total).toBe(1);
    expect(page.items).toEqual([
      expect.objectContaining({
        id: ana,
        name: 'Ana Pérez',
        agentId: USER,
        hasEmail: true,
        hasPhone: true,
        matchingSearchCount: 2,
        lastSentAt: new Date(Date.UTC(2026, 8, 9, 15)),
      }),
    ]);
    expect(page.items[0]?.search).toMatchObject({
      name: 'nueva',
      locationCount: 2,
      updatedAt: NOW,
    });
  });

  it('leaves out deleted contacts and searches, and the unsubscribed ones', async () => {
    const gone = await aClient('Borrado', { deleted: true });
    await aSearch(gone, { ...NO_CRITERIA, name: 'x' });
    const ana = await aClient('Ana');
    await db.insert(savedSearches).values([
      {
        id: ids.next(),
        clientId: ana,
        operation: 'sale',
        deletedAt: NOW,
        deletedBy: USER,
        ...stamps,
      },
      { id: ids.next(), clientId: ana, operation: 'sale', unsubscribedAt: NOW, ...stamps },
    ]);

    expect(await namesFor(filterOf({}))).toEqual([]);
  });

  it('only shows the contacts the actor can see', async () => {
    await aSearch(await aClient('Mía'), { ...NO_CRITERIA, name: 'a' });
    await aSearch(
      await aClient('De otra sucursal', { agentId: OTHER_AGENT, branchId: OTHER_BRANCH }),
      {
        ...NO_CRITERIA,
        name: 'b',
      },
    );
    const query = new DrizzleSearchMatchContactsQuery(db);
    const list = (visibility: Parameters<typeof query.list>[0]['visibility']) =>
      query.list({
        filter: filterOf({}),
        visibility,
        sort: { field: 'name', direction: 'asc' },
        offset: 0,
        limit: 50,
      });

    expect((await list({ kind: 'own', ownerId: USER })).items.map((i) => i.name)).toEqual(['Mía']);
    expect((await list({ kind: 'all' })).total).toBe(2);
    expect((await list({ kind: 'none' })).total).toBe(0);
  });

  it('sorts by last send, never sent first, and pages without losing rows', async () => {
    const names = ['A', 'B', 'C', 'D', 'E'];
    for (const [index, name] of names.entries()) {
      const clientId = await aClient(name);
      await aSearch(clientId, { ...NO_CRITERIA, name });
      if (index % 2 === 0) {
        const id = ids.next();
        await db.insert(sharedListings).values({
          id,
          tokenHash: `hash-${id}`,
          clientId,
          channel: 'email',
          sentBy: USER,
          sentAt: new Date(Date.UTC(2026, 8, 10 - index, 15)),
          ...stamps,
        });
      }
    }
    const query = new DrizzleSearchMatchContactsQuery(db);
    const page = (offset: number) =>
      query.list({
        filter: filterOf({}),
        visibility: { kind: 'all' },
        sort: { field: 'lastSentAt', direction: 'asc' },
        offset,
        limit: 2,
      });

    const rows = [...(await page(0)).items, ...(await page(2)).items, ...(await page(4)).items];
    expect(rows.map((row) => row.name)).toEqual(['B', 'D', 'E', 'C', 'A']);
    expect((await page(0)).total).toBe(5);
  });
});

describe('DrizzlePropertyCatalogQuery.relatedLocationIds', () => {
  async function aLocation(name: string, parent?: { id: string; path: string }) {
    const id = ids.next();
    const path = `${parent?.path ?? '/'}${id}/`;
    await db.insert(locations).values({
      id,
      parentId: parent?.id ?? null,
      kind: parent === undefined ? 'city' : 'neighborhood',
      name,
      normalizedName: name.toLowerCase(),
      path,
      ...stamps,
    });
    return { id, path };
  }

  it('returns the location, its ancestors and everything inside it', async () => {
    const caba = await aLocation('CABA');
    const palermo = await aLocation('Palermo', caba);
    const soho = await aLocation('Palermo Soho', palermo);
    const belgrano = await aLocation('Belgrano', caba);

    const related = await new DrizzlePropertyCatalogQuery(db).relatedLocationIds([palermo.id], 100);

    expect([...related].sort()).toEqual([caba.id, palermo.id, soho.id].sort());
    expect(related).not.toContain(belgrano.id);
  });
});
