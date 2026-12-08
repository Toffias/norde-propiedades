import { describe, expect, it } from 'vitest';

import { neighborhoodKey, withNeighborhoodCovers } from './neighborhood-covers';

const developmentPhoto = { src: '/fotos/emp.webp', width: 800, height: 600, alt: 'Edificio' };
const payloadPhoto = { src: '/api/media/file/luro.jpg', width: 1200, height: 1600, alt: 'Luro' };

describe('neighborhoodKey', () => {
  it('ignores accents, case and extra spaces', () => {
    expect(neighborhoodKey('  Ramos   Mejía ')).toBe('ramos mejia');
    expect(neighborhoodKey('RAMOS MEJIA')).toBe('ramos mejia');
  });
});

describe('withNeighborhoodCovers', () => {
  it('uses the Payload cover when there is one, and the development photo otherwise', () => {
    const neighborhoods = [
      { locationId: 'a', name: 'Villa Luro', developmentCount: 2, cover: developmentPhoto },
      { locationId: 'b', name: 'Liniers', developmentCount: 1, cover: developmentPhoto },
      { locationId: 'c', name: 'Mataderos', developmentCount: 1, cover: null },
    ];
    const covers = new Map([[neighborhoodKey('villa luro'), payloadPhoto]]);

    expect(withNeighborhoodCovers(neighborhoods, covers).map((n) => n.cover)).toEqual([
      payloadPhoto,
      developmentPhoto,
      null,
    ]);
  });
});
