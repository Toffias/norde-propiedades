import { describe, expect, it } from 'vitest';

import { Actor } from '../../../shared';
import { publicImageVersion } from '../../contracts';
import { aPropertyMediaRecord, aPropertyRecord, InMemoryPropertySearchQuery } from '../../testing';

import { GetOfferAvailability } from './get-offer-availability';
import { GetPropertyDetail } from './get-property-detail';
import { SearchProperties } from './search-properties';

const reader = Actor.system('web', ['properties:read']);
const nobody = Actor.system('web', []);

const sale = {
  operation: 'sale',
  priceCents: 15_000_000n,
  currency: 'USD',
  priceOnRequest: false,
} as const;
const rent = {
  operation: 'rent',
  priceCents: 60_000_000n,
  currency: 'ARS',
  priceOnRequest: false,
} as const;

describe('SearchProperties', () => {
  it('caps rent plus expenses when the budget in pesos includes them', async () => {
    const properties = new InMemoryPropertySearchQuery([
      aPropertyRecord({ title: 'Entra', expensesCents: 5_000_000n, operations: [rent] }),
      aPropertyRecord({
        title: 'Se pasa',
        expensesCents: 19_000_000n,
        operations: [{ ...rent, priceCents: 65_000_000n }],
      }),
    ]);
    const search = new SearchProperties({ properties });

    const withExpenses = await search.execute(
      {
        operation: 'rent',
        currency: 'ARS',
        maxPriceCents: 70_000_000n,
        maxPriceIncludesExpenses: true,
      },
      reader,
    );
    const rentOnly = await search.execute(
      { operation: 'rent', currency: 'ARS', maxPriceCents: 70_000_000n },
      reader,
    );

    expect(withExpenses.isOk() && withExpenses.value.items.map((p) => p.title)).toEqual(['Entra']);
    expect(properties.criteria[0]).toMatchObject({ maxArsPriceWithExpensesCents: 70_000_000n });
    expect(rentOnly.isOk() && rentOnly.value.total).toBe(2);
    expect(properties.criteria[1]?.maxArsPriceWithExpensesCents).toBeUndefined();
  });

  it('matches parking and professional use amenities also by their Características fields', async () => {
    const properties = new InMemoryPropertySearchQuery();
    const search = new SearchProperties({ properties });

    await search.execute(
      {
        amenities: ['cochera', 'Apto Profesional', 'pileta'],
        maxExpensesCents: 10_000_000n,
      },
      reader,
    );

    expect(properties.criteria[0]).toMatchObject({
      amenities: [
        { term: 'cochera', orField: 'parkingSpaces' },
        { term: 'Apto Profesional', orField: 'professionalUse' },
        { term: 'pileta' },
      ],
      maxExpensesCents: 10_000_000n,
    });
  });

  it('returns a page of publicly listed properties', async () => {
    const properties = new InMemoryPropertySearchQuery([
      aPropertyRecord({ title: 'Disponible' }),
      aPropertyRecord({ title: 'Reservada', status: 'reserved' }),
      aPropertyRecord({ title: 'Oculta', publishedOnWeb: false }),
    ]);

    const result = await new SearchProperties({ properties }).execute({}, reader);

    expect(result.isOk() && result.value).toMatchObject({ total: 1, page: 1, pageSize: 3 });
    expect(result.isOk() && result.value.items.map((p) => p.title)).toEqual(['Disponible']);
    expect(properties.criteria[0]).toMatchObject({
      statuses: ['available'],
      publishedOnWebOnly: true,
      sort: 'featured',
    });
  });

  it('keeps reserved properties on the web, with the "Reservado" cover, but not for the AI agent', async () => {
    const photo = aPropertyMediaRecord({
      isCover: true,
      updatedAt: new Date('2026-10-01T12:00:00Z'),
    });
    const cover = { ...photo, variants: { ...photo.variants, reserved: 'media/reserved' } };
    const properties = new InMemoryPropertySearchQuery([
      aPropertyRecord({ title: 'Disponible' }),
      aPropertyRecord({ title: 'Reservada', status: 'reserved', media: [cover] }),
    ]);

    const web = await new SearchProperties({ properties, audience: 'web' }).execute({}, reader);
    const items = web.isOk() ? web.value.items : [];
    expect(items.map((p) => [p.title, p.isReserved])).toEqual([
      ['Disponible', false],
      ['Reservada', true],
    ]);
    expect(items[1]?.cover?.src).toBe(
      `/fotos/${cover.id}/${publicImageVersion(photo.updatedAt, true)}`,
    );
    expect(properties.criteria[0]).toMatchObject({ statuses: ['available', 'reserved'] });

    const agent = await new SearchProperties({ properties }).execute({}, reader);
    expect(agent.isOk() && agent.value.items.map((p) => p.title)).toEqual(['Disponible']);
  });

  it('translates pages into offset and limit and passes the filters and sort', async () => {
    const properties = new InMemoryPropertySearchQuery();
    const locationId = '00000000-0000-7000-8000-0000000000d1';

    await new SearchProperties({ properties }).execute(
      { page: 3, pageSize: 5, locationIds: [locationId], sort: 'price_asc', creditEligible: true },
      reader,
    );

    expect(properties.criteria[0]).toMatchObject({
      offset: 10,
      limit: 5,
      locationIds: [locationId],
      sort: 'price_asc',
      creditEligible: true,
    });
  });

  it('shows the searched operation first, with every operation and its public price', async () => {
    const properties = new InMemoryPropertySearchQuery([
      aPropertyRecord({ operations: [sale, rent], expensesCents: 9_500_000n }),
    ]);

    const result = await new SearchProperties({ properties }).execute(
      { operation: 'rent' },
      reader,
    );
    const [item] = result.isOk() ? result.value.items : [];

    expect(item).toMatchObject({
      operation: 'rent',
      price: { amountCents: 60_000_000n, currency: 'ARS' },
      operations: [
        { operation: 'sale', price: { amountCents: 15_000_000n, currency: 'USD' } },
        { operation: 'rent', price: { amountCents: 60_000_000n, currency: 'ARS' } },
      ],
      expenses: { amountCents: 9_500_000n, currency: 'ARS' },
    });
  });

  it('hides prices when the property does not show them on the web', async () => {
    const properties = new InMemoryPropertySearchQuery([
      aPropertyRecord({ operations: [sale], showPriceOnWeb: false }),
    ]);

    const result = await new SearchProperties({ properties }).execute({}, reader);
    const [item] = result.isOk() ? result.value.items : [];

    expect(item).toMatchObject({ operation: 'sale', price: null });
  });

  it('publishes only the public photos, with a versioned path', async () => {
    const updatedAt = new Date('2026-10-02T00:00:00Z');
    const cover = aPropertyMediaRecord({ updatedAt });
    const properties = new InMemoryPropertySearchQuery([
      aPropertyRecord({
        media: [
          cover,
          aPropertyMediaRecord({ showOnWeb: false }),
          aPropertyMediaRecord({ processing: 'pending' }),
          aPropertyMediaRecord({ kind: 'floor_plan' }),
        ],
      }),
    ]);

    const result = await new SearchProperties({ properties }).execute({}, reader);
    const [item] = result.isOk() ? result.value.items : [];

    expect(item?.photoCount).toBe(1);
    expect(item?.cover).toEqual({
      id: cover.id,
      src: `/fotos/${cover.id}/${updatedAt.getTime().toString(36)}`,
      width: 1600,
      height: 1200,
      description: null,
    });
  });

  it('lists only the amenities among the features', async () => {
    const properties = new InMemoryPropertySearchQuery([
      aPropertyRecord({
        features: [
          { kind: 'service', name: 'Gas natural' },
          { kind: 'amenity', name: 'Pileta' },
        ],
      }),
    ]);

    const result = await new SearchProperties({ properties }).execute({}, reader);

    expect(result.isOk() && result.value.items[0]?.amenities).toEqual(['Pileta']);
  });

  it('rejects invalid searches', async () => {
    const result = await new SearchProperties({
      properties: new InMemoryPropertySearchQuery(),
    }).execute({ pageSize: 50 }, reader);

    expect(result.isErr() && result.error.type).toBe('InvalidSearch');
  });

  it('requires properties:read', async () => {
    const result = await new SearchProperties({
      properties: new InMemoryPropertySearchQuery(),
    }).execute({}, nobody);

    expect(result.isErr() && result.error).toEqual({ type: 'Forbidden' });
  });
});

