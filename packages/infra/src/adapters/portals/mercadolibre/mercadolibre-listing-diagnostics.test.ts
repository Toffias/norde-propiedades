import { err, ok } from '@norde/core/shared';
import { unwrap, unwrapErr } from '@norde/core/shared/testing';
import { describe, expect, it } from 'vitest';

import type { InfraLogger } from '../../../shared/logger';

import { MercadoLibreListingDiagnostics } from './mercadolibre-listing-diagnostics';

const TOKEN = 'APP_USR-test-access-token'; // gitleaks:allow

const CLOSED_ITEM = {
  id: 'MLA2354398509',
  site_id: 'MLA',
  seller_id: 3773207548,
  category_id: 'MLA401686',
  title: 'Departamento 2 ambientes con balcón en Liniers',
  status: 'closed',
  sub_status: ['pack_quota_assigned'],
  tags: [],
  listing_type_id: 'silver',
  available_quantity: 1,
  initial_quantity: 1,
  permalink: 'https://departamento.mercadolibre.com.ar/MLA-2354398509',
  date_created: '2026-12-05T18:44:42.848Z',
  stop_time: '2026-12-05T18:46:23.235Z',
  last_updated: '2026-12-05T18:46:23.257Z',
  seller_contact: {
    contact: 'Ana',
    other_info: '',
    country_code: '54',
    area_code: '',
    phone: '1144445555',
    country_code2: '54',
    area_code2: '',
    phone2: '91166000000',
    email: 'ana@norde.com',
    webpage: '',
  },
  location: {
    address_line: 'Carhue 150',
    zip_code: '',
    neighborhood: { id: 'TUxBQkxJTjM2ODFa', name: 'Liniers' },
    city: { id: 'TUxBQ0NBUGZlZG1sYQ', name: 'Capital Federal' },
    latitude: -34.64,
    longitude: -58.52,
  },
  geolocation: { latitude: -34.64, longitude: -58.52 },
  attributes: [{ id: 'OPERATION', name: 'Operación', value_name: 'Venta', values: [] }],
  pictures: [
    {
      id: '123-MLA',
      url: 'http://x',
      size: '500x375',
      max_size: '1200x900',
      quality: 'good',
    },
  ],
};

function setup(responses: (() => Response)[], options: { tokenMissing?: boolean } = {}) {
  const paths: string[] = [];
  const payloads: { readonly method: string; readonly path: string; readonly body: unknown }[] = [];
  const logs: string[] = [];
  const logger: InfraLogger = {
    info: (details) => logs.push(JSON.stringify(details)),
    warn: (details) => logs.push(JSON.stringify(details)),
    error: (details) => logs.push(JSON.stringify(details)),
  };
  const fakeFetch: typeof fetch = (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    paths.push(`${url.pathname}${url.search}`);
    payloads.push({
      method: init?.method ?? 'GET',
      path: url.pathname,
      body: typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined,
    });
    const next = responses.shift();
    if (!next) throw new Error(`Unexpected request ${url.pathname}`);
    return Promise.resolve(next());
  };
  const diagnostics = new MercadoLibreListingDiagnostics({
    tokens: {
      accessToken: () =>
        Promise.resolve(
          options.tokenMissing ? err({ type: 'PortalCredentialsMissing' as const }) : ok(TOKEN),
        ),
    },
    logger,
    fetch: fakeFetch,
  });
  return { diagnostics, paths, payloads };
}

