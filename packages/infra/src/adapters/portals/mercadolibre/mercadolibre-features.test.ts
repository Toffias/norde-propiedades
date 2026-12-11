import { listingSource } from '@norde/core/portals/testing';
import { describe, expect, it } from 'vitest';

import { featureAttributes } from './mercadolibre-features';

const APARTMENT_SALE = 'MLA401686';

function valueOf(attributes: ReturnType<typeof featureAttributes>, id: string) {
  const found = attributes.find((a) => a.id === id);
  return found?.value_name ?? found?.value_id;
}

describe('featureAttributes', () => {
  it('marks what the property has as "Sí" and the rest of the category as "No"', () => {
    const attributes = featureAttributes(
      APARTMENT_SALE,
      listingSource({ featureKeys: ['service-gas-natural', 'room-balcon', 'amenity-pileta'] }),
    );
    expect(valueOf(attributes, 'HAS_NATURAL_GAS')).toBe('Sí');
    expect(valueOf(attributes, 'HAS_BALCONY')).toBe('Sí');
    expect(valueOf(attributes, 'HAS_SWIMMING_POOL')).toBe('Sí');
    expect(valueOf(attributes, 'HAS_GYM')).toBe('No');
    expect(valueOf(attributes, 'HAS_KITCHEN')).toBe('No');
  });

  it('leaves out what the category does not accept', () => {
    const ids = featureAttributes(
      APARTMENT_SALE,
      listingSource({ featureKeys: ['service-cloacas', 'room-altillo'] }),
    ).map((a) => a.id);
    expect(ids).not.toContain('HAS_DRAINAGE');
    expect(ids).not.toContain('HAS_ATTIC');
    expect(ids).not.toContain('LOT_WIDTH');
  });

  it('ignores catalog items it does not know, like the ones Norde adds', () => {
    const known = featureAttributes(APARTMENT_SALE, listingSource());
    const withUnknown = featureAttributes(
      APARTMENT_SALE,
      listingSource({ featureKeys: ['amenity-estilo-moderno', 'amenity-algo-nuevo'] }),
    );
    expect(withUnknown).toEqual(known);
  });

  it('marks one item as every attribute it stands for', () => {
    const attributes = featureAttributes(
      APARTMENT_SALE,
      listingSource({ featureKeys: ['room-living-comedor'] }),
    );
    expect(valueOf(attributes, 'HAS_LIVING_ROOM')).toBe('Sí');
    expect(valueOf(attributes, 'HAS_DINNING_ROOM')).toBe('Sí');
  });

  it('marks the toilette from the catalog or from the toilettes loaded', () => {
    const base = listingSource();
    const fromCount = featureAttributes(
      APARTMENT_SALE,
      listingSource({ characteristics: { ...base.characteristics, toilets: 1 } }),
    );
    const fromCatalog = featureAttributes(
      APARTMENT_SALE,
      listingSource({ featureKeys: ['room-toilette'] }),
    );
    expect(valueOf(fromCount, 'HAS_HALF_BATH')).toBe('Sí');
    expect(valueOf(fromCatalog, 'HAS_HALF_BATH')).toBe('Sí');
    expect(valueOf(featureAttributes(APARTMENT_SALE, base), 'HAS_HALF_BATH')).toBe('No');
  });

  it('counts the storage room and names 24-hour security', () => {
    const without = featureAttributes(APARTMENT_SALE, listingSource());
    const withBoth = featureAttributes(
      APARTMENT_SALE,
      listingSource({ featureKeys: ['room-baulera', 'amenity-seguridad-24-h'] }),
    );
    expect(valueOf(without, 'WAREHOUSES')).toBe('0');
    expect(valueOf(without, 'SECURITY_TYPE')).toBeUndefined();
    expect(valueOf(withBoth, 'WAREHOUSES')).toBe('1');
    expect(valueOf(withBoth, 'HAS_SECURITY')).toBe('Sí');
    expect(valueOf(withBoth, 'SECURITY_TYPE')).toBe('13836687');
  });

  it.each([
    ['4', '4'],
    [' 12 ', '12'],
    ['PB', '0'],
    ['Planta baja', '0'],
    ['Entrepiso', undefined],
    [undefined, undefined],
  ])('sends floor %j as %j', (floor, expected) => {
    const attributes = featureAttributes(APARTMENT_SALE, listingSource({ floor }));
    expect(valueOf(attributes, 'UNIT_FLOOR')).toBe(expected);
  });

  it('does not send the floor of a house', () => {
    const attributes = featureAttributes('MLA401685', listingSource({ kind: 'house', floor: '1' }));
    expect(valueOf(attributes, 'UNIT_FLOOR')).toBeUndefined();
  });

  it('sends the front and depth of a lot, and only its services', () => {
    const base = listingSource();
    const attributes = featureAttributes(
      'MLA401687',
      listingSource({
        kind: 'land',
        characteristics: { ...base.characteristics, frontM: 8.66, depthM: 30 },
        featureKeys: ['service-cloacas', 'room-cocina'],
      }),
    );
    expect(valueOf(attributes, 'LOT_WIDTH')).toBe('8.66 m');
    expect(valueOf(attributes, 'LOT_DEPTH')).toBe('30 m');
    expect(valueOf(attributes, 'HAS_DRAINAGE')).toBe('Sí');
    expect(attributes.map((a) => a.id)).not.toContain('HAS_KITCHEN');
  });

  it('sends the land surface of a house for rent', () => {
    const base = listingSource();
    const attributes = featureAttributes(
      'MLA1467',
      listingSource({
        kind: 'house',
        characteristics: { ...base.characteristics, surfaceLandM2: 250 },
      }),
    );
    expect(valueOf(attributes, 'LAND_AREA')).toBe('250 m²');
  });

  it('names 24-hour security with the ID of a house for sale', () => {
    const attributes = featureAttributes(
      'MLA401685',
      listingSource({ kind: 'house', featureKeys: ['amenity-seguridad-24-h'] }),
    );
    expect(valueOf(attributes, 'SECURITY_TYPE')).toBe('14263186');
  });

  describe('what Tokko sends with a value even without the data', () => {
    const TOKKO_APARTMENT_SALE = [
      'APARTMENTS_PER_FLOOR',
      'APARTMENT_PROPERTY_SUBTYPE',
      'BALCONY_AREA',
      'CONDO_VALUE',
      'FLOORS',
      'HAS_BASKETBALL_COURT',
      'HAS_BEDROOM_SUITE',
      'HAS_BREAKFAST_BAR',
      'HAS_BUSINESS_CENTER',
      'HAS_CINEMA_HALL',
      'HAS_CISTERN',
      'HAS_ELECTRIC_GENERATOR',
      'HAS_FRONT_DESK',
      'HAS_GOOD_QUALITY',
      'HAS_JACUZZI',
      'HAS_MULTIPLE_USE_COURT',
      'HAS_PADDLE_COURT',
      'HAS_PARTY_ROOM',
      'HAS_PLAYROOM',
      'HAS_ROOF_GARDEN',
      'IPTU_TAX',
      'IS_PROPERTY_IN_AUCTION',
      'SOCIAL_STRATUM',
      'TOWER_NUMBER',
      'WITH_GREEN_AREA',
      'WITH_SOCCER_FIELD',
      'WITH_SOLAR_ENERGY',
    ];

    it('sends them all to an apartment for sale, with the defaults', () => {
      const attributes = featureAttributes(APARTMENT_SALE, listingSource());
      const ids = attributes.map((a) => a.id);
      expect(ids).toEqual(expect.arrayContaining(TOKKO_APARTMENT_SALE));
      expect(ids).toEqual([...new Set(ids)]);
      for (const id of TOKKO_APARTMENT_SALE.filter(
        (i) => i.startsWith('HAS_') || i.startsWith('WITH_') || i.startsWith('IS_'),
      )) {
        expect(valueOf(attributes, id)).toBe('No');
      }
      for (const id of [
        'APARTMENTS_PER_FLOOR',
        'CONDO_VALUE',
        'FLOORS',
        'IPTU_TAX',
        'SOCIAL_STRATUM',
        'TOWER_NUMBER',
      ]) {
        expect(valueOf(attributes, id)).toBe('0');
      }
      expect(valueOf(attributes, 'BALCONY_AREA')).toBe('0 m²');
      expect(valueOf(attributes, 'APARTMENT_PROPERTY_SUBTYPE')).toBe('266319');
    });

    it('sends the gated community flag of Tokko only where MercadoLibre stored it', () => {
      const sale = featureAttributes(APARTMENT_SALE, listingSource());
      expect(valueOf(sale, 'WITH_GATED_COMMUNITY')).toBe('No');
      const rent = featureAttributes('MLA1473', listingSource()).map((a) => a.id);
      expect(rent).not.toContain('WITH_GATED_COMMUNITY');
    });

    it('never sends what has no neutral value', () => {
      const ids = featureAttributes(APARTMENT_SALE, listingSource()).map((a) => a.id);
      expect(ids).not.toContain('APARTMENT_NUMBER');
    });

    it('leaves the auction out of a rental, where it does not exist', () => {
      const ids = featureAttributes('MLA1473', listingSource()).map((a) => a.id);
      expect(ids).toEqual(
        expect.arrayContaining(
          TOKKO_APARTMENT_SALE.filter((id) => id !== 'IS_PROPERTY_IN_AUCTION'),
        ),
      );
      expect(ids).not.toContain('IS_PROPERTY_IN_AUCTION');
    });

    it('marks them "Sí" from the catalog', () => {
      const attributes = featureAttributes(
        APARTMENT_SALE,
        listingSource({
          featureKeys: [
            'amenity-sum',
            'amenity-jacuzzi',
            'room-suite',
            'service-cisterna',
            'amenity-grupo-electrogeno',
            'amenity-paneles-solares',
            'amenity-cancha-de-paddle',
          ],
        }),
      );
      for (const id of [
        'HAS_MULTIPURPOSE_ROOM',
        'HAS_PARTY_ROOM',
        'HAS_JACUZZI',
        'HAS_BEDROOM_SUITE',
        'HAS_CISTERN',
        'HAS_ELECTRIC_GENERATOR',
        'WITH_SOLAR_ENERGY',
        'HAS_PADDLE_COURT',
      ]) {
        expect(valueOf(attributes, id)).toBe('Sí');
      }
      expect(valueOf(attributes, 'HAS_GOOD_QUALITY')).toBe('No');
      expect(valueOf(attributes, 'IS_PROPERTY_IN_AUCTION')).toBe('No');
    });

    it('sends the unit as the apartment number, which MercadoLibre does not show', () => {
      expect(
        valueOf(
          featureAttributes(APARTMENT_SALE, listingSource({ unit: ' B ' })),
          'APARTMENT_NUMBER',
        ),
      ).toBe('B');
      expect(
        valueOf(
          featureAttributes(APARTMENT_SALE, listingSource({ unit: ' ' })),
          'APARTMENT_NUMBER',
        ),
      ).toBeUndefined();
    });

    it('calls a one-room apartment a studio', () => {
      const base = listingSource();
      const attributes = featureAttributes(
        APARTMENT_SALE,
        listingSource({ characteristics: { ...base.characteristics, rooms: 1 } }),
      );
      expect(valueOf(attributes, 'APARTMENT_PROPERTY_SUBTYPE')).toBe('266321');
    });

    it('counts one floor for a single-storey house, never for an apartment', () => {
      const keys = ['amenity-una-planta'];
      const house = featureAttributes(
        'MLA401685',
        listingSource({ kind: 'house', featureKeys: keys }),
      );
      const apartment = featureAttributes(APARTMENT_SALE, listingSource({ featureKeys: keys }));
      expect(valueOf(house, 'FLOORS')).toBe('1');
      expect(valueOf(apartment, 'FLOORS')).toBe('0');
      expect(
        valueOf(featureAttributes('MLA401685', listingSource({ kind: 'house' })), 'FLOORS'),
      ).toBe('0');
    });

    it('sends a house only what its category has', () => {
      const sale = featureAttributes('MLA401685', listingSource({ kind: 'house' })).map(
        (a) => a.id,
      );
      const rent = featureAttributes('MLA1467', listingSource({ kind: 'house' })).map((a) => a.id);
      expect(sale).toEqual(
        expect.arrayContaining(['HAS_PARTY_ROOM', 'IS_PROPERTY_IN_AUCTION', 'IPTU_TAX']),
      );
      expect(sale).not.toContain('CONDO_VALUE');
      expect(sale).not.toContain('APARTMENTS_PER_FLOOR');
      expect(rent).toEqual(expect.arrayContaining(['CONDO_VALUE', 'HAS_JACUZZI', 'BALCONY_AREA']));
      expect(rent).not.toContain('HAS_PARTY_ROOM');
      expect(rent).not.toContain('IS_PROPERTY_IN_AUCTION');
    });

    it('sends the foreign taxes in 0 and the quality in "No" outside housing too', () => {
      const land = featureAttributes('MLA401687', listingSource({ kind: 'land' }));
      const garage = featureAttributes('MLA50543', listingSource({ kind: 'garage' }));
      expect(valueOf(land, 'IPTU_TAX')).toBe('0');
      expect(valueOf(land, 'IS_PROPERTY_IN_AUCTION')).toBe('No');
      expect(valueOf(garage, 'HAS_GOOD_QUALITY')).toBe('No');
      expect(valueOf(garage, 'IPTU_TAX')).toBeUndefined();
    });
  });

  it('sends nothing for a category it does not know', () => {
    expect(featureAttributes('MLA999999', listingSource({ featureKeys: ['room-balcon'] }))).toEqual(
      [],
    );
  });
});