describe('GetPropertyDetail', () => {
  it('finds the public detail by id or by slug', async () => {
    const property = aPropertyRecord({ description: 'Luminoso' });
    const useCase = new GetPropertyDetail({
      properties: new InMemoryPropertySearchQuery([property]),
    });

    const byId = await useCase.execute({ propertyId: property.id }, reader);
    const bySlug = await useCase.execute({ slug: property.slug }, reader);

    expect(byId.isOk() && byId.value).toMatchObject({ id: property.id, description: 'Luminoso' });
    expect(bySlug.isOk() && bySlug.value.id).toBe(property.id);
  });

  it('shows a reserved property on the web and hides it from the AI agent', async () => {
    const reserved = aPropertyRecord({ status: 'reserved' });
    const properties = new InMemoryPropertySearchQuery([reserved]);

    const web = await new GetPropertyDetail({ properties, audience: 'web' }).execute(
      { slug: reserved.slug },
      reader,
    );
    const agent = await new GetPropertyDetail({ properties }).execute(
      { propertyId: reserved.id },
      reader,
    );

    expect(web.isOk() && web.value).toMatchObject({ id: reserved.id, isReserved: true });
    expect(agent.isErr() && agent.error).toMatchObject({
      type: 'PropertyNotListed',
      reserved: { id: reserved.id, isReserved: true },
    });
  });

  it('tells the AI agent a sold property is gone, without its detail', async () => {
    const sold = aPropertyRecord({ status: 'sold' });
    const hidden = aPropertyRecord({ status: 'reserved', publishedOnWeb: false });
    const useCase = new GetPropertyDetail({
      properties: new InMemoryPropertySearchQuery([sold, hidden]),
    });

    const soldResult = await useCase.execute({ propertyId: sold.id }, reader);
    const hiddenResult = await useCase.execute({ propertyId: hidden.id }, reader);

    expect(soldResult.isErr() && soldResult.error).toEqual({ type: 'PropertyNotListed' });
    expect(hiddenResult.isErr() && hiddenResult.error).toEqual({ type: 'PropertyNotListed' });
  });

  it('publishes the approximate address and coordinates unless the exact ones are allowed', async () => {
    const coordinates = { latitude: -34.588123, longitude: -58.430987 };
    const hidden = aPropertyRecord({ ...coordinates, showExactAddress: false });
    const exact = aPropertyRecord({ ...coordinates, showExactAddress: true });
    const useCase = new GetPropertyDetail({
      properties: new InMemoryPropertySearchQuery([hidden, exact]),
    });

    const approximate = await useCase.execute({ propertyId: hidden.id }, reader);
    const precise = await useCase.execute({ propertyId: exact.id }, reader);

    expect(approximate.isOk() && approximate.value).toMatchObject({
      address: 'Gurruchaga al 1800',
      coordinates: { latitude: -34.588, longitude: -58.431, exact: false },
    });
    expect(precise.isOk() && precise.value).toMatchObject({
      address: 'Gurruchaga 1834',
      coordinates: { ...coordinates, exact: true },
    });
  });

  it('splits photos, floor plans, videos and tours', async () => {
    const plan = aPropertyMediaRecord({ kind: 'floor_plan' });
    const video = aPropertyMediaRecord({
      kind: 'video',
      storageKey: null,
      externalUrl: 'https://youtu.be/abc',
      variants: {},
    });
    const tour = aPropertyMediaRecord({
      kind: 'tour_360',
      storageKey: null,
      externalUrl: 'https://my.matterport.com/show/?m=1',
      variants: {},
    });
    const property = aPropertyRecord({ media: [aPropertyMediaRecord(), plan, video, tour] });
    const useCase = new GetPropertyDetail({
      properties: new InMemoryPropertySearchQuery([property]),
    });

    const result = await useCase.execute({ propertyId: property.id }, reader);

    expect(result.isOk() && result.value.photos).toHaveLength(1);
    expect(result.isOk() && result.value.floorPlans.map((p) => p.id)).toEqual([plan.id]);
    expect(result.isOk() && result.value.videoUrls).toEqual(['https://youtu.be/abc']);
    expect(result.isOk() && result.value.tourUrls).toEqual(['https://my.matterport.com/show/?m=1']);
  });

  it('tells apart unknown properties from properties no longer listed', async () => {
    const sold = aPropertyRecord({ status: 'sold' });
    const unpublished = aPropertyRecord({ publishedOnWeb: false });
    const withoutOperations = aPropertyRecord({ operations: [] });
    const useCase = new GetPropertyDetail({
      properties: new InMemoryPropertySearchQuery([sold, unpublished, withoutOperations]),
    });

    for (const property of [sold, unpublished, withoutOperations]) {
      const result = await useCase.execute({ slug: property.slug }, reader);
      expect(result.isErr() && result.error).toEqual({ type: 'PropertyNotListed' });
    }
    for (const input of [
      { propertyId: '00000000-0000-7000-8000-999999999999' },
      { propertyId: 'P-001' },
      { slug: 'no-existe' },
      { slug: '' },
    ]) {
      const result = await useCase.execute(input, reader);
      expect(result.isErr() && result.error).toEqual({ type: 'PropertyNotFound' });
    }
  });

  it('finds a compound code written with a space instead of its hyphen', async () => {
    const compound = aPropertyRecord({ code: 'NBU66090-AP7398662' });
    const plain = aPropertyRecord({ code: 'DEP0001' });
    const useCase = new GetPropertyDetail({
      properties: new InMemoryPropertySearchQuery([compound, plain]),
    });

    const spaced = await useCase.execute({ code: 'nbu66090 AP7398662' }, reader);
    const hyphen = await useCase.execute({ code: 'NBU66090-AP7398662' }, reader);
    const extraSpace = await useCase.execute({ code: 'DEP 0001' }, reader);

    expect(spaced.isOk() && spaced.value.id).toBe(compound.id);
    expect(hyphen.isOk() && hyphen.value.id).toBe(compound.id);
    expect(extraSpace.isOk() && extraSpace.value.id).toBe(plain.id);
  });

  it('does not show a draft as "no longer available": it was never offered', async () => {
    const draft = aPropertyRecord({ status: 'draft' });
    const useCase = new GetPropertyDetail({ properties: new InMemoryPropertySearchQuery([draft]) });

    const result = await useCase.execute({ slug: draft.slug }, reader);

    expect(result.isErr() && result.error).toEqual({ type: 'PropertyNotFound' });
  });

  it('requires properties:read', async () => {
    const useCase = new GetPropertyDetail({ properties: new InMemoryPropertySearchQuery() });

    const result = await useCase.execute({ propertyId: 'x' }, nobody);

    expect(result.isErr() && result.error).toEqual({ type: 'Forbidden' });
  });
});

