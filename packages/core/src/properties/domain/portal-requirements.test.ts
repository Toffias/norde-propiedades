import { describe, expect, it } from 'vitest';

import { PORTAL_REQUIRED_FIELD_VALUES } from '../contracts';
import {
  PORTAL_REQUIRED_FIELDS,
  portalRequiredFields,
  portalRequiredFieldsByKind,
  portalRequiredFieldsForType,
} from './portal-requirements';
import { PROPERTY_KINDS } from './property-catalog';

describe('portalRequiredFields', () => {
  it('always asks for the price, the location, the coordinates and the description', () => {
    for (const kind of PROPERTY_KINDS) {
      expect(portalRequiredFields(kind)).toEqual(
        expect.arrayContaining(['price', 'location', 'coordinates', 'description']),
      );
    }
  });

  it('asks for the surfaces and rooms MercadoLibre needs for each type', () => {
    expect(portalRequiredFields('apartment')).toEqual(
      expect.arrayContaining(['surfaceTotalM2', 'surfaceCoveredM2', 'rooms', 'bedrooms']),
    );
    expect(portalRequiredFields('house')).not.toContain('rooms');
    expect(portalRequiredFields('land')).toEqual(expect.arrayContaining(['surfaceTotalM2']));
    expect(portalRequiredFields('land')).not.toContain('bathrooms');
  });

  it('lists every type for the forms where the type can change', () => {
    const byKind = portalRequiredFieldsByKind();
    for (const kind of PROPERTY_KINDS) expect(byKind[kind]).toEqual(portalRequiredFields(kind));
  });
});

describe('PORTAL_REQUIRED_FIELDS', () => {
  it('matches the values the panel receives', () => {
    expect([...PORTAL_REQUIRED_FIELDS]).toEqual([...PORTAL_REQUIRED_FIELD_VALUES]);
  });
});

describe('portalRequiredFieldsForType', () => {
  it('uses the rules of a known type', () => {
    expect(portalRequiredFieldsForType('land')).toEqual(portalRequiredFields('land'));
  });

  it('asks only for the common data when the type is not in the catalog', () => {
    expect(portalRequiredFieldsForType('castle')).toEqual([
      'price',
      'location',
      'coordinates',
      'description',
    ]);
  });
});
