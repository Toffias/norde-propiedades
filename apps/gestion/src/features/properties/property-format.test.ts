import { describe, expect, it } from 'vitest';

import { EMPTY_VALUE } from '../../lib/format';
import { placeLabel } from './property-format';

describe('placeLabel', () => {
  it('does not repeat a city named like its province', () => {
    expect(placeLabel(['Palermo', 'CABA', 'CABA'])).toBe('Palermo, CABA');
    expect(placeLabel(['Palermo', 'CABA', 'caba'])).toBe('Palermo, CABA');
  });

  it('keeps different parts in order and skips the empty ones', () => {
    expect(placeLabel(['Centro', 'Rosario', 'Santa Fe'])).toBe('Centro, Rosario, Santa Fe');
    expect(placeLabel(['', 'Rosario', ' '])).toBe('Rosario');
  });

  it('shows the empty value when there is no location', () => {
    expect(placeLabel(['', '', ''])).toBe(EMPTY_VALUE);
  });
});
