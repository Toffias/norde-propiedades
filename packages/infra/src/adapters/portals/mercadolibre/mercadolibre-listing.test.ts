import { listingSource } from '@norde/core/portals/testing';
import { PROPERTY_KINDS, portalRequiredFields } from '@norde/core/properties';
import { describe, expect, it } from 'vitest';

import { featureAttributes } from './mercadolibre-features';
import {
  REQUIRED,
  categoryOf,
  listingAttributes,
  listingPrice,
  listingProblems,
  sellerContact,
  splitPhone,
  whatsappContact,
} from './mercadolibre-listing';

const SALE = {
  kind: 'property',
  listingId: '01920000-0000-7000-8000-00000000a001',
  source: listingSource(),
  operation: 'sale',
  listingType: 'simple',
  plan: undefined,
} as const;

describe('categoryOf', () => {
  it('uses the individual-property leaf, never developments', () => {
    expect(categoryOf('apartment', 'sale')).toBe('MLA401686');
    expect(categoryOf('house', 'rent')).toBe('MLA1467');
    expect(categoryOf('garage', 'sale')).toBe('MLA50543');
    // ML no separa depósitos de galpones.
    expect(categoryOf('storage', 'sale')).toBe(categoryOf('warehouse', 'sale'));
    expect(categoryOf('storage', 'rent')).toBe(categoryOf('warehouse', 'rent'));
  });

  it('has no temporary rent for land, offices and the like', () => {
    expect(categoryOf('land', 'temporary_rent')).toBeUndefined();
    expect(categoryOf('office', 'temporary_rent')).toBeUndefined();
  });
});

describe('listingProblems', () => {
  it('accepts a complete apartment', () => {
    expect(listingProblems(SALE)).toEqual([]);
  });

  it('lists the required data that is missing', () => {
    const source = listingSource({
      characteristics: {
        ...listingSource().characteristics,
        surfaceCoveredM2: undefined,
        rooms: undefined,
      },
    });
    expect(listingProblems({ ...SALE, source })).toEqual([
      'Falta la superficie cubierta.',
      'Faltan los ambientes.',
    ]);
  });

  it('does not ask for parking spaces: empty is sent as 0', () => {
    const source = listingSource();
    expect(source.characteristics.parkingSpaces).toBeUndefined();
    expect(listingProblems({ ...SALE, source })).toEqual([]);
  });

  it('requires a photo, a WhatsApp and a location', () => {
    const source = listingSource({
      photos: [],
      contact: { ...listingSource().contact, whatsapp: undefined },
      location: { province: undefined, city: undefined, neighborhood: undefined },
    });
    expect(listingProblems({ ...SALE, source })).toHaveLength(3);
  });

  it('names the branch that has no WhatsApp', () => {
    const source = listingSource({ contact: { ...listingSource().contact, whatsapp: undefined } });
    expect(listingProblems({ ...SALE, source })).toEqual([
      'La sucursal Casa central no tiene WhatsApp: cargalo en Mi empresa → Sucursales. MercadoLibre lo exige en cada aviso.',
    ]);
  });

  it('says when the branch WhatsApp is not an Argentine number', () => {
    const source = listingSource({
      contact: { ...listingSource().contact, whatsapp: '+59899123456' },
    });
    expect(listingProblems({ ...SALE, source })).toEqual([
      'El WhatsApp de la sucursal Casa central no es de Argentina (+54): MercadoLibre solo toma números argentinos. Cambialo en Mi empresa → Sucursales.',
    ]);
  });

  it('rejects a branch WhatsApp that is invalid or a landline', () => {
    const problems = (whatsapp: string) =>
      listingProblems({
        ...SALE,
        source: listingSource({ contact: { ...listingSource().contact, whatsapp } }),
      });
    expect(problems('+54911660000')).toEqual([
      'El WhatsApp de la sucursal Casa central no es un número válido de Argentina. Revisalo en Mi empresa → Sucursales.',
    ]);
    expect(problems('+541148000000')).toEqual([
      'El WhatsApp de la sucursal Casa central es un número fijo o le falta el 9 de celular (+54 9 …): MercadoLibre lo toma como celular de WhatsApp. Corregilo en Mi empresa → Sucursales.',
    ]);
    expect(problems('+5493515551234')).toEqual([]);
  });

  it('tells a property without a branch to pick its producer again', () => {
    const source = listingSource({
      contact: {
        fromBranch: false,
        name: 'Norde Propiedades',
        email: undefined,
        phone: undefined,
        whatsapp: undefined,
        schedule: undefined,
      },
    });
    const problems = listingProblems({ ...SALE, source });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('La propiedad no tiene sucursal');
    expect(problems[0]).toContain('Cambiar captador');
  });

  it('does not publish temporary rents yet', () => {
    expect(listingProblems({ ...SALE, operation: 'temporary_rent' })[0]).toContain('temporario');
  });

  it('only asks a garage for its surface', () => {
    const source = listingSource({
      kind: 'garage',
      characteristics: {
        ...listingSource().characteristics,
        surfaceCoveredM2: undefined,
        rooms: undefined,
        bedrooms: undefined,
        bathrooms: undefined,
      },
    });
    expect(listingProblems({ ...SALE, source })).toEqual([]);
  });

  it('takes the land surface for a lot', () => {
    const source = listingSource({
      kind: 'land',
      characteristics: {
        ...listingSource().characteristics,
        surfaceTotalM2: undefined,
        surfaceLandM2: 300,
      },
    });
    expect(listingProblems({ ...SALE, source })).toEqual([]);
  });
});

