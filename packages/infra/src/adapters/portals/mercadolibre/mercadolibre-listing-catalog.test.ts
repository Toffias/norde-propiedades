import { FakePortalListingCatalog } from '@norde/core/portals/testing';
import { err, ok } from '@norde/core/shared';
import { unwrap, unwrapErr } from '@norde/core/shared/testing';
import { describe, expect, it } from 'vitest';

import type { InfraLogger } from '../../../shared/logger';
import { PortalListingCatalogsByProvider } from '../portal-listing-catalogs';

import { MercadoLibreListingCatalog } from './mercadolibre-listing-catalog';

// Respuestas de `/users/{id}/items/search` y de `/items/bulk`, recortadas. Los avisos son
// inventados, con la forma de los que publica Tokko.
const TOKEN = 'APP_USR-test-access-token'; // gitleaks:allow
const ACCOUNT = { portal: 'mercadolibre', externalAccountId: '3773207548' } as const;

function item(id: string, extra: object = {}) {
  return {
    id,
    status_code: 200,
    body: {
      id,
      title: 'PH 3 ambientes con patio',
      status: 'active',
      seller_id: 3773207548,
      category_id: 'MLA105182',
      listing_type_id: 'gold_premium',
      permalink: `https://inmueble.mercadolibre.com.ar/${id.replace('MLA', 'MLA-')}-venta-ph-_JM`,
      seller_custom_field: 'NPH456198',
      attributes: [{ id: 'OPERATION', value_name: 'Venta' }],
      location: { neighborhood: { name: 'Mataderos' }, city: { name: 'Capital Federal' } },
      ...extra,
    },
  };
}

const NO_PAUSED = () => Response.json({ results: [], paging: { total: 0 } });

function setup(responses: (() => Response)[], options: { tokenMissing?: boolean } = {}) {
  const requests: { path: string; query: URLSearchParams }[] = [];
  const logger: InfraLogger = {
    info: () => undefined,
    warn: () => undefined,
    error: () => undefined,
  };
  const fakeFetch: typeof fetch = (input) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    requests.push({ path: url.pathname, query: url.searchParams });
    const next = responses.shift();
    if (!next) throw new Error(`Unexpected request ${url.pathname}`);
    return Promise.resolve(next());
  };
  const catalog = new MercadoLibreListingCatalog({
    tokens: {
      accessToken: () =>
        Promise.resolve(
          options.tokenMissing ? err({ type: 'PortalCredentialsMissing' as const }) : ok(TOKEN),
        ),
    },
    logger,
    fetch: fakeFetch,
  });
  return { catalog, requests };
}

