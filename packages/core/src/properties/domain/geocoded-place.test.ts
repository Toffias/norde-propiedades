import { describe, expect, it } from 'vitest';

import { catalogPlaceNames } from './geocoded-place';

describe('catalogPlaceNames', () => {
  it('names the city of Buenos Aires as CABA, with its neighborhood', () => {
    expect(
      catalogPlaceNames({
        neighborhood: 'Palermo',
        locality: 'Buenos Aires',
        province: 'Ciudad Autónoma de Buenos Aires',
      }),
    ).toEqual({ province: 'CABA', city: 'CABA', neighborhood: 'Palermo' });
  });

  it('does not take "Buenos Aires" as a neighborhood of CABA', () => {
    expect(
      catalogPlaceNames({ locality: 'Buenos Aires', province: 'Ciudad Autónoma de Buenos Aires' }),
    ).toEqual({ province: 'CABA', city: 'CABA', neighborhood: '' });
  });

  it('uses the partido as the city and the locality as the neighborhood in the province', () => {
    expect(
      catalogPlaceNames({
        locality: 'Ramos Mejía',
        district: 'Partido de La Matanza',
        province: 'Buenos Aires',
      }),
    ).toEqual({ province: 'Buenos Aires', city: 'La Matanza', neighborhood: 'Ramos Mejía' });
  });

  it('uses the locality as the city when it is the partido itself', () => {
    expect(
      catalogPlaceNames({
        neighborhood: 'Centro',
        locality: 'Pilar',
        district: 'Partido del Pilar',
        province: 'Buenos Aires',
      }),
    ).toEqual({ province: 'Buenos Aires', city: 'Pilar', neighborhood: 'Centro' });
    expect(
      catalogPlaceNames({
        locality: 'Tigre',
        district: 'Partido de Tigre',
        province: 'Buenos Aires',
      }),
    ).toEqual({ province: 'Buenos Aires', city: 'Tigre', neighborhood: '' });
  });

  it('falls back to the locality when there is no partido', () => {
    expect(
      catalogPlaceNames({ neighborhood: 'Centro', locality: 'Rosario', province: 'Santa Fe' }),
    ).toEqual({ province: 'Santa Fe', city: 'Rosario', neighborhood: 'Centro' });
  });
});
