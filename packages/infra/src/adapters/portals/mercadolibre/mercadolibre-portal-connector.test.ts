import { developmentListingSource, listingSource } from '@norde/core/portals/testing';
import { err, ok } from '@norde/core/shared';
import { unwrap, unwrapErr } from '@norde/core/shared/testing';
import { describe, expect, it } from 'vitest';

import type { InfraLogger } from '../../../shared/logger';

import type { MercadoLibreLocations } from './mercadolibre-locations';
import { MercadoLibrePortalConnector } from './mercadolibre-portal-connector';

// Respuestas grabadas de la API de items de MercadoLibre, recortadas.
const CREATED = {
  id: 'MLA3879350706',
  permalink: 'https://departamento.mercadolibre.com.ar/MLA-3879350706-departamento-en-venta',
  status: 'active',
  listing_type_id: 'silver',
};
const ME = { id: 534776711 };
/** `GET /users/{id}/brands`, recortada: la cuenta es una Tienda Oficial. */
const BRANDS = {
  status: 'LINKED',
  user_type: 'brand',
  brands: [{ site_id: 'MLA', official_store_id: 58922, status: 'active', name: 'Norde' }],
};
/**
 * `/users/me`, la búsqueda por `seller_custom_field` (el aviso todavía no se creó) y la Tienda
 * Oficial de la cuenta.
 */
const NOT_CREATED = [
  () => Response.json(ME),
  () => Response.json({ results: [], paging: { total: 0 } }),
  () => Response.json({ results: [], paging: { total: 0 } }),
  () => Response.json(BRANDS),
];
const ACTIVE_ITEM = { id: 'MLA3879350706', status: 'active', listing_type_id: 'silver' };
/** La revisión después del alta: ML guardó la descripción y las fotos. */
const STORED = [
  () => Response.json({ plain_text: 'Luminoso, al frente.' }),
  () => Response.json({ ...ACTIVE_ITEM, pictures: [{ id: '123-MLA4267074504_122025' }] }),
];
const CHECKED = ['GET /items/MLA3879350706/description', 'GET /items/MLA3879350706'];
const CLOSED_ITEM = { ...ACTIVE_ITEM, status: 'closed' };
const PICTURE_REQUIRED = {
  message: 'Validation error',
  error: 'validation_error',
  status: 400,
  cause: [
    { code: 'item.pictures.required', message: 'Pictures are required for this listing type.' },
  ],
};

const TOKEN = 'APP_USR-test-access-token'; // gitleaks:allow
const CONTENT = {
  kind: 'property',
  listingId: '01920000-0000-7000-8000-00000000a001',
  source: listingSource(),
  operation: 'sale',
  listingType: 'simple',
  plan: undefined,
} as const;

function setup(
  responses: (() => Response | Promise<Response>)[],
  options: {
    tokenMissing?: boolean;
    locationMissing?: boolean;
    titleLimits?: Readonly<Record<string, number>>;
  } = {},
) {
  const requests: {
    method: string;
    path: string;
    query: string;
    body: unknown;
    auth: string | undefined;
  }[] = [];
  const logs: string[] = [];
  const waits: number[] = [];
  const logger: InfraLogger = {
    info: (details) => logs.push(JSON.stringify(details)),
    warn: (details) => logs.push(JSON.stringify(details)),
    error: (details) => logs.push(JSON.stringify(details)),
  };
  const fakeFetch: typeof fetch = (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    const headers = (init?.headers ?? {}) as Record<string, string>; // RequestInit de prueba: siempre un objeto plano.
    requests.push({
      method: init?.method ?? 'GET',
      path: url.pathname,
      query: url.searchParams.toString(),
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
      auth: headers.Authorization,
    });
    const next = responses.shift();
    if (!next) throw new Error(`Unexpected request ${url.pathname}`);
    return Promise.resolve(next());
  };
  const locations = {
    resolve: () =>
      Promise.resolve(
        options.locationMissing
          ? err({ type: 'LocationNotFound' as const, reason: 'No encontramos "Palermo".' })
          : ok({ neighborhood: { id: 'TUxBQlBBTDI1MTVa' } }),
      ),
  } as unknown as MercadoLibreLocations; // Solo se usa `resolve`.
  const connector = new MercadoLibrePortalConnector({
    tokens: {
      accessToken: () =>
        Promise.resolve(
          options.tokenMissing ? err({ type: 'PortalCredentialsMissing' as const }) : ok(TOKEN),
        ),
    },
    locations,
    ...(options.titleLimits === undefined
      ? {}
      : {
          categories: {
            titleLimit: (categoryId: string) => Promise.resolve(options.titleLimits?.[categoryId]),
          },
        }),
    logger,
    fetch: fakeFetch,
    now: () => new Date('2026-12-11T02:51:07.517Z'),
    attemptId: () => 'attempt-1',
    sleep: (ms) => {
      waits.push(ms);
      return Promise.resolve();
    },
  });
  return { connector, requests, logs, waits };
}

describe('MercadoLibrePortalConnector.validatePropertyCreate', () => {
  it('sends the same payload as create to the validator and issues no listing writes', async () => {
    const creation = setup([
      ...NOT_CREATED,
      () => Response.json(CREATED, { status: 201 }),
      ...STORED,
    ]);
    const validation = setup([
      () => Response.json(ME),
      () => Response.json(BRANDS),
      () => new Response(null, { status: 204, headers: { 'x-request-id': 'test-validate-123' } }),
    ]);

    unwrap(await creation.connector.create('mercadolibre', CONTENT));
    const result = unwrap(
      await validation.connector.validatePropertyCreate(CONTENT, String(ME.id)),
    );

    expect(validation.requests.map((r) => `${r.method} ${r.path}`)).toEqual([
      'GET /users/me',
      'GET /users/534776711/brands',
      'POST /items/validate',
    ]);
    expect(validation.requests[2]?.body).toEqual(creation.requests[4]?.body);
    const payload = creation.requests[4]?.body as { attributes: { id: string }[] };
    expect(payload.attributes.map((attribute) => attribute.id)).toContain('IN_GATED_COMMUNITY');
    expect(payload.attributes.map((attribute) => attribute.id)).not.toContain(
      'WITH_GATED_COMMUNITY',
    );
    expect(validation.requests.map((r) => r.auth)).toEqual(Array(3).fill(`Bearer ${TOKEN}`));
    expect(result).toMatchObject({
      httpStatus: 204,
      requestId: 'test-validate-123',
      causes: [],
      warnings: [],
      payload: { categoryId: 'MLA401686', officialStoreId: 58922, listingTypeId: 'silver' },
    });
  });

  it('preserves rejection codes without returning free text that could echo the payload', async () => {
    const { connector } = setup([
      () => Response.json(ME),
      () => Response.json(BRANDS),
      () =>
        Response.json(
          {
            ...PICTURE_REQUIRED,
            message: 'private input details',
            cause: [
              { ...PICTURE_REQUIRED.cause[0], type: 'error', references: ['item.pictures[0]'] },
            ],
            warnings: [{ code: 'item.warning', message: 'another private detail' }],
          },
          { status: 400 },
        ),
    ]);

    const result = unwrap(await connector.validatePropertyCreate(CONTENT, String(ME.id)));

    expect(result).toMatchObject({
      httpStatus: 400,
      errorCode: 'validation_error',
      causes: [{ code: 'item.pictures.required', type: 'error', references: ['item.pictures[0]'] }],
      warnings: ['item.warning'],
    });
    expect(JSON.stringify(result)).not.toContain('private');
  });

  it('compares requests that differ only by the omitted attribute', async () => {
    const { connector, requests } = setup([
      () => Response.json(ME),
      () => Response.json(BRANDS),
      () =>
        Response.json(
          {
            error: 'validation_error',
            cause: [
              {
                code: 'item.attributes.invalid',
                type: 'warning',
                message: 'Invalid attribute [PROPERTY_CODE], other data DO_NOT_ECHO',
              },
            ],
          },
          { status: 400 },
        ),
      () => new Response(null, { status: 204 }),
    ]);

    const result = unwrap(
      await connector.validatePropertyCreate(CONTENT, String(ME.id), 'PROPERTY_CODE'),
    );

    expect(requests.slice(2).map((request) => request.path)).toEqual([
      '/items/validate',
      '/items/validate',
    ]);
    const original = requests[2]?.body as { attributes: { id: string }[] };
    const kept = original.attributes.filter((attribute) => attribute.id !== 'PROPERTY_CODE');
    expect(kept).toHaveLength(original.attributes.length - 1);
    expect(requests[3]?.body).toEqual({ ...original, attributes: kept });
    expect(result).toMatchObject({
      httpStatus: 400,
      causes: [
        {
          code: 'item.attributes.invalid',
          attributeIds: ['PROPERTY_CODE'],
        },
      ],
      comparison: { httpStatus: 204, omittedAttribute: 'PROPERTY_CODE' },
    });
    expect(JSON.stringify(result)).not.toContain('DO_NOT_ECHO');
  });

  it('rejects a comparison for an attribute that is absent from the payload', async () => {
    const { connector, requests } = setup([() => Response.json(ME), () => Response.json(BRANDS)]);

    expect(
      unwrapErr(await connector.validatePropertyCreate(CONTENT, String(ME.id), 'UNKNOWN')),
    ).toMatchObject({ type: 'PortalRejected' });
    expect(requests.map((request) => request.path)).toEqual([
      '/users/me',
      '/users/534776711/brands',
    ]);
  });

  it('stops when the authenticated seller differs from the intended seller', async () => {
    const { connector, requests } = setup([() => Response.json(ME)]);

    expect(unwrapErr(await connector.validatePropertyCreate(CONTENT, '123'))).toEqual({
      type: 'PortalAccountChanged',
    });
    expect(requests.map((r) => r.path)).toEqual(['/users/me']);
  });
});

