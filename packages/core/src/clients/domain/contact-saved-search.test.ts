import { describe, expect, it } from 'vitest';

import {
  contactSearchFields,
  mergeContactSearch,
  UNCONFIRMED_ZONE_PREFIX,
  type ContactSearchCriteria,
} from './contact-saved-search';

const OPPORTUNITY_ID = '00000000-0000-7000-8000-000000000001';
const LOCATION_ID = '00000000-0000-7000-8000-0000000000b1';

function criteria(overrides: Partial<ContactSearchCriteria> = {}): ContactSearchCriteria {
  return {
    opportunityId: OPPORTUNITY_ID,
    operation: 'sale',
    propertyType: undefined,
    currency: undefined,
    minPriceCents: undefined,
    maxPriceCents: undefined,
    minRooms: undefined,
    locationIds: [],
    locationText: undefined,
    ...overrides,
  };
}

describe('contactSearchFields', () => {
  it('needs a preference besides the operation', () => {
    expect(contactSearchFields(criteria())).toBeUndefined();
    expect(contactSearchFields(criteria({ locationText: '  ' }))).toBeUndefined();
    expect(contactSearchFields(criteria({ minRooms: 0 }))).toBeUndefined();
    expect(contactSearchFields(criteria({ maxPriceCents: 100n }))).toBeUndefined();
  });

  it('saves the criteria without automatic sending', () => {
    expect(
      contactSearchFields(
        criteria({
          propertyType: 'apartment',
          currency: 'USD',
          maxPriceCents: 12_000_000n,
          minRooms: 2,
          locationIds: [LOCATION_ID, LOCATION_ID],
          locationText: 'Mataderos',
        }),
      ),
    ).toEqual({
      name: undefined,
      opportunityId: OPPORTUNITY_ID,
      operation: 'sale',
      propertyTypes: ['apartment'],
      currency: 'USD',
      minPriceCents: undefined,
      maxPriceCents: 12_000_000n,
      locationIds: [LOCATION_ID],
      minRooms: 2,
      autoSend: false,
      frequency: 'weekly',
    });
  });

  it('names the search after the zone it could not find', () => {
    const fields = contactSearchFields(criteria({ locationText: ' Villa Ensueño ' }));
    expect(fields?.name).toBe(`${UNCONFIRMED_ZONE_PREFIX}Villa Ensueño`);
    expect(fields?.locationIds).toEqual([]);
  });

  it('cuts a long zone to the name limit', () => {
    const fields = contactSearchFields(criteria({ locationText: 'x'.repeat(200) }));
    expect(fields?.name).toHaveLength(80);
  });

  it('keeps the maximum price when the range is inverted and drops a zero minimum', () => {
    expect(
      contactSearchFields(criteria({ currency: 'USD', minPriceCents: 500n, maxPriceCents: 100n })),
    ).toMatchObject({ minPriceCents: undefined, maxPriceCents: 100n });
    expect(
      contactSearchFields(criteria({ currency: 'USD', minPriceCents: 0n, maxPriceCents: 100n })),
    ).toMatchObject({ minPriceCents: undefined, maxPriceCents: 100n });
  });

  it('drops rooms out of range', () => {
    expect(contactSearchFields(criteria({ minRooms: 25, propertyType: 'house' }))?.minRooms).toBe(
      undefined,
    );
  });
});

describe('mergeContactSearch', () => {
  const incoming = contactSearchFields(criteria({ minRooms: 3, locationIds: [LOCATION_ID] }));
  if (!incoming) throw new Error('Expected fields');

  it('keeps the name, sending and frequency the advisor chose', () => {
    const current = { ...incoming, name: 'Para Ana', autoSend: true, frequency: 'daily' as const };
    expect(mergeContactSearch(current, { ...incoming, minRooms: 4 })).toEqual({
      ...incoming,
      minRooms: 4,
      name: 'Para Ana',
      autoSend: true,
      frequency: 'daily',
    });
  });

  it('replaces the name it set for an unconfirmed zone', () => {
    const current = { ...incoming, name: `${UNCONFIRMED_ZONE_PREFIX}Mataderos` };
    expect(mergeContactSearch(current, incoming).name).toBeUndefined();
  });
});