describe('GetOfferAvailability', () => {
  it('tells which properties can still be offered, keeping the requested order', async () => {
    const available = aPropertyRecord();
    const reserved = aPropertyRecord({ status: 'reserved' });
    const sold = aPropertyRecord({ status: 'sold' });
    const unpublished = aPropertyRecord({ publishedOnWeb: false });
    const missing = '01920000-0000-7000-8000-00000000dead';
    const useCase = new GetOfferAvailability({
      properties: new InMemoryPropertySearchQuery([available, reserved, sold, unpublished]),
    });

    const result = await useCase.execute(
      { propertyIds: [reserved.id, available.id, sold.id, unpublished.id, missing] },
      reader,
    );

    expect(result.isOk() && result.value).toEqual([
      { propertyId: reserved.id, availability: 'reserved' },
      { propertyId: available.id, availability: 'available' },
      { propertyId: sold.id, availability: 'unavailable' },
      { propertyId: unpublished.id, availability: 'unavailable' },
      { propertyId: missing, availability: 'unavailable' },
    ]);
  });

  it('answers nothing for no ids and rejects invalid ones', async () => {
    const useCase = new GetOfferAvailability({ properties: new InMemoryPropertySearchQuery() });

    const empty = await useCase.execute({ propertyIds: [] }, reader);
    const invalid = await useCase.execute({ propertyIds: ['not-an-id'] }, reader);

    expect(empty.isOk() && empty.value).toEqual([]);
    expect(invalid.isErr() && invalid.error.type).toBe('InvalidInput');
  });

  it('requires reading properties', async () => {
    const useCase = new GetOfferAvailability({ properties: new InMemoryPropertySearchQuery() });

    const result = await useCase.execute({ propertyIds: [] }, nobody);

    expect(result.isErr() && result.error).toEqual({ type: 'Forbidden' });
  });
});