describe('MercadoLibreListingCatalog.online', () => {
  it('takes the property code Tokko loads in PROPERTY_CODE before the seller field', async () => {
    const { catalog } = setup([
      () => Response.json({ results: ['MLA1'], paging: { total: 1 } }),
      NO_PAUSED,
      () =>
        Response.json([
          item('MLA1', {
            seller_custom_field: null,
            attributes: [{ id: 'PROPERTY_CODE', value_name: ' NLA7741733 ' }],
          }),
        ]),
    ]);

    const page = unwrap(await catalog.online({ ...ACCOUNT, offset: 0, limit: 20 }));

    expect(page.items.map((i) => i.reference)).toEqual(['NLA7741733']);
  });

  it('lists a page of the active items with their operation, type and reference', async () => {
    const { catalog, requests } = setup([
      () => Response.json({ results: ['MLA1', 'MLA2'], paging: { total: 179 } }),
      NO_PAUSED,
      () =>
        Response.json([
          item('MLA1'),
          item('MLA2', {
            listing_type_id: 'silver',
            seller_custom_field: null,
            attributes: [
              { id: 'SELLER_SKU', value_name: 'NBU70377 AP7794303' },
              { id: 'OPERATION', value_name: 'Alquiler' },
            ],
          }),
        ]),
    ]);

    const page = unwrap(await catalog.online({ ...ACCOUNT, offset: 20, limit: 20 }));

    expect(page.total).toBe(179);
    expect(page.items).toEqual([
      {
        remoteId: 'MLA1',
        code: 'MLA1',
        reference: 'NPH456198',
        title: 'PH 3 ambientes con patio',
        operation: 'sale',
        listingType: 'featured',
        plan: 'gold_premium',
        location: 'Mataderos, Capital Federal',
        permalink: 'https://inmueble.mercadolibre.com.ar/MLA-1-venta-ph-_JM',
        isDevelopment: false,
        paused: false,
      },
      expect.objectContaining({
        remoteId: 'MLA2',
        reference: 'AP7794303',
        operation: 'rent',
        listingType: 'simple',
      }),
    ]);
    expect(requests[0]?.path).toBe('/users/3773207548/items/search');
    expect(requests[0]?.query.get('status')).toBe('active');
    expect(requests[0]?.query.get('offset')).toBe('20');
    expect(requests[1]?.query.get('status')).toBe('paused');
    expect(requests[2]?.path).toBe('/items/bulk');
    expect(requests[2]?.query.get('ids')).toBe('MLA1,MLA2');
    expect(requests[2]?.query.has('attributes')).toBe(false);
  });

  it('takes the operation from the category when the item has no OPERATION attribute', async () => {
    const { catalog } = setup([
      () => Response.json({ results: ['MLA3', 'MLA4'], paging: { total: 2 } }),
      NO_PAUSED,
      () =>
        Response.json([
          item('MLA4', { attributes: [], category_id: 'MLA9999' }),
          item('MLA3', { attributes: [], category_id: 'MLA1473' }),
        ]),
    ]);
    const page = unwrap(await catalog.online({ ...ACCOUNT, offset: 0, limit: 2 }));
    expect(page.items.map((r) => r.operation)).toEqual(['rent', undefined]);
  });

  it('lists the paused items after the active ones, across the page boundary', async () => {
    const { catalog, requests } = setup([
      () => Response.json({ results: ['MLA5'], paging: { total: 21 } }),
      () => Response.json({ results: ['MLA6', 'MLA7'], paging: { total: 7 } }),
      () => Response.json([item('MLA5'), item('MLA6', { status: 'paused' }), item('MLA7')]),
    ]);

    const page = unwrap(await catalog.online({ ...ACCOUNT, offset: 20, limit: 3 }));

    expect(page.total).toBe(28);
    expect(page.items.map((i) => [i.remoteId, i.paused])).toEqual([
      ['MLA5', false],
      ['MLA6', true],
      ['MLA7', false],
    ]);
    expect(requests[1]?.query.get('offset')).toBe('0');
    expect(requests[1]?.query.get('limit')).toBe('2');
  });

  it('only counts the paused items when the active ones fill the page', async () => {
    const { catalog, requests } = setup([
      () => Response.json({ results: ['MLA1'], paging: { total: 30 } }),
      () => Response.json({ results: ['MLA9'], paging: { total: 4 } }),
      () => Response.json([item('MLA1')]),
    ]);

    const page = unwrap(await catalog.online({ ...ACCOUNT, offset: 0, limit: 1 }));

    expect(page.total).toBe(34);
    expect(page.items.map((i) => i.remoteId)).toEqual(['MLA1']);
    expect(requests[2]?.query.get('ids')).toBe('MLA1');
  });

  it('scans with scroll_id past the 1000 items MercadoLibre pages with offset', async () => {
    const ids = (from: number, count: number) =>
      Array.from({ length: count }, (_, i) => `MLA${String(from + i)}`);
    const scan = Array.from(
      { length: 11 },
      (_, page) => () =>
        Response.json({
          results: ids(page * 100, 100),
          paging: { total: 1200 },
          scroll_id: `scroll-${String(page)}`,
        }),
    );
    const { catalog, requests } = setup([
      ...scan,
      () => Response.json({ results: [], paging: { total: 0 } }),
      () => Response.json([item('MLA1050'), item('MLA1051')]),
    ]);

    const page = unwrap(await catalog.online({ ...ACCOUNT, offset: 1050, limit: 2 }));

    expect(page.total).toBe(1200);
    expect(page.items.map((i) => i.remoteId)).toEqual(['MLA1050', 'MLA1051']);
    expect(requests[0]?.query.get('search_type')).toBe('scan');
    expect(requests[0]?.query.has('offset')).toBe(false);
    expect(requests[1]?.query.get('scroll_id')).toBe('scroll-0');
    expect(requests[10]?.query.get('scroll_id')).toBe('scroll-9');
    expect(requests[11]?.query.get('status')).toBe('paused');
  });

  it('finds one item only if it is of the account and still active or paused', async () => {
    const own = setup([() => Response.json([item('MLA1', { status: 'paused' })])]);
    expect(
      unwrap(await own.catalog.online({ ...ACCOUNT, offset: 0, limit: 1, remoteId: 'MLA1' })).items,
    ).toHaveLength(1);

    const other = setup([() => Response.json([item('MLA1', { seller_id: 1 })])]);
    expect(
      unwrapErr(await other.catalog.online({ ...ACCOUNT, offset: 0, limit: 1, remoteId: 'MLA1' })),
    ).toEqual({ type: 'RemoteListingOfOtherAccount' });

    // ML no deja leer un aviso de otra cuenta: responde 403 sin `body` (#321).
    const forbidden = setup([
      () =>
        Response.json([
          {
            id: 'MLA4301870564',
            status_code: 403,
            error: { message: 'Access to the requested resource is forbidden' },
          },
        ]),
    ]);
    expect(
      unwrapErr(
        await forbidden.catalog.online({
          ...ACCOUNT,
          offset: 0,
          limit: 1,
          remoteId: 'MLA4301870564',
        }),
      ),
    ).toEqual({ type: 'RemoteListingOfOtherAccount' });

    const closed = setup([() => Response.json([item('MLA1', { status: 'closed' })])]);
    expect(
      unwrap(await closed.catalog.online({ ...ACCOUNT, offset: 0, limit: 1, remoteId: 'MLA1' }))
        .items,
    ).toEqual([]);

    const missing = setup([
      () => Response.json([{ id: 'MLA9', status_code: 404, body: { message: 'not found' } }]),
    ]);
    expect(
      unwrap(await missing.catalog.online({ ...ACCOUNT, offset: 0, limit: 1, remoteId: 'MLA9' }))
        .items,
    ).toEqual([]);
  });

  it('reports MercadoLibre down, and not configured without credentials', async () => {
    const page = { ...ACCOUNT, offset: 0, limit: 20 };
    expect(
      unwrapErr(await setup([() => Response.json({}, { status: 503 })]).catalog.online(page)),
    ).toEqual({ type: 'PortalUnavailable' });
    expect(
      unwrapErr(await setup([() => Response.json({ results: 1 })]).catalog.online(page)),
    ).toEqual({ type: 'PortalUnavailable' });
    expect(unwrapErr(await setup([], { tokenMissing: true }).catalog.online(page))).toEqual({
      type: 'PortalNotConfigured',
    });
  });
});