describe('MercadoLibrePortalConnector.create', () => {
  it('posts a classified with category, price, pictures, location and contact', async () => {
    const { connector, requests, logs } = setup([
      ...NOT_CREATED,
      () => Response.json(CREATED, { status: 201 }),
      ...STORED,
    ]);

    const created = unwrap(await connector.create('mercadolibre', CONTENT));

    expect(created).toEqual({ externalId: CREATED.id, permalink: CREATED.permalink });
    expect(requests.map((r) => `${r.method} ${r.path}`)).toEqual([
      'GET /users/me',
      'GET /users/534776711/items/search',
      'GET /users/534776711/items/search',
      'GET /users/534776711/brands',
      'POST /items',
      ...CHECKED,
    ]);
    expect(requests[1]?.query).toBe(`sku=${CONTENT.listingId}`);
    expect(requests[2]?.query).toBe(`seller_sku=${CONTENT.listingId}`);
    expect(requests[4]).toMatchObject({ method: 'POST', path: '/items', auth: `Bearer ${TOKEN}` });
    expect(requests[4]?.body).toMatchObject({
      official_store_id: 58922,
      seller_custom_field: CONTENT.listingId,
      title: 'Departamento en venta en Palermo',
      category_id: 'MLA401686',
      price: 120_000,
      currency_id: 'USD',
      available_quantity: 1,
      buying_mode: 'classified',
      listing_type_id: 'silver',
      channels: ['marketplace'],
      pictures: [{ source: 'https://signed/1' }],
      description: { plain_text: 'Luminoso, al frente.' },
      location: {
        neighborhood: { id: 'TUxBQlBBTDI1MTVa' },
        address_line: 'Gurruchaga al 1800',
        latitude: -34.588,
        longitude: -58.43,
      },
      seller_contact: { country_code2: '54', phone2: '91166000000' },
    });
    // Toda escritura queda en la traza antes de mandarla y con su respuesta, con los campos que
    // llevó y sin su contenido.
    const writes = logs
      .map(
        (line) =>
          JSON.parse(line) as {
            trace?: string;
            method?: string;
            path?: string;
            phase?: string;
            attemptId?: string;
            fields?: string[];
          },
      )
      .filter((line) => line.trace === 'mercadolibre.write' && line.method === 'POST');
    expect(writes.map((w) => w.phase)).toEqual(['sending', 'answered']);
    expect(writes[1]).toMatchObject({ path: '/items', status: 201 });
    expect(writes[0]?.attemptId).toBe(writes[1]?.attemptId);
    expect(writes[0]?.fields).toContain('seller_contact');
    // Ni el token ni los datos de contacto en los logs.
    expect(logs.join()).not.toContain('APP_USR');
    expect(logs.join()).not.toContain('91166000000');
  });

  it('logs what MercadoLibre answers on creation: status, dates and warnings', async () => {
    const answered = {
      ...CREATED,
      status: 'active',
      sub_status: [],
      tags: ['test_item'],
      stop_time: '2027-09-06T04:00:00.000Z',
      warnings: [{ code: 'item.attributes.missing', message: 'Missing attributes' }],
    };
    const { connector, logs } = setup([
      ...NOT_CREATED,
      () => Response.json(answered, { status: 201 }),
      ...STORED,
    ]);

    unwrap(await connector.create('mercadolibre', CONTENT));

    expect(logs.map((l) => JSON.parse(l) as unknown)).toContainEqual({
      portal: 'mercadolibre',
      externalId: CREATED.id,
      officialStoreId: 58922,
      status: 'active',
      subStatus: [],
      tags: ['test_item'],
      stopTime: '2027-09-06T04:00:00.000Z',
      warnings: [{ code: 'item.attributes.missing', message: 'Missing attributes' }],
    });
  });

  it('publishes with the plan as its type when a publications package has quota of it', async () => {
    const [me, search, paused, brands] = NOT_CREATED;
    const { connector, requests } = setup([
      ...[me, search, paused].flatMap((r) => (r ? [r] : [])),
      // Un paquete mixto: trae cupo de Oro para el alta (ADR 0062).
      () =>
        Response.json([
          {
            package_type: 'rotary',
            listing_details: [
              { listing_type_id: 'silver', remaining_listings: 10 },
              { listing_type_id: 'gold', remaining_listings: 2 },
            ],
          },
        ]),
      ...(brands ? [brands] : []),
      () => Response.json({ ...CREATED, listing_type_id: 'gold' }, { status: 201 }),
      ...STORED,
    ]);
    unwrap(
      await connector.create('mercadolibre', { ...CONTENT, listingType: 'featured', plan: 'gold' }),
    );
    expect(requests[3]?.path).toBe('/users/534776711/classifieds_promotion_packs');
    expect(requests[3]?.query).toContain('package_content=publications');
    expect(requests[5]?.body).toMatchObject({ listing_type_id: 'gold' });
    expect(requests).toHaveLength(8);
  });

  it('publishes as silver and then features it when only an upgrades package has the plan', async () => {
    const [me, search, paused, brands] = NOT_CREATED;
    const { connector, requests } = setup([
      ...[me, search, paused].flatMap((r) => (r ? [r] : [])),
      () =>
        Response.json([
          {
            package_type: 'rotary',
            listing_details: [{ listing_type_id: 'silver', remaining_listings: 59 }],
          },
        ]),
      ...(brands ? [brands] : []),
      () => Response.json(CREATED, { status: 201 }),
      ...STORED,
      () => Response.json({ id: 'gold' }),
    ]);
    const created = unwrap(
      await connector.create('mercadolibre', { ...CONTENT, listingType: 'featured', plan: 'gold' }),
    );
    expect(requests[5]?.body).toMatchObject({ listing_type_id: 'silver' });
    expect(requests[8]).toMatchObject({
      method: 'POST',
      path: '/items/MLA3879350706/listing_type',
      body: { id: 'gold' },
    });
    expect(created.contentPending).toBeUndefined();
  });

  it('leaves the content pending when MercadoLibre does not feature the new listing', async () => {
    const [me, search, paused, brands] = NOT_CREATED;
    const { connector } = setup([
      ...[me, search, paused].flatMap((r) => (r ? [r] : [])),
      () => Response.json([]),
      ...(brands ? [brands] : []),
      () => Response.json(CREATED, { status: 201 }),
      ...STORED,
      () =>
        Response.json(
          {
            message: 'Is not possible to upgrade item',
            error: 'listing_type_id.invalid',
            status: 400,
            cause: [],
          },
          { status: 400 },
        ),
    ]);
    const created = unwrap(
      await connector.create('mercadolibre', { ...CONTENT, listingType: 'featured', plan: 'gold' }),
    );
    expect(created).toMatchObject({ externalId: 'MLA3879350706', contentPending: true });
  });

  it('cuts the title to the length of the category, and to 200 when ML does not say it', async () => {
    const title = 'Departamento de tres ambientes con balcón al frente y cochera en Palermo';
    const content = { ...CONTENT, source: listingSource({ title }) };
    const limited = setup(
      [...NOT_CREATED, () => Response.json(CREATED, { status: 201 }), ...STORED],
      {
        titleLimits: { MLA401686: 20 },
      },
    );
    unwrap(await limited.connector.create('mercadolibre', content));
    expect(limited.requests[4]?.body).toMatchObject({ title: title.slice(0, 20) });

    const unknown = setup(
      [...NOT_CREATED, () => Response.json(CREATED, { status: 201 }), ...STORED],
      {
        titleLimits: {},
      },
    );
    unwrap(await unknown.connector.create('mercadolibre', content));
    expect(unknown.requests[4]?.body).toMatchObject({ title });
  });

  it('sends a null official store when the account has none', async () => {
    const { connector, requests } = setup([
      () => Response.json(ME),
      () => Response.json({ results: [], paging: { total: 0 } }),
      () => Response.json({ results: [], paging: { total: 0 } }),
      () => Response.json({ message: 'not found', error: 'not_found' }, { status: 404 }),
      () => Response.json(CREATED, { status: 201 }),
      ...STORED,
    ]);
    unwrap(await connector.create('mercadolibre', CONTENT));
    expect(requests[4]?.body).toMatchObject({ official_store_id: null });
  });

  it('takes a store whatever its status is called, and warns when there is none to use', async () => {
    const search = () => Response.json({ results: [], paging: { total: 0 } });
    const upper = setup([
      () => Response.json(ME),
      search,
      search,
      () => Response.json({ brands: [{ official_store_id: 58922, status: 'ACTIVE' }] }),
      () => Response.json(CREATED, { status: 201 }),
      ...STORED,
    ]);
    unwrap(await upper.connector.create('mercadolibre', CONTENT));
    expect(upper.requests[4]?.body).toMatchObject({ official_store_id: 58922 });

    const none = setup([
      () => Response.json(ME),
      search,
      search,
      () => Response.json({ brands: [{ official_store_id: 58922, status: 'inactive' }] }),
      () => Response.json(CREATED, { status: 201 }),
      ...STORED,
    ]);
    unwrap(await none.connector.create('mercadolibre', CONTENT));
    expect(none.requests[4]?.body).toMatchObject({ official_store_id: null });
    expect(none.logs.some((line) => line.includes('"status":"inactive"'))).toBe(true);
  });

  it('uses the first active store of an account with several', async () => {
    const { connector, requests, logs } = setup([
      () => Response.json(ME),
      () => Response.json({ results: [], paging: { total: 0 } }),
      () => Response.json({ results: [], paging: { total: 0 } }),
      () =>
        Response.json({
          brands: [
            { official_store_id: 111, status: 'inactive' },
            { official_store_id: 222, status: 'active' },
            { official_store_id: 333, status: 'active' },
          ],
        }),
      () => Response.json(CREATED, { status: 201 }),
      ...STORED,
    ]);
    unwrap(await connector.create('mercadolibre', CONTENT));
    expect(requests[4]?.body).toMatchObject({ official_store_id: 222 });
    expect(logs.some((line) => line.includes('[222,333]'))).toBe(true);
  });

  it('prefers the store that declares real estate, then an active one (D-32)', async () => {
    const { connector, requests } = setup([
      () => Response.json(ME),
      () => Response.json({ results: [], paging: { total: 0 } }),
      () => Response.json({ results: [], paging: { total: 0 } }),
      () =>
        Response.json({
          brands: [
            { official_store_id: 222, status: 'active', categories_ids: ['MLA1051'] },
            { official_store_id: 333, status: 'offline', categories_ids: ['MLA1459'] },
            { official_store_id: 444, status: 'active', categories_ids: ['MLA1459'] },
          ],
        }),
      () => Response.json(CREATED, { status: 201 }),
      ...STORED,
    ]);
    unwrap(await connector.create('mercadolibre', CONTENT));
    expect(requests[4]?.body).toMatchObject({ official_store_id: 444 });
  });

  it('does not post when it cannot read the official store', async () => {
    const { connector, requests } = setup([
      () => Response.json(ME),
      () => Response.json({ results: [], paging: { total: 0 } }),
      () => Response.json({ results: [], paging: { total: 0 } }),
      () => Response.json({ message: 'boom' }, { status: 500 }),
    ]);
    expect(unwrapErr(await connector.create('mercadolibre', CONTENT))).toEqual({
      type: 'PortalUnavailable',
    });
    expect(requests.some((r) => r.method === 'POST')).toBe(false);
  });

  it('takes the item a previous attempt created instead of posting another', async () => {
    const { connector, requests } = setup([
      () => Response.json(ME),
      () => Response.json({ results: ['MLA3879350706'], paging: { total: 1 } }),
      () => Response.json({ results: ['MLA3879350706'], paging: { total: 1 } }),
      () =>
        Response.json([
          {
            id: 'MLA3879350706',
            status_code: 200,
            body: {
              id: 'MLA3879350706',
              status: 'active',
              seller_custom_field: CONTENT.listingId,
              permalink: CREATED.permalink,
            },
          },
        ]),
    ]);
    // Nadie revisó lo que guardó ese alta: el contenido queda pendiente de confirmar.
    expect(unwrap(await connector.create('mercadolibre', CONTENT))).toEqual({
      externalId: 'MLA3879350706',
      permalink: CREATED.permalink,
      contentPending: true,
    });
    expect(requests.map((r) => r.method)).toEqual(['GET', 'GET', 'GET', 'GET']);
    expect(requests[3]?.path).toBe('/items/bulk');
    expect(requests[3]?.query).toContain('ids=MLA3879350706');
    expect(new URLSearchParams(requests[3]?.query).has('attributes')).toBe(false);
  });

  it("relists the closed listing of the publication and sends it today's content (D-34)", async () => {
    const { connector, requests } = setup([
      () => Response.json(ME),
      () => Response.json({ results: ['MLA2354398509', 'MLA2354398500'], paging: { total: 2 } }),
      () => Response.json({ results: [], paging: { total: 0 } }),
      () =>
        Response.json(
          ['MLA2354398509', 'MLA2354398500'].map((id, i) => ({
            id,
            status_code: 200,
            body: {
              id,
              status: 'closed',
              seller_custom_field: CONTENT.listingId,
              last_updated: `2026-1${String(i)}-01T00:00:00.000Z`,
            },
          })),
        ),
      () => Response.json({ ...CREATED, id: 'MLA9990001' }, { status: 201 }),
      () => Response.json({ ...CREATED, id: 'MLA9990001' }),
      () => Response.json({ plain_text: 'Luminoso' }),
    ]);

    expect(unwrap(await connector.create('mercadolibre', CONTENT))).toEqual({
      externalId: 'MLA9990001',
      permalink: CREATED.permalink,
    });
    expect(requests.map((r) => `${r.method} ${r.path}`)).toEqual([
      'GET /users/me',
      'GET /users/534776711/items/search',
      'GET /users/534776711/items/search',
      'GET /items/bulk',
      'POST /items/MLA2354398500/relist',
      'PUT /items/MLA9990001',
      'PUT /items/MLA9990001/description',
    ]);
    expect(requests[4]?.body).toEqual({ price: 120000, quantity: 1, listing_type_id: 'silver' });
    expect(requests[5]?.body).toMatchObject({ title: CONTENT.source.title.trim() });
  });

  /** `/users/me` y la búsqueda que encuentra el aviso cerrado `MLA2354398500` de la publicación. */
  const CLOSED_FOUND = [
    () => Response.json(ME),
    () => Response.json({ results: ['MLA2354398500'], paging: { total: 1 } }),
    () => Response.json({ results: [], paging: { total: 0 } }),
    () =>
      Response.json([
        {
          id: 'MLA2354398500',
          status_code: 200,
          body: { id: 'MLA2354398500', status: 'closed', seller_custom_field: CONTENT.listingId },
        },
      ]),
    () => Response.json({ ...CREATED, id: 'MLA9990001' }, { status: 201 }),
  ];
  const REJECTED = () =>
    Response.json({ message: 'Validation error', error: 'validation_error' }, { status: 400 });

  it('keeps the relisted listing with its content pending when ML rejects the update (#305)', async () => {
    const { connector, requests } = setup([...CLOSED_FOUND, REJECTED]);

    expect(unwrap(await connector.create('mercadolibre', CONTENT))).toEqual({
      externalId: 'MLA9990001',
      permalink: CREATED.permalink,
      contentPending: true,
    });
    expect(requests.slice(4).map((r) => `${r.method} ${r.path}`)).toEqual([
      'POST /items/MLA2354398500/relist',
      'PUT /items/MLA9990001',
    ]);
  });

  it('keeps the relisted listing with its content pending when ML rejects both descriptions (#305)', async () => {
    const { connector, requests } = setup([
      ...CLOSED_FOUND,
      () => Response.json({ ...CREATED, id: 'MLA9990001' }),
      REJECTED,
      REJECTED,
    ]);

    expect(unwrap(await connector.create('mercadolibre', CONTENT)).contentPending).toBe(true);
    expect(requests.slice(6).map((r) => `${r.method} ${r.path}`)).toEqual([
      'PUT /items/MLA9990001/description',
      'POST /items/MLA9990001/description',
    ]);
  });

  const CLOSED_SEARCH = [
    () => Response.json(ME),
    () => Response.json({ results: ['MLA2354398509'], paging: { total: 1 } }),
    () => Response.json({ results: [], paging: { total: 0 } }),
    () =>
      Response.json([
        {
          id: 'MLA2354398509',
          status_code: 200,
          body: {
            id: 'MLA2354398509',
            status: 'closed',
            seller_custom_field: CONTENT.listingId,
            permalink: 'https://articulo.mercadolibre.com.ar/MLA-2354398509',
          },
        },
      ]),
  ];
  const RELIST_REQUESTS = [
    'GET /users/me',
    'GET /users/534776711/items/search',
    'GET /users/534776711/items/search',
    'GET /items/bulk',
    'POST /items/MLA2354398509/relist',
  ];

  it('posts a new listing when ML does not let the closed one be relisted', async () => {
    const { connector, requests } = setup([
      ...CLOSED_SEARCH,
      () =>
        Response.json(
          {
            message: 'Validation error',
            cause: [{ code: 'item.status', message: 'not relistable' }],
          },
          { status: 400 },
        ),
      () => Response.json(BRANDS),
      () => Response.json(CREATED, { status: 201 }),
      ...STORED,
    ]);

    expect(unwrap(await connector.create('mercadolibre', CONTENT)).externalId).toBe(CREATED.id);
    expect(requests.map((r) => `${r.method} ${r.path}`)).toEqual([
      ...RELIST_REQUESTS,
      'GET /users/534776711/brands',
      'POST /items',
      ...CHECKED,
    ]);
  });

  it.each([
    ['message', { message: 'item already relisted' }, 400],
    ['cause', { message: 'conflict', cause: [{ message: 'Item already relisted.' }] }, 409],
  ])(
    'does not post another listing when ML already relisted the closed one (%s, #304)',
    async (_where, body, status) => {
      const { connector, requests } = setup([
        ...CLOSED_SEARCH,
        () => Response.json(body, { status }),
      ]);

      const error = unwrapErr(await connector.create('mercadolibre', CONTENT));
      expect(error).toMatchObject({ type: 'PortalRejected' });
      expect(error.type === 'PortalRejected' && error.reason).toContain('MLA2354398509');
      expect(requests.map((r) => `${r.method} ${r.path}`)).toEqual(RELIST_REQUESTS);
    },
  );

  it('does not post another listing when the relist gets no answer (#304)', async () => {
    const { connector, requests } = setup([
      ...CLOSED_SEARCH,
      () => Response.json({ message: 'boom' }, { status: 503 }),
    ]);

    expect(unwrapErr(await connector.create('mercadolibre', CONTENT))).toEqual({
      type: 'PortalUnavailable',
    });
    expect(requests.map((r) => `${r.method} ${r.path}`)).toEqual(RELIST_REQUESTS);
  });

  it('can recover an item still awaiting payment without confirming remote activation', async () => {
    const { connector, requests } = setup([
      () => Response.json(ME),
      () => Response.json({ results: [CREATED.id] }),
      () => Response.json({ results: [] }),
      () =>
        Response.json([
          {
            id: CREATED.id,
            status_code: 200,
            body: {
              id: CREATED.id,
              status: 'payment_required',
              seller_custom_field: CONTENT.listingId,
            },
          },
        ]),
    ]);

    expect(unwrap(await connector.create('mercadolibre', CONTENT))).toEqual({
      externalId: CREATED.id,
      permalink: undefined,
      state: 'payment_required',
      reason: 'MercadoLibre espera un pago para mostrar el aviso.',
      contentPending: true,
    });
    expect(requests.map((r) => `${r.method} ${r.path}`)).toEqual([
      'GET /users/me',
      'GET /users/534776711/items/search',
      'GET /users/534776711/items/search',
      'GET /items/bulk',
    ]);
  });

  it('keeps the ID of a listing MercadoLibre created but has not activated yet', async () => {
    const { connector } = setup([
      () => Response.json(ME),
      () => Response.json({ results: [], paging: { total: 0 } }),
      () => Response.json({ results: [], paging: { total: 0 } }),
      () => Response.json(BRANDS),
      () => Response.json({ ...CREATED, status: 'not_yet_active' }, { status: 201 }),
      ...STORED,
    ]);
    expect(unwrap(await connector.create('mercadolibre', CONTENT))).toMatchObject({
      externalId: CREATED.id,
      state: 'processing',
    });
  });

  it.each([
    {
      name: 'forbidden',
      entries: [{ id: CREATED.id, status_code: 403, body: { error: 'forbidden' } }],
    },
    { name: 'missing envelope', entries: [{ body: { id: CREATED.id, status: 'closed' } }] },
    {
      name: 'missing reference',
      entries: [{ id: CREATED.id, status_code: 200, body: { id: CREATED.id, status: 'active' } }],
    },
    {
      name: 'own listing without status',
      entries: [
        {
          id: CREATED.id,
          status_code: 200,
          body: { id: CREATED.id, seller_custom_field: CONTENT.listingId },
        },
      ],
    },
    { name: 'missing candidate', entries: [] },
  ])(
    'does not create a duplicate when bulk cannot verify a search candidate ($name)',
    async ({ entries }) => {
      const { connector, requests } = setup([
        () => Response.json(ME),
        () => Response.json({ results: [CREATED.id] }),
        () => Response.json({ results: [] }),
        () => Response.json(entries),
      ]);

      expect(unwrapErr(await connector.create('mercadolibre', CONTENT))).toEqual({
        type: 'PortalUnavailable',
      });
      expect(requests).toHaveLength(4);
      expect(requests.every((r) => r.method === 'GET')).toBe(true);
    },
  );

  it('never takes a listing of the account that this publication did not create', async () => {
    const { connector, requests } = setup([
      () => Response.json(ME),
      // ML devuelve avisos ajenos (los que cargó otro sistema): la búsqueda no filtró.
      () => Response.json({ results: ['MLA1111111111', 'MLA2222222222'], paging: { total: 2 } }),
      () => Response.json({ results: ['MLA1111111111', 'MLA2222222222'], paging: { total: 2 } }),
      () =>
        Response.json([
          {
            id: 'MLA1111111111',
            status_code: 200,
            body: { id: 'MLA1111111111', seller_custom_field: 'NPH456198' },
          },
          {
            id: 'MLA2222222222',
            status_code: 200,
            body: { id: 'MLA2222222222', seller_custom_field: null },
          },
        ]),
      () => Response.json(BRANDS),
      () => Response.json(CREATED, { status: 201 }),
      ...STORED,
    ]);

    expect(unwrap(await connector.create('mercadolibre', CONTENT)).externalId).toBe(CREATED.id);
    expect(requests.map((r) => `${r.method} ${r.path}`)).toEqual([
      'GET /users/me',
      'GET /users/534776711/items/search',
      'GET /users/534776711/items/search',
      'GET /items/bulk',
      'GET /users/534776711/brands',
      'POST /items',
      ...CHECKED,
    ]);
  });

  it('does not post when it cannot read the listings the search found', async () => {
    const { connector, requests } = setup([
      () => Response.json(ME),
      () => Response.json({ results: ['MLA1111111111'], paging: { total: 1 } }),
      () => Response.json({ results: ['MLA1111111111'], paging: { total: 1 } }),
      () => Response.json({ message: 'boom' }, { status: 500 }),
    ]);

    expect(unwrapErr(await connector.create('mercadolibre', CONTENT))).toEqual({
      type: 'PortalUnavailable',
    });
    expect(requests.some((r) => r.method === 'POST')).toBe(false);
  });

  it('returns the reasons MercadoLibre gives for a rejection', async () => {
    const { connector } = setup([
      ...NOT_CREATED,
      () => Response.json(PICTURE_REQUIRED, { status: 400 }),
    ]);
    expect(unwrapErr(await connector.create('mercadolibre', CONTENT))).toEqual({
      type: 'PortalRejected',
      reason: 'MercadoLibre rechazó el aviso: Pictures are required for this listing type.',
    });
  });

  it('explains a rejection MercadoLibre sends without a body, by its status', async () => {
    const { connector } = setup([...NOT_CREATED, () => new Response(null, { status: 402 })]);
    expect(unwrapErr(await connector.create('mercadolibre', CONTENT))).toEqual({
      type: 'PortalRejected',
      reason:
        'MercadoLibre rechazó el aviso: la cuenta no tiene un paquete de publicaciones de inmuebles con cupo para este tipo de aviso.',
    });
  });

  it('falls back to the error code, and then to the status alone', async () => {
    const { connector } = setup([
      ...NOT_CREATED,
      () => Response.json({ error: 'seller.unable_to_list', cause: [] }, { status: 400 }),
      ...NOT_CREATED,
      () => new Response(null, { status: 409 }),
    ]);
    expect(unwrapErr(await connector.create('mercadolibre', CONTENT))).toEqual({
      type: 'PortalRejected',
      reason: 'MercadoLibre rechazó el aviso: seller.unable_to_list.',
    });
    expect(unwrapErr(await connector.create('mercadolibre', CONTENT))).toEqual({
      type: 'PortalRejected',
      reason: 'MercadoLibre rechazó el aviso.',
    });
  });

  it('rejects a location MercadoLibre does not have, without posting', async () => {
    const { connector, requests } = setup([], { locationMissing: true });
    expect(unwrapErr(await connector.create('mercadolibre', CONTENT))).toEqual({
      type: 'PortalRejected',
      reason: 'No encontramos "Palermo".',
    });
    expect(requests).toEqual([]);
  });

  it.each([429, 500, 503])('reports %i as unavailable', async (status) => {
    const { connector } = setup([...NOT_CREATED, () => Response.json({}, { status })]);
    expect(unwrapErr(await connector.create('mercadolibre', CONTENT))).toEqual({
      type: 'PortalUnavailable',
    });
  });

  it('asks to reconnect on 401', async () => {
    const { connector } = setup([
      () => Response.json({ message: 'invalid_token' }, { status: 401 }),
    ]);
    expect(unwrapErr(await connector.create('mercadolibre', CONTENT))).toEqual({
      type: 'PortalCredentialsMissing',
    });
  });

  it('asks to reconnect when there are no credentials', async () => {
    const { connector, requests } = setup([], { tokenMissing: true });
    expect(unwrapErr(await connector.create('mercadolibre', CONTENT))).toEqual({
      type: 'PortalCredentialsMissing',
    });
    expect(requests).toEqual([]);
  });

  it('reports a network error as unavailable', async () => {
    const { connector } = setup([
      ...NOT_CREATED,
      () => Promise.reject(new TypeError('fetch failed')),
    ]);
    expect(unwrapErr(await connector.create('mercadolibre', CONTENT))).toEqual({
      type: 'PortalUnavailable',
    });
  });

  it('sends the description apart when MercadoLibre created the listing without it', async () => {
    const { connector, requests, logs } = setup([
      ...NOT_CREATED,
      () => Response.json(CREATED, { status: 201 }),
      () =>
        Response.json({ message: 'not found', error: 'not_found', status: 404 }, { status: 404 }),
      () => Response.json({ plain_text: 'Luminoso, al frente.' }, { status: 201 }),
      STORED[1] ?? (() => Response.json({})),
    ]);

    unwrap(await connector.create('mercadolibre', CONTENT));

    expect(requests.slice(5).map((r) => `${r.method} ${r.path}`)).toEqual([
      'GET /items/MLA3879350706/description',
      'POST /items/MLA3879350706/description',
      'GET /items/MLA3879350706',
    ]);
    expect(requests[6]?.body).toEqual({ plain_text: 'Luminoso, al frente.' });
    expect(logs.join()).toContain('MLA3879350706');
  });

  it('confirms the content when ML stored the description and every picture', async () => {
    const { connector } = setup([
      ...NOT_CREATED,
      () => Response.json(CREATED, { status: 201 }),
      ...STORED,
    ]);

    expect(unwrap(await connector.create('mercadolibre', CONTENT)).contentPending).toBeUndefined();
  });

  it('leaves the content pending when the description sent apart is rejected (#305)', async () => {
    const { connector, requests } = setup([
      ...NOT_CREATED,
      () => Response.json(CREATED, { status: 201 }),
      () => Response.json({ plain_text: '' }),
      () =>
        Response.json({ message: 'Validation error', error: 'validation_error' }, { status: 400 }),
      STORED[1] ?? (() => Response.json({})),
    ]);

    expect(unwrap(await connector.create('mercadolibre', CONTENT))).toMatchObject({
      externalId: CREATED.id,
      contentPending: true,
    });
    expect(requests.slice(5).map((r) => `${r.method} ${r.path}`)).toEqual([
      'GET /items/MLA3879350706/description',
      'POST /items/MLA3879350706/description',
      'GET /items/MLA3879350706',
    ]);
  });

  it('leaves the content pending when ML kept only some of the pictures', async () => {
    const { connector, requests } = setup([
      ...NOT_CREATED,
      () => Response.json(CREATED, { status: 201 }),
      STORED[0] ?? (() => Response.json({})),
      () => Response.json({ ...ACTIVE_ITEM, pictures: [{ id: '1' }] }),
    ]);
    const version = '2026-10-01T00:00:00.000Z';
    const content = {
      ...CONTENT,
      source: listingSource({
        photos: [
          { id: 'photo-1', version, url: 'https://signed/1' },
          { id: 'photo-2', version, url: 'https://signed/2' },
        ],
      }),
    };

    expect(unwrap(await connector.create('mercadolibre', content)).contentPending).toBe(true);
    expect(requests.slice(5).map((r) => `${r.method} ${r.path}`)).toEqual(CHECKED);
  });

  it('sends the pictures again when MercadoLibre kept none of them', async () => {
    const { connector, requests, logs } = setup([
      ...NOT_CREATED,
      () => Response.json(CREATED, { status: 201 }),
      STORED[0] ?? (() => Response.json({})),
      () => Response.json({ ...ACTIVE_ITEM, pictures: [] }),
      () => Response.json(ACTIVE_ITEM),
    ]);

    unwrap(await connector.create('mercadolibre', CONTENT));

    expect(requests.slice(5).map((r) => `${r.method} ${r.path}`)).toEqual([
      ...CHECKED,
      'PUT /items/MLA3879350706',
    ]);
    expect(requests[7]?.body).toEqual({ pictures: [{ source: 'https://signed/1' }] });
    expect(logs.some((line) => line.includes('"resent":true'))).toBe(true);
  });

  it('keeps the listing when the check after creating it fails', async () => {
    const { connector } = setup([
      ...NOT_CREATED,
      () => Response.json(CREATED, { status: 201 }),
      () => Response.json({ message: 'boom' }, { status: 500 }),
      () => Response.json({ message: 'boom' }, { status: 500 }),
      () => Response.json({ message: 'boom' }, { status: 500 }),
    ]);

    expect(unwrap(await connector.create('mercadolibre', CONTENT))).toMatchObject({
      externalId: CREATED.id,
      contentPending: true,
    });
  });

  it('builds the link from the item ID when MercadoLibre does not send it', async () => {
    const { connector } = setup([
      ...NOT_CREATED,
      () => Response.json({ id: 'MLA4267074504' }, { status: 201 }),
      () => Response.json({ plain_text: 'Luminoso, al frente.' }),
      () => Response.json({ id: 'MLA4267074504', pictures: [{ id: '1' }] }),
    ]);

    expect(unwrap(await connector.create('mercadolibre', CONTENT)).permalink).toBe(
      'https://articulo.mercadolibre.com.ar/MLA-4267074504',
    );
  });

  it('sends a formatted description as plain text, without its HTML', async () => {
    const { connector, requests } = setup([
      ...NOT_CREATED,
      () => Response.json(CREATED, { status: 201 }),
      ...STORED,
    ]);

    unwrap(
      await connector.create('mercadolibre', {
        ...CONTENT,
        source: {
          ...CONTENT.source,
          description: '<p><strong>Luminoso</strong>,&nbsp;al frente.</p><ul><li>Balcón</li></ul>',
        },
      }),
    );

    expect(requests[4]?.body).toMatchObject({
      description: { plain_text: 'Luminoso, al frente.\n\n• Balcón' },
    });
  });
});