describe('listingAttributes', () => {
  it('maps an apartment for sale', () => {
    const attributes = listingAttributes(SALE);
    expect(attributes.slice(0, 13)).toEqual([
      { id: 'TOTAL_AREA', value_name: '70 m²' },
      { id: 'COVERED_AREA', value_name: '65 m²' },
      { id: 'ROOMS', value_name: '3' },
      { id: 'BEDROOMS', value_name: '2' },
      { id: 'FULL_BATHROOMS', value_name: '1' },
      { id: 'PARKING_LOTS', value_name: '0' },
      { id: 'PROPERTY_AGE', value_name: '10 años' },
      { id: 'MAINTENANCE_FEE', value_name: '80000 ARS' },
      { id: 'FACING', value_id: '242327' },
      { id: 'FURNISHED', value_id: '242084', value_name: 'No' },
      { id: 'PROFESSIONAL_USE_ALLOWED', value_id: '242084', value_name: 'No' },
      { id: 'SUITABLE_FOR_MORTGAGE_LOAN', value_id: '242085', value_name: 'Sí' },
      { id: 'PROPERTY_CODE', value_name: 'DEP0001' },
    ]);
    expect(attributes.slice(13)).toEqual(featureAttributes('MLA401686', SALE.source));
  });

  it('sends the services, rooms and amenities of the category of the operation', () => {
    const source = listingSource({ featureKeys: ['service-gas-natural', 'service-cable'] });
    const sale = listingAttributes({ ...SALE, source });
    const rent = listingAttributes({ ...SALE, source, operation: 'rent' });
    expect(sale).toContainEqual({ id: 'HAS_NATURAL_GAS', value_id: '242085', value_name: 'Sí' });
    expect(sale.map((a) => a.id)).not.toContain('HAS_CABLE_TV');
    expect(rent).toContainEqual({ id: 'HAS_CABLE_TV', value_id: '242085', value_name: 'Sí' });
  });

  it('sends the expenses of a home as 0 when it has none, and leaves them out of a lot', () => {
    const home = listingSource({ expensesCents: undefined });
    expect(listingAttributes({ ...SALE, source: home })).toContainEqual({
      id: 'MAINTENANCE_FEE',
      value_name: '0 ARS',
    });
    const lot = listingSource({
      kind: 'land',
      expensesCents: undefined,
      characteristics: {
        ...listingSource().characteristics,
        surfaceTotalM2: undefined,
        surfaceLandM2: 300,
      },
    });
    expect(listingAttributes({ ...SALE, source: lot }).map((a) => a.id)).not.toContain(
      'MAINTENANCE_FEE',
    );
  });

  it('sends each attribute once', () => {
    const source = listingSource({
      characteristics: { ...listingSource().characteristics, toilets: 1 },
      featureKeys: ['room-toilette'],
    });
    const ids = listingAttributes({ ...SALE, source }).map((a) => a.id);
    expect(ids).toEqual([...new Set(ids)]);
  });

  it('sends "Otro" as the access of a lot', () => {
    const source = listingSource({
      kind: 'land',
      characteristics: {
        ...listingSource().characteristics,
        surfaceTotalM2: undefined,
        surfaceLandM2: 300,
      },
    });
    expect(listingAttributes({ ...SALE, source })).toContainEqual({
      id: 'LAND_ACCESS',
      value_id: '245047',
    });
  });

  it('leaves out diagonal orientations, which MercadoLibre does not have', () => {
    const source = listingSource({
      characteristics: { ...listingSource().characteristics, orientation: 'northeast' },
    });
    expect(listingAttributes({ ...SALE, source }).map((a) => a.id)).not.toContain('FACING');
  });
});

