import { describe, expect, it } from 'vitest';

import { chatListingHref } from './listing-link';

const EMPTY = {
  operation: null,
  propertyType: null,
  location: null,
  currency: null,
  minPrice: null,
  maxPrice: null,
  minRooms: null,
  maxRooms: null,
  minBedrooms: null,
  withParking: false,
  catalogOmits: [],
  total: 12,
};

describe('chatListingHref', () => {
  it('turns the search of the agent into the listing URL with its filters', () => {
    const href = chatListingHref({
      ...EMPTY,
      operation: 'sale',
      propertyType: 'apartment',
      location: 'Villa Urquiza',
      currency: 'USD',
      maxPrice: 200_000,
      minRooms: 2,
    });

    expect(href).toBe(
      '/propiedades?operacion=venta&tipo=departamento&zona=Villa+Urquiza&moneda=usd&hasta=200000&ambientes=2&ambientes=3&ambientes=4',
    );
  });

  it('keeps the parking filter, which the listing has', () => {
    expect(chatListingHref({ ...EMPTY, withParking: true })).toBe('/propiedades?cochera=si');
  });

  it('keeps an exact number of rooms instead of widening it', () => {
    expect(chatListingHref({ ...EMPTY, minRooms: 2, maxRooms: 2 })).toBe(
      '/propiedades?ambientes=2',
    );
    expect(chatListingHref({ ...EMPTY, minRooms: 2, maxRooms: 3 })).toBe(
      '/propiedades?ambientes=2&ambientes=3',
    );
    expect(chatListingHref({ ...EMPTY, minRooms: 3, maxRooms: 6 })).toBe(
      '/propiedades?ambientes=3&ambientes=4',
    );
  });

  it('links the whole listing when the search has no filters', () => {
    expect(chatListingHref(EMPTY)).toBe('/propiedades');
  });

  it('drops unknown or invalid values', () => {
    expect(
      chatListingHref({ ...EMPTY, operation: 'barter', propertyType: 'castle', minRooms: -1 }),
    ).toBe('/propiedades');
  });
});
