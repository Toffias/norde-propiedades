import { GetPropertyDetail, SearchProperties, type PropertySummary } from '@norde/core/properties';
import { aPropertyRecord, InMemoryPropertySearchQuery } from '@norde/core/properties/testing';
import { Actor } from '@norde/core/shared';
import { describe, expect, it } from 'vitest';

import { presentDetail, presentSummary, propertyReference } from './property-presenter';

const actor = Actor.system('agent-ia', ['properties:read']);

async function summaryOf(record: ReturnType<typeof aPropertyRecord>): Promise<PropertySummary> {
  const search = new SearchProperties({ properties: new InMemoryPropertySearchQuery([record]) });
  const result = await search.execute({ page: 1, pageSize: 3 }, actor);
  const summary = result.isOk() ? result.value.items[0] : undefined;
  if (!summary) throw new Error('The property was not found');
  return summary;
}

describe('presentSummary', () => {
  it('does not repeat the price nor an equal covered surface', async () => {
    const summary = await summaryOf(
      aPropertyRecord({
        operations: [
          { operation: 'rent', priceCents: 78_000_000n, currency: 'ARS', priceOnRequest: false },
        ],
        surfaceTotalM2: 48,
        surfaceCoveredM2: 48,
      }),
    );

    const presented = presentSummary(summary, 'https://norde.com.ar');

    expect(presented).toMatchObject({ operation: 'Alquiler', price: '$ 780.000' });
    expect(presented).not.toHaveProperty('operations');
    expect(presented).not.toHaveProperty('surfaceCoveredM2');
  });

  it('lists every operation and a different covered surface', async () => {
    const summary = await summaryOf(
      aPropertyRecord({
        operations: [
          { operation: 'sale', priceCents: 12_000_000n, currency: 'USD', priceOnRequest: false },
          { operation: 'rent', priceCents: 78_000_000n, currency: 'ARS', priceOnRequest: false },
        ],
        surfaceTotalM2: 120,
        surfaceCoveredM2: 90,
      }),
    );

    expect(presentSummary(summary, 'https://norde.com.ar')).toMatchObject({
      operations: ['Venta: USD 120.000', 'Alquiler: $ 780.000'],
      surfaceTotalM2: 120,
      surfaceCoveredM2: 90,
    });
  });

  it('adds up rent and expenses in pesos, so the model never does the sum', async () => {
    const rent = await summaryOf(
      aPropertyRecord({
        operations: [
          { operation: 'rent', priceCents: 65_000_000n, currency: 'ARS', priceOnRequest: false },
        ],
        expensesCents: 19_000_000n,
      }),
    );
    const sale = await summaryOf(
      aPropertyRecord({
        operations: [
          { operation: 'sale', priceCents: 9_000_000n, currency: 'USD', priceOnRequest: false },
        ],
        expensesCents: 5_000_000n,
      }),
    );

    expect(presentSummary(rent, 'https://norde.com.ar')).toMatchObject({
      price: '$ 650.000',
      expenses: '$ 190.000',
      monthlyTotalWithExpenses: '$ 840.000',
    });
    expect(presentSummary(sale, 'https://norde.com.ar')).not.toHaveProperty(
      'monthlyTotalWithExpenses',
    );
  });
});

describe('propertyReference', () => {
  it('reads the slug of a ficha link, with or without domain', () => {
    expect(propertyReference('https://norde.com.ar/propiedades/2-amb-palermo?utm=wa')).toEqual({
      slug: '2-amb-palermo',
    });
    expect(propertyReference(' norde.com.ar/propiedades/casa-%C3%B1u%C3%B1oa ')).toEqual({
      slug: 'casa-ñuñoa',
    });
  });

  it('takes anything else as an id', () => {
    expect(propertyReference(' 0198a1b2-0000-7000-8000-000000000001 ')).toEqual({
      propertyId: '0198a1b2-0000-7000-8000-000000000001',
    });
  });
});

describe('presentDetail', () => {
  it('gives the model the description as plain text, without its HTML', async () => {
    const record = aPropertyRecord({
      description: '<p><strong>Luminoso</strong>&nbsp;al frente.</p><ul><li>Balcón</li></ul>',
    });
    const query = new GetPropertyDetail({ properties: new InMemoryPropertySearchQuery([record]) });
    const result = await query.execute({ propertyId: record.id }, actor);
    if (result.isErr()) throw new Error('The property was not found');

    expect(presentDetail(result.value, 'https://norde.com.ar').description).toBe(
      'Luminoso al frente.\n\n• Balcón',
    );
  });
});

describe('presentDetail Características', () => {
  it('gives the parking spaces and professional use from Características', async () => {
    const record = aPropertyRecord({
      parkingSpaces: 4,
      professionalUse: true,
      description: '<p>Cochera para tres autos.</p>',
    });
    const query = new GetPropertyDetail({ properties: new InMemoryPropertySearchQuery([record]) });
    const result = await query.execute({ propertyId: record.id }, actor);
    if (result.isErr()) throw new Error('The property was not found');

    const detail = presentDetail(result.value, 'https://norde.com.ar');

    expect(detail.parkingSpaces).toBe(4);
    expect(detail.professionalUse).toMatch(/^Sí/);
    expect(detail.description).toBe('Cochera para tres autos.');
  });
});