describe('MercadoLibreListingCatalog.onlineByReference', () => {
  const BY_CODE = { ...ACCOUNT, reference: 'nph1977645' } as const;
  const tokko = (id: string, extra: object = {}) =>
    item(id, {
      seller_custom_field: null,
      attributes: [
        { id: 'OPERATION', value_name: 'Venta' },
        { id: 'PROPERTY_CODE', value_name: 'NPH1977645' },
      ],
      ...extra,
    });

  it('finds the listings Tokko loaded with the code in PROPERTY_CODE and no seller field', async () => {
    const { catalog, requests } = setup([
      () => Response.json({ results: ['MLA1', 'MLA2', 'MLA3'], paging: { total: 3 } }),
      () => Response.json({ results: ['MLA4'], paging: { total: 1 } }),
      () =>
        Response.json([
          tokko('MLA1'),
          item('MLA2'),
          tokko('MLA3', { listing_type_id: 'silver' }),
          tokko('MLA4', { status: 'paused' }),
        ]),
    ]);

    const found = unwrap(await catalog.onlineByReference(BY_CODE));

    expect(found.map((r) => [r.remoteId, r.operation, r.listingType, r.paused])).toEqual([
      ['MLA1', 'sale', 'featured', false],
      ['MLA3', 'sale', 'simple', false],
      ['MLA4', 'sale', 'featured', true],
    ]);
    // Dos búsquedas y un solo multiget: no un pedido por aviso.
    expect(requests.map((r) => r.path)).toEqual([
      '/users/3773207548/items/search',
      '/users/3773207548/items/search',
      '/items/bulk',
    ]);
    expect(requests[0]?.query.get('status')).toBe('active');
    expect(requests[1]?.query.get('status')).toBe('paused');
  });

  it('matches a unit Tokko loaded with the development code in front', async () => {
    const { catalog } = setup([
      () => Response.json({ results: ['MLA1'], paging: { total: 1 } }),
      NO_PAUSED,
      () =>
        Response.json([
          tokko('MLA1', {
            attributes: [{ id: 'PROPERTY_CODE', value_name: 'NBU70377 NPH1977645' }],
          }),
        ]),
    ]);

    expect(unwrap(await catalog.onlineByReference(BY_CODE)).map((r) => r.remoteId)).toEqual([
      'MLA1',
    ]);
  });

  it('recognizes the exact seller field of the previous attempt even without a property code', async () => {
    const { catalog } = setup([
      () => Response.json({ results: ['MLA1', 'MLA2', 'MLA3'], paging: { total: 3 } }),
      NO_PAUSED,
      () =>
        Response.json([
          tokko('MLA1'),
          item('MLA2', { seller_custom_field: 'attempt-id', attributes: [] }),
          tokko('MLA3', { seller_custom_field: 'other-attempt' }),
        ]),
    ]);
    const found = unwrap(
      await catalog.onlineByReference({ ...BY_CODE, retryListingId: 'attempt-id' }),
    );
    expect(found.map((r) => [r.remoteId, r.matchesAttempt])).toEqual([
      ['MLA1', undefined],
      ['MLA2', true],
      ['MLA3', undefined],
    ]);
  });

  it.each(['empty', 'repeated', 'changed total'])(
    'rejects an incomplete %s search page',
    async (mode) => {
      const first = Array.from({ length: 100 }, (_, i) => 'MLA' + String(i + 10));
      const { catalog } = setup([
        () => Response.json({ results: first, paging: { total: 101 } }),
        () =>
          Response.json({
            results: mode === 'empty' ? [] : [mode === 'repeated' ? 'MLA10' : 'MLA200'],
            paging: { total: mode === 'changed total' ? 100 : 101 },
          }),
        NO_PAUSED,
        ...Array.from(
          { length: 5 },
          (_, batch) => () =>
            Response.json(first.slice(batch * 20, batch * 20 + 20).map((id) => item(id))),
        ),
        () => Response.json([item('MLA200')]),
      ]);
      expect(unwrapErr(await catalog.onlineByReference(BY_CODE))).toEqual({
        type: 'PortalUnavailable',
      });
    },
  );

  it('walks every page of the account', async () => {
    const first = Array.from({ length: 100 }, (_, i) => `MLA${String(i + 10)}`);
    const { catalog, requests } = setup([
      () => Response.json({ results: first, paging: { total: 101 } }),
      () => Response.json({ results: ['MLA1'], paging: { total: 101 } }),
      NO_PAUSED,
      ...Array.from(
        { length: 5 },
        (_, batch) => () =>
          Response.json(first.slice(batch * 20, batch * 20 + 20).map((id) => item(id))),
      ),
      () => Response.json([tokko('MLA1')]),
    ]);

    expect(unwrap(await catalog.onlineByReference(BY_CODE)).map((r) => r.remoteId)).toEqual([
      'MLA1',
    ]);
    expect(requests[1]?.query.get('offset')).toBe('100');
  });

  it('skips a listing deleted between the search and the read', async () => {
    const { catalog } = setup([
      () => Response.json({ results: ['MLA1', 'MLA2'], paging: { total: 2 } }),
      NO_PAUSED,
      () => Response.json([{ id: 'MLA1', status_code: 404, body: null }, tokko('MLA2')]),
    ]);

    expect(unwrap(await catalog.onlineByReference(BY_CODE)).map((r) => r.remoteId)).toEqual([
      'MLA2',
    ]);
  });

  it('reports an incomplete read instead of "none" when the multiget leaves one out', async () => {
    const { catalog } = setup([
      () => Response.json({ results: ['MLA1', 'MLA2'], paging: { total: 2 } }),
      NO_PAUSED,
      () => Response.json([item('MLA2')]),
    ]);

    expect(unwrapErr(await catalog.onlineByReference(BY_CODE))).toEqual({
      type: 'PortalUnavailable',
    });
  });

  it('reports an incomplete read when an item answers with an error', async () => {
    const { catalog } = setup([
      () => Response.json({ results: ['MLA1'], paging: { total: 1 } }),
      NO_PAUSED,
      () => Response.json([{ id: 'MLA1', status_code: 500, body: null }]),
    ]);

    expect(unwrapErr(await catalog.onlineByReference(BY_CODE))).toEqual({
      type: 'PortalUnavailable',
    });
  });

  it('reports an incomplete read when the account has more listings than it checks', async () => {
    const { catalog } = setup([
      () => Response.json({ results: ['MLA1'], paging: { total: 1001 } }),
    ]);

    expect(unwrapErr(await catalog.onlineByReference(BY_CODE))).toEqual({
      type: 'PortalUnavailable',
    });
  });

  it('fails when the search does not answer', async () => {
    const { catalog } = setup([() => new Response('oops', { status: 503 })]);

    expect(unwrapErr(await catalog.onlineByReference(BY_CODE))).toEqual({
      type: 'PortalUnavailable',
    });
  });

  it('asks to reconnect without credentials', async () => {
    const { catalog } = setup([], { tokenMissing: true });

    expect(unwrapErr(await catalog.onlineByReference(BY_CODE))).toEqual({
      type: 'PortalNotConfigured',
    });
  });
});