describe('MercadoLibrePortalConnector.update', () => {
  it('sends the content, the description and a new listing type, then the status', async () => {
    const { connector, requests } = setup([
      () => Response.json(ACTIVE_ITEM),
      () => Response.json(ACTIVE_ITEM),
      () => Response.json({ text: '', plain_text: 'Luminoso' }),
      () => Response.json({ ...ACTIVE_ITEM, listing_type_id: 'gold_premium' }),
      () => Response.json({ ...ACTIVE_ITEM, status: 'paused' }),
    ]);

    const state = unwrap(
      await connector.update('mercadolibre', 'MLA3879350706', {
        content: { ...CONTENT, listingType: 'featured' },
        contentChanged: true,
        picturesChanged: true,
        state: 'paused',
      }),
    );

    expect(state).toEqual({ state: 'paused', permalink: undefined });
    expect(requests.map((r) => `${r.method} ${r.path}`)).toEqual([
      'GET /items/MLA3879350706',
      'PUT /items/MLA3879350706',
      'PUT /items/MLA3879350706/description',
      'POST /items/MLA3879350706/listing_type',
      'PUT /items/MLA3879350706',
    ]);
    expect(requests[3]?.body).toEqual({ id: 'gold_premium' });
    expect(requests[4]?.body).toMatchObject({
      status: 'paused',
      seller_contact: { country_code2: '54', phone2: '91166000000' },
    });
  });

  it('reuses the pictures ML has by ID when only the content changed, and sends new ones if not', async () => {
    const withPictures = { ...ACTIVE_ITEM, pictures: [{ id: '123-A' }, { id: '456-B' }] };
    const edit = async (picturesChanged: boolean) => {
      const { connector, requests } = setup([
        () => Response.json(withPictures),
        () => Response.json(withPictures),
        () => Response.json({ plain_text: 'Luminoso' }),
      ]);
      unwrap(
        await connector.update('mercadolibre', 'MLA3879350706', {
          content: CONTENT,
          contentChanged: true,
          picturesChanged,
          state: 'active',
        }),
      );
      return (requests[1]?.body as { pictures: unknown }).pictures;
    };

    expect(await edit(false)).toEqual([{ id: '123-A' }, { id: '456-B' }]);
    expect(await edit(true)).toEqual(
      listingSource().photos.map((photo) => ({ source: photo.url })),
    );
  });

  it.each(['gold', 'gold_special', 'gold_premium'])(
    'keeps a featured item in %s as it is',
    async (listingType) => {
      const { connector, requests } = setup([
        () => Response.json({ ...ACTIVE_ITEM, listing_type_id: listingType }),
        () => Response.json(ACTIVE_ITEM),
        () => Response.json({ text: '', plain_text: 'Luminoso' }),
      ]);
      unwrap(
        await connector.update('mercadolibre', 'MLA3879350706', {
          content: { ...CONTENT, listingType: 'featured' },
          contentChanged: true,
          picturesChanged: true,
          state: 'active',
        }),
      );
      expect(requests.map((r) => r.path)).not.toContain('/items/MLA3879350706/listing_type');
    },
  );

  it('tells gold from gold premium when the listing has a plan', async () => {
    const { connector, requests } = setup([
      () => Response.json({ ...ACTIVE_ITEM, listing_type_id: 'gold_premium' }),
      () => Response.json(ACTIVE_ITEM),
      () => Response.json({ text: '', plain_text: 'Luminoso' }),
      () => Response.json(ACTIVE_ITEM),
    ]);
    unwrap(
      await connector.update('mercadolibre', 'MLA3879350706', {
        content: { ...CONTENT, listingType: 'featured', plan: 'gold' },
        contentChanged: true,
        picturesChanged: true,
        state: 'active',
      }),
    );
    expect(requests[3]).toMatchObject({
      method: 'POST',
      path: '/items/MLA3879350706/listing_type',
      body: { id: 'gold' },
    });
  });

  it('explains in Spanish when MercadoLibre does not change the listing type (#320)', async () => {
    const { connector } = setup([
      () => Response.json(ACTIVE_ITEM),
      () => Response.json(ACTIVE_ITEM),
      () => Response.json({ text: '', plain_text: 'Luminoso' }),
      () =>
        Response.json(
          {
            message: 'Is not possible to upgrade item MLA3879350706, new_listing_type_id:[]',
            error: 'listing_type_id.invalid',
            status: 400,
            cause: [],
          },
          { status: 400 },
        ),
    ]);
    const result = await connector.update('mercadolibre', 'MLA3879350706', {
      content: { ...CONTENT, listingType: 'featured', plan: 'gold_premium' },
      contentChanged: true,
      picturesChanged: true,
      state: 'active',
    });
    const error = unwrapErr(result);
    expect(error.type).toBe('PortalRejected');
    expect(error.type === 'PortalRejected' ? error.reason : '').toContain(
      'MercadoLibre no dejó pasar el aviso a Oro Premium',
    );
  });

  it('creates the description when the listing has none', async () => {
    const { connector, requests } = setup([
      () => Response.json(ACTIVE_ITEM),
      () => Response.json(ACTIVE_ITEM),
      () =>
        Response.json({ message: 'not found', error: 'not_found', status: 404 }, { status: 404 }),
      () => Response.json({ plain_text: 'Luminoso' }, { status: 201 }),
    ]);
    unwrap(
      await connector.update('mercadolibre', 'MLA3879350706', {
        content: CONTENT,
        contentChanged: true,
        picturesChanged: true,
        state: 'active',
      }),
    );
    expect(requests.map((r) => `${r.method} ${r.path}`)).toEqual([
      'GET /items/MLA3879350706',
      'PUT /items/MLA3879350706',
      'PUT /items/MLA3879350706/description',
      'POST /items/MLA3879350706/description',
    ]);
  });

  it('moves a featured item to simple when the team asks for it', async () => {
    const { connector, requests } = setup([
      () => Response.json({ ...ACTIVE_ITEM, listing_type_id: 'gold' }),
      () => Response.json(ACTIVE_ITEM),
      () => Response.json({ text: '', plain_text: 'Luminoso' }),
      () => Response.json(ACTIVE_ITEM),
    ]);
    unwrap(
      await connector.update('mercadolibre', 'MLA3879350706', {
        content: CONTENT,
        contentChanged: true,
        picturesChanged: true,
        state: 'active',
      }),
    );
    expect(requests[3]).toMatchObject({
      method: 'POST',
      path: '/items/MLA3879350706/listing_type',
      body: { id: 'silver' },
    });
  });

  const MODERATION = [
    {
      name: 'PAUSED_PREVENTION_PRICE',
      wordings: [
        { type: 'REASON', value: 'El precio cambió de forma inusual.' },
        { type: 'REMEDY', value: 'Revisá el precio y reactivá la publicación.' },
      ],
    },
  ];
  const activate = { content: CONTENT, contentChanged: false, picturesChanged: true } as const;

  it.each([
    [{ status: 'under_review' }, 'MercadoLibre está revisando el aviso'],
    [{ status: 'inactive' }, 'MercadoLibre inactivó el aviso'],
  ])(
    'does not try to activate an item MercadoLibre holds, and says why and what to do (%o)',
    async (remote, what) => {
      const { connector, requests } = setup([
        () => Response.json({ ...ACTIVE_ITEM, ...remote }),
        () => Response.json(MODERATION),
      ]);
      const update = unwrap(
        await connector.update('mercadolibre', 'MLA3879350706', { ...activate, state: 'active' }),
      );
      expect(update).toEqual({
        state: 'paused',
        permalink: undefined,
        reason: `${what}: El precio cambió de forma inusual. Qué hacer: Revisá el precio y reactivá la publicación.`,
      });
      expect(requests.map((r) => `${r.method} ${r.path}`)).toEqual([
        'GET /items/MLA3879350706',
        'GET /moderations/last_moderation/MLA3879350706-ITM',
      ]);
    },
  );

  it('reactivates a listing ML paused as a prevention (D-38)', async () => {
    const paused = { ...ACTIVE_ITEM, status: 'paused', tags: ['moderation_penalty'] };
    const { connector, requests } = setup([
      () => Response.json(paused),
      () => Response.json({ ...ACTIVE_ITEM }),
    ]);
    expect(
      unwrap(
        await connector.update('mercadolibre', 'MLA3879350706', { ...activate, state: 'active' }),
      ),
    ).toEqual({ state: 'active', permalink: undefined });
    expect(requests[1]?.body).toMatchObject({ status: 'active' });
  });

  it('keeps it paused with the reason and what to do when ML does not reactivate it yet', async () => {
    const paused = { ...ACTIVE_ITEM, status: 'paused', tags: ['moderation_penalty'] };
    const { connector } = setup([
      () => Response.json(paused),
      () => Response.json({ message: 'item cannot be activated' }, { status: 400 }),
      () => Response.json(MODERATION),
    ]);
    expect(
      unwrap(
        await connector.update('mercadolibre', 'MLA3879350706', { ...activate, state: 'active' }),
      ),
    ).toEqual({
      state: 'paused',
      permalink: undefined,
      reason:
        'MercadoLibre pausó el aviso: El precio cambió de forma inusual. Qué hacer: Revisá el precio y reactivá la publicación.',
    });
  });

  it('waits while ML downloads the pictures, with either name of the sub status', async () => {
    for (const subStatus of ['picture_download_pending', 'picture_downloading_pending']) {
      const { connector, requests } = setup([
        () => Response.json({ ...ACTIVE_ITEM, status: 'under_review', sub_status: [subStatus] }),
      ]);
      expect(
        unwrap(
          await connector.update('mercadolibre', 'MLA3879350706', { ...activate, state: 'active' }),
        ),
      ).toMatchObject({ state: 'processing' });
      expect(requests).toHaveLength(1);
    }
  });

  it('reports an unpaid item as awaiting payment instead of paused', async () => {
    const { connector, requests } = setup([
      () => Response.json({ ...ACTIVE_ITEM, status: 'payment_required' }),
    ]);
    const update = unwrap(
      await connector.update('mercadolibre', 'MLA3879350706', {
        content: CONTENT,
        contentChanged: false,
        picturesChanged: true,
        state: 'active',
      }),
    );
    expect(update).toEqual({
      state: 'payment_required',
      permalink: undefined,
      reason: 'MercadoLibre espera un pago para mostrar el aviso.',
    });
    expect(requests).toHaveLength(1);
  });

  it('only changes the status when there is no new content', async () => {
    const { connector, requests } = setup([
      () => Response.json({ ...ACTIVE_ITEM, status: 'paused' }),
      () => Response.json(ACTIVE_ITEM),
    ]);
    unwrap(
      await connector.update('mercadolibre', 'MLA3879350706', {
        content: CONTENT,
        contentChanged: false,
        picturesChanged: true,
        state: 'active',
      }),
    );
    expect(requests.map((r) => r.method)).toEqual(['GET', 'PUT']);
    expect(requests[1]?.body).toMatchObject({
      status: 'active',
      seller_contact: { country_code2: '54', phone2: '91166000000' },
    });
  });

  it('reports a listing MercadoLibre already closed, logging why and when it closed', async () => {
    const { connector, requests, logs } = setup([
      () =>
        Response.json({
          ...CLOSED_ITEM,
          sub_status: [],
          tags: ['good_quality_picture'],
          date_created: '2026-12-02T12:31:15.000-03:00',
          last_updated: '2026-12-03T08:10:00.000-03:00',
          stop_time: '2026-12-03T08:10:00.000-03:00',
        }),
    ]);
    expect(
      unwrap(
        await connector.update('mercadolibre', 'MLA3879350706', {
          content: CONTENT,
          contentChanged: true,
          picturesChanged: true,
          state: 'active',
        }),
      ),
    ).toEqual({
      state: 'closed',
      permalink: undefined,
      reason: 'El aviso se cerró en MercadoLibre. Para volver a mostrarlo, publicalo de nuevo.',
    });
    expect(requests).toHaveLength(1);
    expect(logs.map((l) => JSON.parse(l) as unknown)).toContainEqual({
      portal: 'mercadolibre',
      externalId: 'MLA3879350706',
      status: 'closed',
      subStatus: [],
      tags: ['good_quality_picture'],
      listingType: 'silver',
      createdAt: '2026-12-02T12:31:15.000-03:00',
      lastUpdated: '2026-12-03T08:10:00.000-03:00',
      stopTime: '2026-12-03T08:10:00.000-03:00',
    });
  });

  it('does not ask to activate a listing MercadoLibre has not activated yet', async () => {
    const { connector, requests } = setup([
      () => Response.json({ ...ACTIVE_ITEM, status: 'not_yet_active' }),
    ]);
    const updated = unwrap(
      await connector.update('mercadolibre', 'MLA3879350706', {
        content: CONTENT,
        contentChanged: false,
        picturesChanged: true,
        state: 'active',
      }),
    );
    expect(updated.state).toBe('processing');
    expect(updated.reason).toContain('todavía está procesando el aviso');
    expect(requests.map((r) => r.method)).toEqual(['GET']);
  });

  it('does not try to activate a listing while MercadoLibre is still downloading its pictures', async () => {
    const { connector, requests } = setup([
      () =>
        Response.json({
          ...ACTIVE_ITEM,
          status: 'paused',
          sub_status: ['picture_download_pending'],
        }),
      () => Response.json(ACTIVE_ITEM),
      () => Response.json({ plain_text: 'Luminoso, al frente.' }),
    ]);
    const updated = unwrap(
      await connector.update('mercadolibre', 'MLA3879350706', {
        content: CONTENT,
        contentChanged: true,
        picturesChanged: true,
        state: 'active',
      }),
    );
    expect(updated).toMatchObject({ state: 'processing', permalink: undefined });
    expect(requests.map((r) => `${r.method} ${r.path}`)).toEqual([
      'GET /items/MLA3879350706',
      'PUT /items/MLA3879350706',
      'PUT /items/MLA3879350706/description',
    ]);
  });
});

