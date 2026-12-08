import type { SearchMatchSearchSummary } from '@norde/core/clients/contracts';
import { describe, expect, it } from 'vitest';

import { mailtoHref, searchDetail, searchTitle } from './search-match-format';

function aSearch(overrides: Partial<SearchMatchSearchSummary> = {}): SearchMatchSearchSummary {
  return {
    id: 's1',
    name: undefined,
    operation: 'sale',
    propertyTypes: ['apartment', 'ph'],
    currency: 'USD',
    minPriceCents: undefined,
    maxPriceCents: 15_000_000n,
    minRooms: 2,
    locationCount: 3,
    updatedAt: new Date('2026-12-01T12:00:00Z'),
    ...overrides,
  };
}

describe('searchTitle and searchDetail', () => {
  it('summarize what the contact is looking for', () => {
    expect(searchTitle(aSearch())).toBe('Venta · Departamento, PH');
    expect(searchDetail(aSearch())).toMatch(/^Hasta US\$\s?150\.000 · 2\+ amb\. · 3 zonas$/);
  });

  it('say any zone without locations and skip what the search leaves open', () => {
    expect(
      searchDetail(aSearch({ currency: undefined, minRooms: undefined, locationCount: 0 })),
    ).toBe('Cualquier zona');
    expect(searchTitle(aSearch({ propertyTypes: [] }))).toBe('Venta');
  });
});

describe('mailtoHref', () => {
  it('puts the recipients in bcc and encodes subject and body', () => {
    expect(
      mailtoHref({ bcc: ['a@x.com', 'b@x.com'], subject: 'Hola & chau', body: 'Línea 1\nLínea 2' }),
    ).toBe(
      'mailto:?bcc=a%40x.com%2Cb%40x.com&subject=Hola%20%26%20chau&body=L%C3%ADnea%201%0AL%C3%ADnea%202',
    );
  });
});