describe('MercadoLibreListingCatalog.link', () => {
  it('keeps the item id as the publication id, without calling MercadoLibre', async () => {
    const { catalog, requests } = setup([]);
    expect(unwrap(await catalog.link({ ...ACCOUNT, remoteId: 'MLA1', listingId: 'l-1' }))).toEqual({
      externalId: 'MLA1',
      permalink: undefined,
    });
    expect(requests).toEqual([]);
  });

  it('does not link developments yet', async () => {
    const { catalog } = setup([]);
    expect(unwrap(await catalog.onlineDevelopments())).toEqual({ items: [], total: 0 });
    expect(unwrapErr(await catalog.linkDevelopment()).type).toBe('PortalRejected');
  });
});

describe('PortalListingCatalogsByProvider', () => {
  it('sends each portal to the catalog of its provider', async () => {
    const mercadolibre = new FakePortalListingCatalog();
    const zonaprop = new FakePortalListingCatalog();
    const catalog = new PortalListingCatalogsByProvider({ mercadolibre, zonaprop });
    const page = { externalAccountId: '1', offset: 0, limit: 10 };

    unwrap(await catalog.online({ ...page, portal: 'mercadolibre' }));
    unwrap(await catalog.onlineDevelopments({ ...page, portal: 'zonaprop' }));

    expect(mercadolibre.pages).toHaveLength(1);
    expect(zonaprop.pages).toHaveLength(1);
  });
});