describe('MercadoLibrePortalConnector.close', () => {
  it('closes an active listing', async () => {
    const { connector, requests } = setup([
      () => Response.json(ACTIVE_ITEM),
      () => Response.json(CLOSED_ITEM),
    ]);
    unwrap(await connector.close('mercadolibre', 'MLA3879350706'));
    expect(requests[1]).toMatchObject({ method: 'PUT', body: { status: 'closed' } });
  });

  it('does nothing when it is already closed', async () => {
    const { connector, requests } = setup([() => Response.json(CLOSED_ITEM)]);
    unwrap(await connector.close('mercadolibre', 'MLA3879350706'));
    expect(requests).toHaveLength(1);
  });

  it('releases a test listing awaiting payment without changing it in MercadoLibre', async () => {
    const { connector, requests } = setup([
      () => Response.json({ ...ACTIVE_ITEM, status: 'payment_required', tags: ['test_item'] }),
    ]);

    unwrap(await connector.close('mercadolibre', ACTIVE_ITEM.id));

    expect(requests.map(({ method, path }) => ({ method, path }))).toEqual([
      { method: 'GET', path: `/items/${ACTIVE_ITEM.id}` },
    ]);
  });

  it.each([
    { status: 'active', tags: ['test_item'] },
    { status: 'payment_required', tags: [] },
    { status: 'payment_required', tags: ['test_item'], id: 'MLA4304270074' },
  ])('still requires a remote closure for %j', async (fields) => {
    const { connector, requests } = setup([
      () => Response.json({ ...ACTIVE_ITEM, ...fields }),
      () => Response.json({ message: 'status is not modifiable.' }, { status: 400 }),
    ]);

    expect(unwrapErr(await connector.close('mercadolibre', ACTIVE_ITEM.id))).toMatchObject({
      type: 'PortalRejected',
    });
    expect(requests[1]).toMatchObject({ method: 'PUT', body: { status: 'closed' } });
  });
});

