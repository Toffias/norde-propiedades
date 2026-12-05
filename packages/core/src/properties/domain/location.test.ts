import { describe, expect, it } from 'vitest';

import { locationContext, locationPlace } from './location';

describe('locationContext', () => {
  it('leaves out the country and repeated names', () => {
    expect(locationContext('Palermo', ['Argentina', 'CABA', 'CABA'])).toBe('CABA');
  });

  it('lists the closest ancestors first, two at most', () => {
    expect(
      locationContext('Villa Luzuriaga', ['Argentina', 'Buenos Aires', 'La Matanza', 'San Justo']),
    ).toBe('San Justo, La Matanza');
  });

  it('skips an ancestor named like the location itself', () => {
    expect(locationContext('CABA', ['Argentina', 'CABA'])).toBe('');
  });

  it('is empty for a top-level location', () => {
    expect(locationContext('Argentina', [])).toBe('');
  });
});

describe('locationPlace', () => {
  it('names the CABA province "Buenos Aires" and keeps the city', () => {
    expect(locationPlace(['Argentina', 'CABA', 'CABA'])).toBe('CABA, Buenos Aires, Argentina');
  });

  it('lists every ancestor from the closest to the country', () => {
    expect(locationPlace(['Argentina', 'Buenos Aires', 'La Matanza'])).toBe(
      'La Matanza, Buenos Aires, Argentina',
    );
  });

  it('only renames the province level', () => {
    expect(locationPlace(['Argentina', 'Córdoba', 'CABA'])).toBe('CABA, Córdoba, Argentina');
  });

  it('is empty for a country', () => {
    expect(locationPlace([])).toBe('');
  });
});
