import { describe, expect, it } from 'vitest';

import {
  savedSearchFilter,
  savedSearchMatchesFilter,
  type SavedSearchFilterValues,
} from './saved-search-filter';
import type { MatchableSearch } from './saved-search-match';

const CABA = 'caba';
const PALERMO = 'palermo';

function values(overrides: Partial<SavedSearchFilterValues> = {}): SavedSearchFilterValues {
  return {
    operation: undefined,
    propertyTypes: [],
    locationIds: [],
    currency: undefined,
    minPriceCents: undefined,
    maxPriceCents: undefined,
    rooms: [],
    openRoomOption: '4',
    ...overrides,
  };
}

function search(overrides: Partial<MatchableSearch> = {}): MatchableSearch {
  return {
    operation: 'sale',
    propertyTypes: [],
    currency: undefined,
    minPriceCents: undefined,
    maxPriceCents: undefined,
    locationIds: [],
    minRooms: undefined,
    ...overrides,
  };
}

describe('savedSearchFilter', () => {
  it('keeps the price only with a currency and a bound', () => {
    expect(savedSearchFilter(values({ currency: 'USD' })).price).toBeUndefined();
    expect(savedSearchFilter(values({ minPriceCents: 1n })).price).toBeUndefined();
    expect(savedSearchFilter(values({ currency: 'USD', maxPriceCents: 10n })).price).toEqual({
      currency: 'USD',
      minCents: undefined,
      maxCents: 10n,
    });
  });

  it('takes the highest room option as the cap, and none with "or more"', () => {
    expect(savedSearchFilter(values({ rooms: ['2', '3'] })).roomsUpTo).toBe(3);
    expect(savedSearchFilter(values({ rooms: ['2', '4'] })).roomsUpTo).toBeUndefined();
    expect(savedSearchFilter(values()).roomsUpTo).toBeUndefined();
  });
});

describe('savedSearchMatchesFilter', () => {
  it('matches any search with an empty filter', () => {
    expect(savedSearchMatchesFilter(search(), savedSearchFilter(values()))).toBe(true);
  });

  it('needs the same operation', () => {
    const filter = savedSearchFilter(values({ operation: 'rent' }));
    expect(savedSearchMatchesFilter(search({ operation: 'sale' }), filter)).toBe(false);
    expect(savedSearchMatchesFilter(search({ operation: 'rent' }), filter)).toBe(true);
  });

  it('needs a shared type unless the search takes any', () => {
    const filter = savedSearchFilter(values({ propertyTypes: ['apartment'] }));
    expect(savedSearchMatchesFilter(search({ propertyTypes: ['house'] }), filter)).toBe(false);
    expect(
      savedSearchMatchesFilter(search({ propertyTypes: ['house', 'apartment'] }), filter),
    ).toBe(true);
    expect(savedSearchMatchesFilter(search(), filter)).toBe(true);
  });

  it('needs a shared location unless the search takes any', () => {
    const filter = savedSearchFilter(values({ locationIds: [PALERMO, CABA] }));
    expect(savedSearchMatchesFilter(search({ locationIds: ['belgrano'] }), filter)).toBe(false);
    expect(savedSearchMatchesFilter(search({ locationIds: [CABA] }), filter)).toBe(true);
    expect(savedSearchMatchesFilter(search(), filter)).toBe(true);
  });

  it('needs a minimum of rooms the filter reaches', () => {
    const filter = savedSearchFilter(values({ rooms: ['2', '3'] }));
    expect(savedSearchMatchesFilter(search({ minRooms: 4 }), filter)).toBe(false);
    expect(savedSearchMatchesFilter(search({ minRooms: 3 }), filter)).toBe(true);
    expect(savedSearchMatchesFilter(search(), filter)).toBe(true);
  });

  it('needs an overlapping price range in the same currency', () => {
    const filter = savedSearchFilter(
      values({ currency: 'USD', minPriceCents: 100n, maxPriceCents: 200n }),
    );
    const usd = (min?: bigint, max?: bigint) =>
      search({ currency: 'USD', minPriceCents: min, maxPriceCents: max });
    expect(savedSearchMatchesFilter(usd(150n, 300n), filter)).toBe(true);
    expect(savedSearchMatchesFilter(usd(undefined, 100n), filter)).toBe(true);
    expect(savedSearchMatchesFilter(usd(201n), filter)).toBe(false);
    expect(savedSearchMatchesFilter(usd(undefined, 99n), filter)).toBe(false);
    expect(savedSearchMatchesFilter(search({ currency: 'ARS', maxPriceCents: 150n }), filter)).toBe(
      false,
    );
    expect(savedSearchMatchesFilter(search(), filter)).toBe(true);
  });
});
