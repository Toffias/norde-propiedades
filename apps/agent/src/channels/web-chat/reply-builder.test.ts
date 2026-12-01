import { describe, expect, it } from 'vitest';

import type { ShownProperty } from '../../assistant/turn-context';

import { buildWebChatReply, mentionedProperties } from './reply-builder';

const SITE = 'https://norde.com.ar';

function shown(slug: string): ShownProperty {
  return {
    id: `id-${slug}`,
    title: slug,
    url: `${SITE}/propiedades/${slug}`,
    photoUrl: null,
    operation: 'Venta',
    price: 'USD 100.000',
    expenses: null,
    monthlyTotal: null,
    location: 'Palermo, CABA',
    rooms: 2,
    bedrooms: 1,
    surfaceM2: 50,
  };
}

describe('mentionedProperties', () => {
  const a = shown('casa-p-01');
  const b = shown('casa-p-010');
  const c = shown('ph-p-02');

  it('keeps only the properties linked in the text, in the order of the text', () => {
    const text = `1. [PH](${SITE}/propiedades/ph-p-02)\n2. [Casa](${SITE}/propiedades/casa-p-010)`;

    expect(mentionedProperties(text, [a, b, c]).map((p) => p.id)).toEqual([c.id, b.id]);
  });

  it('accepts links without the domain', () => {
    expect(mentionedProperties('Mirá [esta](/propiedades/casa-p-01).', [a, b])).toEqual([a]);
  });

  it('returns no cards when the text links no property', () => {
    expect(mentionedProperties('Hay 3 opciones, ¿te las muestro?', [a, b, c])).toEqual([]);
  });
});

describe('buildWebChatReply', () => {
  it('adds the cards to the view but stores only the text', () => {
    const property = shown('ph-p-02');
    const text = `Te muestro [este PH](${property.url}).`;

    const reply = buildWebChatReply(text, {
      photo: undefined,
      language: 'es',
      buttons: undefined,
      shownProperties: new Map([[property.id, property]]),
      searchResult: undefined,
    });

    expect(reply.view.cards).toEqual([property]);
    expect(reply.view.listing).toBeNull();
    expect(reply.stored).toEqual({ type: 'text', text });
  });

  it('carries the search of the turn, in units, for the link to the site listing', () => {
    const reply = buildWebChatReply('Encontré 14 opciones.', {
      photo: undefined,
      language: 'es',
      buttons: undefined,
      shownProperties: new Map(),
      searchResult: {
        search: {
          operation: 'sale',
          propertyType: 'apartment',
          location: 'Palermo',
          currency: 'USD',
          maxPriceCents: 20_000_000n,
          minRooms: 2,
          amenities: ['balcón', 'cochera'],
        },
        total: 14,
        catalogOmits: ['balcón'],
      },
    });

    expect(reply.view.listing).toEqual({
      operation: 'sale',
      propertyType: 'apartment',
      location: 'Palermo',
      currency: 'USD',
      minPrice: null,
      maxPrice: 200_000,
      minRooms: 2,
      maxRooms: null,
      minBedrooms: null,
      withParking: true,
      catalogOmits: ['balcón'],
      total: 14,
    });
  });

  it('does not link the listing when the search found nothing', () => {
    const reply = buildWebChatReply('No encontré nada.', {
      photo: undefined,
      language: 'es',
      buttons: undefined,
      shownProperties: new Map(),
      searchResult: { search: { operation: 'sale' }, total: 0, catalogOmits: [] },
    });

    expect(reply.view.listing).toBeNull();
  });

  it('skips the listing when the cards already show everything it found', () => {
    const property = shown('depto-en-mataderos-p-01');
    const reply = buildWebChatReply(`Es [este depto](${property.url}).`, {
      photo: undefined,
      language: 'es',
      buttons: undefined,
      shownProperties: new Map([[property.id, property]]),
      searchResult: {
        search: { operation: 'rent', location: 'Cosquín' },
        total: 1,
        catalogOmits: [],
      },
    });

    expect(reply.view.cards).toHaveLength(1);
    expect(reply.view.listing).toBeNull();
  });

  it('translates the fixed card labels when the reply is in English', () => {
    const property = { ...shown('depto-p-03'), operation: 'Alquiler', price: 'Consultar precio' };
    const reply = buildWebChatReply(`Here it is: [flat](${property.url}).`, {
      photo: undefined,
      language: 'en',
      buttons: undefined,
      shownProperties: new Map([[property.id, property]]),
      searchResult: undefined,
    });

    expect(reply.view.language).toBe('en');
    expect(reply.view.cards[0]).toMatchObject({
      operation: 'Rent',
      price: 'Price on request',
      title: property.title,
    });
  });
});