const DEVELOPMENT = {
  kind: 'development',
  listingId: '01920000-0000-7000-8000-00000000a002',
  source: developmentListingSource({
    units: [
      listingSource({
        propertyId: '01920000-0000-7000-8000-0000000000e1',
        code: 'AP0001',
        unitDesignation: { floor: '3', unit: 'B' },
      }),
    ],
  }),
  listingType: 'simple',
  plan: undefined,
} as const;
const DEVELOPMENT_ITEM = {
  id: 'MLA843263657',
  status: 'active',
  listing_type_id: 'gold_premium',
  variations: [{ id: 52173477243, seller_custom_field: '01920000-0000-7000-8000-0000000000e1' }],
};
const DEVELOPMENT_PACKS = [
  {
    package_content: 'developments',
    status: 'active',
    listing_details: [{ listing_type_id: 'gold_premium', remaining_listings: 1 }],
  },
];

describe('MercadoLibrePortalConnector with developments', () => {
  it('reports what the development misses before calling', () => {
    const { connector } = setup([]);
    expect(
      connector.problems('mercadolibre_developments', {
        ...DEVELOPMENT,
        source: { ...DEVELOPMENT.source, stage: undefined },
      }),
    ).toEqual(['Falta la etapa de la obra (en pozo, en construcción o terminado).']);
  });

  it('publishes the development with the listing type of its package', async () => {
    const { connector, requests } = setup([
      ...NOT_CREATED,
      () => Response.json(DEVELOPMENT_PACKS),
      () => Response.json({ ...DEVELOPMENT_ITEM, permalink: 'https://x' }, { status: 201 }),
      () => Response.json({ plain_text: 'Torre nueva.' }),
      // La portada del emprendimiento y la foto de su unidad.
      () => Response.json({ ...DEVELOPMENT_ITEM, pictures: [{ id: '1' }, { id: '2' }] }),
    ]);

    const created = unwrap(await connector.create('mercadolibre_developments', DEVELOPMENT));

    expect(created).toEqual({ externalId: 'MLA843263657', permalink: 'https://x' });
    expect((requests[5]?.body as { pictures: unknown[] }).pictures).toHaveLength(2);
    expect(requests.map((r) => `${r.method} ${r.path}`)).toEqual([
      'GET /users/me',
      'GET /users/534776711/items/search',
      'GET /users/534776711/items/search',
      'GET /users/534776711/brands',
      'GET /users/534776711/classifieds_promotion_packs',
      'POST /items',
      'GET /items/MLA843263657/description',
      'GET /items/MLA843263657',
    ]);
    expect(requests[5]?.body).toMatchObject({
      official_store_id: 58922,
      seller_custom_field: DEVELOPMENT.listingId,
      category_id: 'MLA401806',
      listing_type_id: 'gold_premium',
      condition: 'new',
      buying_mode: 'classified',
      available_quantity: 1,
      currency_id: 'USD',
      location: { neighborhood: { id: 'TUxBQlBBTDI1MTVa' } },
      seller_contact: { country_code2: '54', phone2: '91166000000' },
      variations: [{ seller_custom_field: '01920000-0000-7000-8000-0000000000e1' }],
    });
  });

  it('does not post without a developments package with quota', async () => {
    const { connector, requests } = setup([...NOT_CREATED, () => Response.json([])]);
    const error = unwrapErr(await connector.create('mercadolibre_developments', DEVELOPMENT));
    expect(error).toMatchObject({ type: 'PortalRejected' });
    expect(requests).toHaveLength(5);
  });

  it('sends the variations with their IDs and the description, without a listing type change', async () => {
    const { connector, requests } = setup([
      () => Response.json(DEVELOPMENT_ITEM),
      () => Response.json(DEVELOPMENT_ITEM),
      () => Response.json({ plain_text: 'x' }),
    ]);

    unwrap(
      await connector.update('mercadolibre_developments', 'MLA843263657', {
        content: DEVELOPMENT,
        contentChanged: true,
        picturesChanged: true,
        state: 'active',
      }),
    );

    expect(requests.map((r) => `${r.method} ${r.path}`)).toEqual([
      'GET /items/MLA843263657',
      'PUT /items/MLA843263657',
      'PUT /items/MLA843263657/description',
    ]);
    expect(requests[1]?.body).toMatchObject({
      variations: [{ id: 52173477243, price: 120_000 }],
    });
    expect(requests[1]?.body).not.toHaveProperty('price');
  });

  it('only pauses a development left without units: ML takes no listing without variations', async () => {
    const { connector, requests } = setup([
      () => Response.json(DEVELOPMENT_ITEM),
      () => Response.json({ ...DEVELOPMENT_ITEM, status: 'paused' }),
    ]);

    unwrap(
      await connector.update('mercadolibre_developments', 'MLA843263657', {
        content: { ...DEVELOPMENT, source: { ...DEVELOPMENT.source, units: [] } },
        contentChanged: true,
        picturesChanged: true,
        state: 'paused',
      }),
    );

    expect(requests.map((r) => r.method)).toEqual(['GET', 'PUT']);
    expect(requests[1]?.body).toMatchObject({
      status: 'paused',
      seller_contact: { country_code2: '54', phone2: '91166000000' },
    });
  });
});