describe('MercadoLibreListingDiagnostics', () => {
  it('reads each item, its last moderation and every package, without contact data', async () => {
    const packs = [{ id: 1, status: 'active', package_content: 'publications' }];
    const { diagnostics, paths } = setup([
      () => Response.json(CLOSED_ITEM),
      () => Response.json({ message: 'not found' }, { status: 404 }),
      () => Response.json({ plain_text: 'Luminoso, al frente.' }),
      () => Response.json({ infractions: [] }),
      () => Response.json({ message: 'forbidden' }, { status: 403 }),
      () => Response.json({ score: 0.9, level: 'good' }),
      () => Response.json({ actions: [] }),
      () => Response.json({ message: 'not found' }, { status: 404 }),
      () => Response.json(packs),
      () =>
        Response.json({
          id: 3773207548,
          first_name: 'Ana',
          email: 'ana@norde.com',
          user_type: 'real_estate_agency',
          tags: ['brand', 'real_estate_agency'],
          status: {
            site_status: 'active',
            required_action: '',
            list: { allow: true, codes: [] },
          },
        }),
      () => Response.json([{ id: 1, name: 'Otro CRM' }]),
      () => Response.json({ brands: [{ official_store_id: 58922, status: 'active' }] }),
      () => Response.json({ results: [] }),
      () => Response.json({ has_available_listings: true }),
    ]);

    const diagnosis = unwrap(
      await diagnostics.diagnose({
        portal: 'mercadolibre',
        externalAccountId: '3773207548',
        externalIds: ['MLA2354398509', 'MLA1'],
      }),
    );

    expect(paths).toEqual([
      '/items/MLA2354398509',
      '/moderations/last_moderation/MLA2354398509-ITM',
      '/items/MLA2354398509/description',
      '/moderations/infractions/3773207548?related_item_id=MLA2354398509&language=ES',
      '/items/MLA2354398509/available_listing_types',
      '/items/MLA2354398509/health',
      '/items/MLA2354398509/health/actions',
      '/items/MLA1',
      '/users/3773207548/classifieds_promotion_packs?package_content=ALL',
      '/users/me',
      '/users/3773207548/applications',
      '/users/3773207548/brands',
      '/communications/notices?limit=20&offset=0',
      '/users/3773207548/classifieds_promotion_packs/silver?categoryId=MLA1459',
    ]);
    expect(diagnosis.items[0]?.probes).toEqual({
      infractions: { status: 200, body: { infractions: [] } },
      availableListingTypes: { status: 403, body: { message: 'forbidden' } },
      health: { status: 200, body: { score: 0.9, level: 'good' } },
      healthActions: { status: 200, body: { actions: [] } },
    });
    expect(diagnosis.accountProbes).toEqual({
      packages: { status: 200 },
      applications: { status: 200, body: [{ id: 1, name: 'Otro CRM' }] },
      brands: { status: 200, body: { brands: [{ official_store_id: 58922, status: 'active' }] } },
      notices: { status: 200, body: { results: [] } },
      silverQuota: { status: 200, body: { has_available_listings: true } },
    });
    expect(diagnosis.account).toMatchObject({
      user_type: 'real_estate_agency',
      tags: ['brand', 'real_estate_agency'],
      status: { site_status: 'active', required_action: '', list: { allow: true, codes: [] } },
    });
    expect(JSON.stringify(diagnosis.account)).not.toMatch(/Ana|ana@/);
    expect(diagnosis.items[0]?.moderationRead).toBe('none');
    expect(diagnosis.packages).toEqual(packs);
    expect(diagnosis.items[1]).toEqual({
      externalId: 'MLA1',
      found: false,
      item: undefined,
      lastModeration: undefined,
      moderationRead: 'none',
      probes: {},
    });
    const item = diagnosis.items[0]?.item;
    expect(item).toMatchObject({
      status: 'closed',
      description_length: 20,
      location: {
        has_address_line: true,
        has_zip_code: false,
        neighborhood: { id: 'TUxBQkxJTjM2ODFa', name: 'Liniers' },
        city: { id: 'TUxBQ0NBUGZlZG1sYQ', name: 'Capital Federal' },
        latitude: -34.64,
        longitude: -58.52,
      },
      geolocation: { latitude: -34.64, longitude: -58.52 },
      sub_status: ['pack_quota_assigned'],
      listing_type_id: 'silver',
      available_quantity: 1,
      initial_quantity: 1,
      permalink: 'https://departamento.mercadolibre.com.ar/MLA-2354398509',
      stop_time: '2026-12-05T18:46:23.235Z',
      contact_shape: {
        hasContact: true,
        hasOtherInfo: false,
        countryCode: '54',
        hasAreaCode: false,
        hasPhone: true,
        countryCode2: '54',
        hasAreaCode2: false,
        hasPhone2: true,
        hasEmail: true,
        hasWebpage: false,
      },
      attributes: [{ id: 'OPERATION', value: 'Venta' }],
      pictures: [{ id: '123-MLA', size: '500x375', maxSize: '1200x900', quality: 'good' }],
    });
    expect(JSON.stringify(item)).not.toMatch(/seller_contact|1144445555|91166000000|ana@|Carhue/);
  });

  it('asks to reconnect on 401 and reports MercadoLibre down on 5xx', async () => {
    const rejected = setup([() => Response.json({}, { status: 401 })]);
    expect(
      unwrapErr(
        await rejected.diagnostics.diagnose({
          portal: 'mercadolibre',
          externalAccountId: '1',
          externalIds: ['MLA1'],
        }),
      ),
    ).toEqual({ type: 'PortalCredentialsMissing' });

    const down = setup([() => Response.json({}, { status: 503 })]);
    expect(
      unwrapErr(
        await down.diagnostics.diagnose({
          portal: 'mercadolibre',
          externalAccountId: '1',
          externalIds: ['MLA2354398509'],
        }),
      ),
    ).toEqual({ type: 'PortalUnavailable' });
  });

  it.each([403, 404, 503])('reports the item state when packages returns %s', async (status) => {
    const { diagnostics } = setup([
      () => Response.json({ ...CLOSED_ITEM, status: 'payment_required', sub_status: [] }),
      ...Array.from({ length: 6 }, () => () => Response.json({}, { status: 404 })),
      ...Array.from({ length: 2 }, () => () => Response.json({}, { status: 403 })),
      () => Response.json({}, { status }),
      () => Response.json({ user_type: 'normal' }),
      ...Array.from({ length: 4 }, () => () => Response.json({}, { status: 404 })),
    ]);

    const diagnosis = unwrap(
      await diagnostics.diagnose({
        portal: 'mercadolibre',
        externalAccountId: '3773207548',
        externalIds: ['MLA2354398509'],
      }),
    );
    expect(diagnosis.items[0]?.item?.status).toBe('payment_required');
    expect(diagnosis.packages).toBeUndefined();
    expect(diagnosis.accountProbes.packages).toEqual({ status });
  });

  it('queries the picture errors and diagnoses the existing cover without writing the item', async () => {
    const body = {
      id: 'image-diagnosis-id',
      diagnostics: [
        { picture_type: 'thumbnail', action: 'diagnostic', detections: [{ name: 'watermark' }] },
      ],
    };
    const { diagnostics, payloads } = setup([
      () => Response.json(CLOSED_ITEM),
      ...Array.from({ length: 6 }, () => () => Response.json({}, { status: 404 })),
      () => Response.json({ errors: [] }),
      () => Response.json(body),
      ...Array.from({ length: 6 }, () => () => Response.json({}, { status: 404 })),
    ]);

    const diagnosis = unwrap(
      await diagnostics.diagnose({
        portal: 'mercadolibre',
        externalAccountId: '3773207548',
        externalIds: [CLOSED_ITEM.id],
      }),
    );
    expect(diagnosis.items[0]?.probes.coverPicture).toEqual({
      pictureId: '123-MLA',
      errors: { status: 200, body: { errors: [] } },
      diagnosis: { status: 200, body },
    });
    expect(payloads.filter(({ method }) => method !== 'GET')).toEqual([
      {
        method: 'POST',
        path: '/moderations/pictures/diagnostic',
        body: {
          picture_id: '123-MLA',
          context: { category_id: 'MLA401686', picture_type: 'thumbnail' },
        },
      },
    ]);
  });

  it('diagnoses secondary photos and searches the owned listing reference without changing items', async () => {
    const noErrors = () => Response.json({ message: "Picture hasn't errors" }, { status: 404 });
    const photoDiagnostic = {
      diagnostics: [{ picture_type: 'other', action: 'empty', detections: [] }],
    };
    const { diagnostics, paths, payloads } = setup([
      () =>
        Response.json({
          ...CLOSED_ITEM,
          seller_custom_field: 'local-123',
          attributes: [...CLOSED_ITEM.attributes, { id: 'SELLER_SKU', value_name: 'seller-789' }],
          pictures: [...CLOSED_ITEM.pictures, { id: '789-MLA' }],
        }),
      ...Array.from({ length: 6 }, () => () => Response.json({}, { status: 404 })),
      noErrors,
      () => Response.json({ diagnostics: [] }),
      noErrors,
      () => Response.json(photoDiagnostic),
      () => Response.json({ results: [CLOSED_ITEM.id], paging: { total: 1 } }),
      () => Response.json({ results: [], paging: { total: 0 } }),
      ...Array.from({ length: 6 }, () => () => Response.json({}, { status: 404 })),
    ]);

    const result = unwrap(
      await diagnostics.diagnose({
        portal: 'mercadolibre',
        externalAccountId: '3773207548',
        externalIds: [CLOSED_ITEM.id],
        includeSecondaryPictures: true,
        includeReferenceMatches: true,
      }),
    );
    expect(result.items[0]?.probes.secondaryPictures).toMatchObject([
      {
        pictureId: '789-MLA',
        position: 2,
        errors: { status: 404 },
        diagnosis: { status: 200, body: photoDiagnostic },
      },
    ]);
    expect(result.items[0]?.probes.referenceMatches).toEqual({
      sku: { status: 200, ids: [CLOSED_ITEM.id], total: 1 },
      sellerSku: { status: 200, ids: [], total: 0 },
    });
    expect(paths).toContain('/users/3773207548/items/search?sku=local-123&limit=50');
    expect(paths).toContain('/users/3773207548/items/search?seller_sku=seller-789&limit=50');
    expect(payloads.filter(({ method }) => method !== 'GET')).toEqual([
      {
        method: 'POST',
        path: '/moderations/pictures/diagnostic',
        body: {
          picture_id: '123-MLA',
          context: { category_id: 'MLA401686', picture_type: 'thumbnail' },
        },
      },
      {
        method: 'POST',
        path: '/moderations/pictures/diagnostic',
        body: {
          picture_id: '789-MLA',
          context: { category_id: 'MLA401686', picture_type: 'other' },
        },
      },
    ]);
  });

  it('tells a moderation it could not read from one that does not exist without probing a foreign listing', async () => {
    const { diagnostics, payloads } = setup([
      () => Response.json(CLOSED_ITEM),
      () => Response.json({}, { status: 403 }),
      () => Response.json({}, { status: 500 }),
      () => Response.json({}, { status: 500 }),
      () => Response.json({}, { status: 500 }),
      () => Response.json({}, { status: 500 }),
      () => Response.json({}, { status: 500 }),
      () => Response.json([]),
      () => Response.json({}, { status: 500 }),
      () => Response.json({}, { status: 500 }),
      () => Response.json({}, { status: 500 }),
      () => Response.json({}, { status: 500 }),
    ]);

    const diagnosis = unwrap(
      await diagnostics.diagnose({
        portal: 'mercadolibre',
        externalAccountId: '1',
        externalIds: ['MLA2354398509'],
        includeSecondaryPictures: true,
        includeReferenceMatches: true,
      }),
    );

    expect(diagnosis.items[0]?.moderationRead).toBe('failed');
    expect(diagnosis.items[0]?.item).toMatchObject({ status: 'closed' });
    expect(diagnosis.items[0]?.item?.description_length).toBeUndefined();
    expect(diagnosis.account).toBeUndefined();
    expect(diagnosis.items[0]?.probes.secondaryPictures).toBeUndefined();
    expect(diagnosis.items[0]?.probes.referenceMatches).toBeUndefined();
    expect(payloads.filter(({ method }) => method !== 'GET')).toEqual([]);
  });
});
