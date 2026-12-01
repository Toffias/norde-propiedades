import { FindPropertyByPortalAd } from '@norde/core/portals';
import { InMemoryPortalAdLookup } from '@norde/core/portals/testing';
import { GetPropertyDetail, SearchProperties } from '@norde/core/properties';
import { aPropertyRecord, InMemoryPropertySearchQuery } from '@norde/core/properties/testing';
import { Actor } from '@norde/core/shared';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { createTurnContext } from '../turn-context';

import { catalogOmits, searchPropertiesTool } from './search-properties.tool';
import type { AssistantToolDeps } from './tool-deps';

const sale = (usd: number) =>
  ({
    operation: 'sale',
    priceCents: BigInt(usd) * 100n,
    currency: 'USD',
    priceOnRequest: false,
  }) as const;

type SearchArgs = Parameters<ReturnType<typeof searchPropertiesTool>['execute']>[0];

const SearchOutput = z.looseObject({
  total: z.number(),
  items: z.array(z.record(z.string(), z.unknown())),
});

const NO_FILTERS: SearchArgs = {
  operation: null,
  propertyType: null,
  location: null,
  minPrice: null,
  maxPrice: null,
  currency: null,
  maxPriceIncludesExpenses: null,
  maxExpenses: null,
  minRooms: null,
  maxRooms: null,
  minBedrooms: null,
  minSurface: null,
  creditEligible: null,
  amenities: null,
  includeReserved: null,
  page: null,
};

function setup(records: Parameters<typeof aPropertyRecord>[0][]) {
  const properties = new InMemoryPropertySearchQuery(records.map((r) => aPropertyRecord(r)));
  const deps = {
    actor: Actor.system('agent-ia', ['properties:read']),
    siteUrl: 'https://norde.com.ar',
    searchProperties: new SearchProperties({ properties }),
    searchListedProperties: new SearchProperties({ properties, audience: 'web' }),
    getPropertyDetail: new GetPropertyDetail({ properties }),
    findPropertyByPortalAd: new FindPropertyByPortalAd({ ads: new InMemoryPortalAdLookup() }),
  } as unknown as AssistantToolDeps; // `registerContact` no se usa en esta tool.
  const context = createTurnContext({
    channel: 'web_chat',
    channelExternalId: 'session',
    now: new Date(),
  });
  const tool = searchPropertiesTool(deps);
  return {
    context,
    search: async (args: Partial<SearchArgs>) => {
      const output: unknown = await tool.execute({ ...NO_FILTERS, ...args }, context);
      return SearchOutput.parse(output);
    },
  };
}

describe('search_properties', () => {
  it('finds a reserved property named by its street only when asked to identify it', async () => {
    const { search, context } = setup([
      {
        title: 'Larrazábal 2 amb',
        neighborhood: 'Mataderos',
        status: 'reserved',
        operations: [sale(70_000)],
      },
    ]);

    const options = await search({ operation: 'sale', location: 'Mataderos' });
    const named = await search({ operation: 'sale', location: 'Mataderos', includeReserved: true });

    expect(options.total).toBe(0);
    expect(named.total).toBe(1);
    expect(named.items[0]).toMatchObject({ title: 'Larrazábal 2 amb', status: 'Reservada' });
    expect(named.note).toContain('Reservada');
    // No se ofrece: sin tarjeta en el chat del sitio.
    expect(context.shownProperties.size).toBe(0);
  });

  it('matches a parking or professional use requirement by the Características fields', async () => {
    const { search } = setup([
      { title: 'PH con cochera', parkingSpaces: 1, operations: [sale(90_000)] },
      { title: 'PH sin cochera', parkingSpaces: 0, operations: [sale(85_000)] },
      { title: 'Mono apto profesional', professionalUse: true, operations: [sale(106_000)] },
    ]);

    const parking = await search({ amenities: ['cochera'] });
    const professional = await search({ amenities: ['apto profesional'] });

    expect(parking.items.map((p) => p.title)).toEqual(['PH con cochera']);
    expect(parking.items[0]).toMatchObject({ parkingSpaces: 1 });
    expect(professional.items.map((p) => p.title)).toEqual(['Mono apto profesional']);
  });

  it('offers, to confirm, those with no bedrooms loaded whose description may say otherwise', async () => {
    const { search } = setup([
      {
        title: 'PH Naón 3 amb',
        rooms: 3,
        bedrooms: 0,
        description: '<p>PH de tres ambientes con dos dormitorios, terraza y quincho.</p>',
        operations: [sale(170_000)],
      },
      { title: 'PH 3 amb con 1 dormitorio', rooms: 3, bedrooms: 1, operations: [sale(160_000)] },
    ]);

    const result = await search({ minRooms: 3, maxRooms: 3, minBedrooms: 2 });

    expect(result.total).toBe(0);
    const toConfirm = z
      .array(z.object({ title: z.string(), bedrooms: z.number(), description: z.string() }))
      .parse(result.toConfirm);
    expect(toConfirm.map((p) => [p.title, p.bedrooms])).toEqual([['PH Naón 3 amb', 0]]);
    expect(toConfirm[0]?.description).toContain('dos dormitorios');
    expect(result.toConfirmNote).toEqual(expect.any(String));
  });

  it('caps the expenses and tells the site listing which filters it cannot apply', async () => {
    const rent = (pesos: number) =>
      ({
        operation: 'rent',
        priceCents: BigInt(pesos) * 100n,
        currency: 'ARS',
        priceOnRequest: false,
      }) as const;
    const { search, context } = setup([
      { title: 'Expensas 80', expensesCents: 8_000_000n, operations: [rent(750_000)] },
      { title: 'Expensas 190', expensesCents: 19_000_000n, operations: [rent(600_000)] },
    ]);

    const result = await search({
      operation: 'rent',
      currency: 'ARS',
      maxPrice: 850_000,
      maxPriceIncludesExpenses: true,
      maxExpenses: 100_000,
    });

    expect(result.items.map((p) => p.title)).toEqual(['Expensas 80']);
    expect([...context.shownProperties.values()][0]).toMatchObject({
      price: '$ 750.000',
      expenses: '$ 80.000',
      monthlyTotal: '$ 830.000',
    });
    expect(context.searchResult?.catalogOmits).toEqual([
      'expensas incluidas en el precio máximo',
      'tope de expensas',
    ]);
  });
});

describe('catalogOmits', () => {
  it('leaves out parking, which the site listing can filter', () => {
    expect(
      catalogOmits({
        maxPriceIncludesExpenses: null,
        maxExpenses: null,
        creditEligible: true,
        minSurface: null,
        amenities: ['Cochera', 'Balcón'],
      }),
    ).toEqual(['apto crédito', 'balcón']);
  });
});