describe('MercadoLibrePortalConnector write trace (D-43)', () => {
  const traceOf = (logs: string[]) =>
    logs
      .map((line) => JSON.parse(line) as Record<string, unknown>)
      .filter((line) => line.trace === 'mercadolibre.write');

  it('records the write before sending it and its answer with the request id', async () => {
    const { connector, logs } = setup([
      () => Response.json(ACTIVE_ITEM),
      () => Response.json({}, { headers: { 'x-request-id': 'req-123' } }),
    ]);
    unwrap(await connector.close('mercadolibre', 'MLA3879350706'));
    expect(traceOf(logs)).toEqual([
      expect.objectContaining({
        attemptId: 'attempt-1',
        phase: 'sending',
        method: 'PUT',
        path: '/items/MLA3879350706',
        externalId: 'MLA3879350706',
        state: 'closed',
        at: '2026-12-11T02:51:07.517Z',
      }),
      expect.objectContaining({
        attemptId: 'attempt-1',
        phase: 'answered',
        status: 200,
        requestId: 'req-123',
      }),
    ]);
    expect(logs.join()).not.toContain('APP_USR');
  });

  it('tells a write without response from an HTTP answer', async () => {
    const { connector, logs } = setup([
      () => Response.json(ACTIVE_ITEM),
      () => Promise.reject(new TypeError('fetch failed')),
    ]);
    expect(unwrapErr(await connector.close('mercadolibre', 'MLA3879350706'))).toEqual({
      type: 'PortalUnavailable',
    });
    const trace = traceOf(logs);
    expect(trace.map((line) => line.phase)).toEqual(['sending', 'no_response']);
    expect(trace[1]).not.toHaveProperty('status');
  });
});

