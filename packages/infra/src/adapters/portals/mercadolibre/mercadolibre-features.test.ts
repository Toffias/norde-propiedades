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

  it('sends nothing for a category it does not know', () => {
    expect(featureAttributes('MLA999999', listingSource({ featureKeys: ['room-balcon'] }))).toEqual(
      [],
    );
  });
});