describe('listingPrice', () => {
  it('sends whole units of the currency of the operation', () => {
    expect(listingPrice(SALE)).toEqual({ price: 120_000, currency: 'USD' });
  });

  it('has no price for an operation without one', () => {
    expect(listingPrice({ ...SALE, operation: 'rent' })).toBeUndefined();
  });
});

describe('seller contact', () => {
  it('splits Argentine numbers into mobile mark, area code and number', () => {
    expect(splitPhone('+5491166000000')).toEqual({
      mobile: true,
      areaCode: '11',
      number: '66000000',
    });
    expect(splitPhone('+541148000000')).toEqual({
      mobile: false,
      areaCode: '11',
      number: '48000000',
    });
    // Fuera del AMBA el área sale del plan de numeración (La Plata, Córdoba, Pilar).
    expect(splitPhone('+5492215550000')).toEqual({
      mobile: true,
      areaCode: '221',
      number: '5550000',
    });
    expect(splitPhone('+543515551234')).toEqual({
      mobile: false,
      areaCode: '351',
      number: '5551234',
    });
    expect(splitPhone('+5492320123456')).toEqual({
      mobile: true,
      areaCode: '2320',
      number: '123456',
    });
    expect(splitPhone('+54911660000')).toBeUndefined();
    expect(splitPhone('+14155550100')).toBeUndefined();
  });

  it('sends the whole object, with the WhatsApp as phone2, as MercadoLibre requires', () => {
    expect(sellerContact(listingSource())).toEqual({
      contact: 'Casa central',
      other_info: '',
      country_code: '+54',
      area_code: '11',
      phone: '48000000',
      country_code2: '54',
      phone2: '91166000000',
      email: 'ventas@norde.test',
      webpage: '',
    });
  });

  it('sends the WhatsApp as the guide asks: only the country code in country_code2', () => {
    expect(whatsappContact('+5491166000000')).toEqual({
      country_code2: '54',
      phone2: '91166000000',
    });
    expect(whatsappContact('+5492215550000')).toEqual({
      country_code2: '54',
      phone2: '92215550000',
    });
    expect(whatsappContact('+541148000000')).toEqual({ country_code2: '54', phone2: '1148000000' });
    expect(whatsappContact('+14155550100')).toBeUndefined();
    expect(whatsappContact(undefined)).toBeUndefined();
  });

  it('sends the contact schedule of the branch, and nothing when it has none', () => {
    const source = listingSource();
    const ids = (s: typeof source) => listingAttributes({ ...SALE, source: s }).map((a) => a.id);
    expect(ids(source)).not.toContain('CONTACT_SCHEDULE');

    const contact = { ...source.contact, schedule: 'Lun a Vie de 10 a 18 hs' };
    expect(listingAttributes({ ...SALE, source: { ...source, contact } })).toContainEqual({
      id: 'CONTACT_SCHEDULE',
      value_name: 'Lun a Vie de 10 a 18 hs',
    });
  });

  it('leaves empty what the branch does not have', () => {
    const source = listingSource();
    const contact = { ...source.contact, phone: undefined, email: undefined };
    expect(sellerContact({ contact })).toEqual({
      contact: 'Casa central',
      other_info: '',
      country_code: '',
      area_code: '',
      phone: '',
      country_code2: '54',
      phone2: '91166000000',
      email: '',
      webpage: '',
    });
  });
});

describe('REQUIRED', () => {
  // El panel marca "(obligatorio)" lo que exigen los portales (#268): tiene que coincidir.
  const PANEL_FIELD = {
    surfaceTotal: 'surfaceTotalM2',
    surfaceCovered: 'surfaceCoveredM2',
    rooms: 'rooms',
    bedrooms: 'bedrooms',
    bathrooms: 'bathrooms',
  } as const;

  it('is what the panel marks as required for each type (parking spaces go as 0)', () => {
    for (const kind of PROPERTY_KINDS) {
      const panel = portalRequiredFields(kind);
      const expected = REQUIRED[kind].flatMap((field) =>
        field === 'parkingSpaces' ? [] : [PANEL_FIELD[field]],
      );
      expect(
        panel.filter((field) => field.startsWith('surface') || field.endsWith('rooms')),
      ).toEqual(expected);
    }
  });
});