describe('MercadoLibrePortalConnector edit conflicts (D-37)', () => {
  const LOCKED = () =>
    Response.json(
      { message: 'item optimistic locking error', error: 'conflict', status: 409, cause: [] },
      { status: 409 },
    );
  const resume = {
    content: CONTENT,
    contentChanged: false,
    picturesChanged: false,
    state: 'active',
  } as const;

  it('reads the item again and retries an edit MercadoLibre rejects for optimistic locking', async () => {
    const { connector, requests, waits } = setup([
      () => Response.json({ ...ACTIVE_ITEM, status: 'paused' }),
      LOCKED,
      () => Response.json({ ...ACTIVE_ITEM, status: 'paused' }),
      () => Response.json(ACTIVE_ITEM),
    ]);
    expect(unwrap(await connector.update('mercadolibre', 'MLA3879350706', resume))).toMatchObject({
      state: 'active',
    });
    expect(requests.map((r) => `${r.method} ${r.path}`)).toEqual([
      'GET /items/MLA3879350706',
      'PUT /items/MLA3879350706',
      'GET /items/MLA3879350706',
      'PUT /items/MLA3879350706',
    ]);
    expect(waits).toEqual([500]);
  });

  it('gives up after the limit and leaves it for a later retry', async () => {
    const { connector, requests, waits } = setup([
      () => Response.json({ ...ACTIVE_ITEM, status: 'paused' }),
      LOCKED,
      () => Response.json(ACTIVE_ITEM),
      LOCKED,
      () => Response.json(ACTIVE_ITEM),
      LOCKED,
    ]);
    expect(unwrapErr(await connector.update('mercadolibre', 'MLA3879350706', resume))).toEqual({
      type: 'PortalUnavailable',
    });
    expect(requests.filter((r) => r.method === 'PUT')).toHaveLength(3);
    expect(waits).toEqual([500, 1000]);
  });

  it('does not retry any other conflict', async () => {
    const { connector, requests } = setup([
      () => Response.json({ ...ACTIVE_ITEM, status: 'paused' }),
      () => Response.json({ message: 'other conflict' }, { status: 409 }),
    ]);
    expect(
      unwrapErr(await connector.update('mercadolibre', 'MLA3879350706', resume)),
    ).toMatchObject({
      type: 'PortalRejected',
    });
    expect(requests).toHaveLength(2);
  });
});
