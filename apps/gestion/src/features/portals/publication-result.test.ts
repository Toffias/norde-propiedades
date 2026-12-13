import { describe, expect, it } from 'vitest';

import { confirmPublication } from './publication-result';

const sale = {
  propertyId: '01920000-0000-7000-8000-0000000000b1',
  portal: 'mercadolibre',
  operation: 'sale',
  listingType: 'simple',
} as const;

describe('confirmPublication', () => {
  it.each([
    ['simple', 'featured'],
    ['featured', 'simple'],
  ] as const)('requires a new check when switching from %s to %s', (from, to) => {
    const checked = { ...sale, listingType: from };
    const current = { ...sale, listingType: to };
    expect(confirmPublication(checked, current)).toBeUndefined();
    expect(confirmPublication(current, current)).toEqual({ ...current, allowDuplicate: true });
  });

  it('invalidates a previous plan even when the listing type remains the same', () => {
    const checked = { propertyId: sale.propertyId, portal: 'zonaprop', plan: 'SIMPLE' } as const;
    expect(confirmPublication(checked, { ...checked, plan: 'HOME' })).toBeUndefined();
    expect(confirmPublication(checked, checked)).toEqual({ ...checked, allowDuplicate: true });
  });

  it('does not reuse an exception after a refresh changes the property, operation or portal', () => {
    expect(confirmPublication(undefined, sale)).toBeUndefined();
    expect(
      confirmPublication(sale, { ...sale, propertyId: '01920000-0000-7000-8000-0000000000b2' }),
    ).toBeUndefined();
    expect(confirmPublication(sale, { ...sale, operation: 'rent' })).toBeUndefined();
    expect(confirmPublication(sale, { ...sale, portal: 'zonaprop' })).toBeUndefined();
  });
});
