import { describe, expect, it } from 'vitest';

import { listingPublisher, publisherPhone } from './zonaprop-listing';

describe('publisherPhone', () => {
  it.each([
    ['a mobile in Buenos Aires', '+5491145678975', '011 4567-8975'],
    ['a landline in Buenos Aires', '+541145678975', '011 4567-8975'],
    ['a three-digit area', '+5493515551234', '0351 555-1234'],
    ['a four-digit area', '+5492320551234', '02320 55-1234'],
    ['a number from another country', '+59899123456', '+59899123456'],
  ])('writes %s the way Zonaprop documents it', (_, e164, expected) => {
    expect(publisherPhone(e164)).toBe(expected);
  });
});

describe('listingPublisher', () => {
  it('sends the branch contact with the national phone', () => {
    expect(
      listingPublisher(
        {
          fromBranch: true,
          name: 'Norde',
          email: 'ventas@norde.test',
          phone: '+5491145678975',
          whatsapp: undefined,
          schedule: undefined,
        },
        '17310373',
      ),
    ).toEqual({
      codigoInmobiliaria: '17310373',
      nombreDeContacto: 'Norde',
      emailDeContacto: 'ventas@norde.test',
      telefonoDeContacto: '011 4567-8975',
    });
  });
});
