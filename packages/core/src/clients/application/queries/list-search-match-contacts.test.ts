import { describe, expect, it } from 'vitest';

import { PANEL_ROOM_OPTIONS } from '../../../properties/contracts';
import { Actor, type PageSlice } from '../../../shared';
import { unwrap, unwrapErr } from '../../../shared/testing';
import { SEARCH_MATCH_OPEN_ROOM_OPTION } from '../../contracts';
import { AGENT_ID, BRANCH_ID, InMemoryClientAgents, TEST_OUTSIDER } from '../../testing';
import type {
  SearchLocationScope,
  SearchMatchContactItem,
  SearchMatchContactsCriteria,
  SearchMatchContactsQuery,
} from '../ports/search-match-query';

import { ListSearchMatchContacts } from './list-search-match-contacts';

const CABA = '01920000-0000-7000-8001-0000000000a1';
const PALERMO = '01920000-0000-7000-8001-0000000000a2';
const SOHO = '01920000-0000-7000-8001-0000000000a3';
const CLIENT_ID = '00000000-0000-7000-8000-0000000000d1';

const TEST_AGENT = Actor.user(AGENT_ID, ['clients:read']).withBranch(BRANCH_ID);

class StubSearchMatchQuery implements SearchMatchContactsQuery {
  readonly requests: SearchMatchContactsCriteria[] = [];
  items: readonly SearchMatchContactItem[] = [];

  list(criteria: SearchMatchContactsCriteria): Promise<PageSlice<SearchMatchContactItem>> {
    this.requests.push(criteria);
    return Promise.resolve({ items: this.items, total: 31 });
  }
}

class StubLocationScope implements SearchLocationScope {
  related(locationIds: readonly string[]) {
    return Promise.resolve(locationIds.includes(PALERMO) ? [PALERMO, CABA, SOHO] : []);
  }
}

function anItem(overrides: Partial<SearchMatchContactItem> = {}): SearchMatchContactItem {
  return {
    id: CLIENT_ID,
    name: 'Ana Pérez',
    agentId: AGENT_ID,
    clientTypes: [],
    search: {
      id: '00000000-0000-7000-8000-0000000000e1',
      name: undefined,
      operation: 'sale',
      propertyTypes: ['apartment'],
      currency: 'USD',
      minPriceCents: undefined,
      maxPriceCents: 15_000_000n,
      minRooms: 2,
      locationCount: 1,
      updatedAt: new Date('2026-03-01T12:00:00Z'),
    },
    matchingSearchCount: 1,
    hasEmail: true,
    hasPhone: true,
    lastSentAt: undefined,
    ...overrides,
  };
}

function setup() {
  const matches = new StubSearchMatchQuery();
  const list = new ListSearchMatchContacts({
    matches,
    locations: new StubLocationScope(),
    agents: new InMemoryClientAgents(),
  });
  return { matches, list };
}

describe('ListSearchMatchContacts', () => {
  it('expands the locations, normalizes the criteria and pages in the query', async () => {
    const { matches, list } = setup();
    matches.items = [anItem()];

    const page = unwrap(
      await list.execute(
        {
          operation: 'sale',
          propertyType: 'apartment',
          location: PALERMO,
          currency: 'USD',
          maxPrice: '150000',
          rooms: ['2', '3'],
          page: 2,
          pageSize: 10,
          sort: '-lastSentAt',
        },
        TEST_AGENT,
      ),
    );

    expect(matches.requests).toEqual([
      {
        filter: {
          operation: 'sale',
          propertyTypes: ['apartment'],
          locationIds: [PALERMO, CABA, SOHO],
          price: { currency: 'USD', minCents: undefined, maxCents: 15_000_000n },
          roomsUpTo: 3,
        },
        visibility: { kind: 'own', ownerId: AGENT_ID },
        sort: { field: 'lastSentAt', direction: 'desc' },
        offset: 10,
        limit: 10,
      },
    ]);
    expect(page).toMatchObject({ page: 2, pageSize: 10, total: 31 });
    expect(page.items).toEqual([
      expect.objectContaining({
        id: CLIENT_ID,
        agent: { id: AGENT_ID, name: 'Camila' },
        contactMasked: false,
      }),
    ]);
  });

  it('keeps a location missing from the catalog, so nothing broader matches', async () => {
    const { matches, list } = setup();

    unwrap(await list.execute({ location: CABA }, TEST_AGENT));

    expect(matches.requests[0]?.filter.locationIds).toEqual([CABA]);
  });

  it('masks owners for whoever cannot see their data', async () => {
    const { matches, list } = setup();
    matches.items = [anItem({ clientTypes: ['owner_seller'] })];

    const page = unwrap(await list.execute({}, TEST_AGENT));

    expect(page.items[0]?.contactMasked).toBe(true);
  });

  it('rejects a price without a currency', async () => {
    const { list } = setup();
    expect(unwrapErr(await list.execute({ maxPrice: '100' }, TEST_AGENT))).toMatchObject({
      type: 'InvalidInput',
    });
  });

  it('needs to see contacts', async () => {
    const { list } = setup();
    expect(unwrapErr(await list.execute({}, TEST_OUTSIDER))).toEqual({ type: 'Forbidden' });
  });

  it('treats the last room option as "or more"', () => {
    expect(SEARCH_MATCH_OPEN_ROOM_OPTION).toBe(PANEL_ROOM_OPTIONS[PANEL_ROOM_OPTIONS.length - 1]);
  });
});
