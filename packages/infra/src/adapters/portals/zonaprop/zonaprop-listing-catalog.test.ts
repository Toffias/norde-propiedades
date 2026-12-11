import { unwrap, unwrapErr } from '@norde/core/shared/testing';
import { describe, expect, it } from 'vitest';

import type { InfraLogger } from '../../../shared/logger';

import { ZonapropApi } from './zonaprop-api';
import { ZonapropListingCatalog } from './zonaprop-listing-catalog';

// Respuestas con la forma de `/avisos/online/resumen` y `asociar`, con datos inventados.
const TOKEN = { access_token: 'tok-1234', token_type: 'bearer', expires_in: 3600 }; // gitleaks:allow
const SUMMARY = {
  number: 0,
  size: 2,
  total: 120,
  content: [
    {
      idAvisoNavplat: 50044229,
      codigoAviso: 'PRO3621230',
      idDesarrolloNavplat: null,
      tipoDeAviso: 'AVISO_CLASIFICADO',
      titulo: 'VENTA • MATADEROS • CASA 5 AMBIENTES',
      tipoDePublicacion: 'HOME',
      claveInterna: 'NHO1142594',
      ubicacion: {
        idUbicacion: 'V1-C-1003704',
        ubicacion: 'Mataderos, Capital Federal, Argentina',
      },
    },
    {
      idAvisoNavplat: 50044300,
      codigoAviso: null,
      idDesarrolloNavplat: 3018371426,
      tipoDeAviso: 'UNIDAD',
      titulo: '',
      tipoDePublicacion: null,
      claveInterna: ' ',
      ubicacion: null,
    },
  ],
};

const DEVELOPMENTS = {
  number: 0,
  size: 1,
  total: 12,
  content: [
    {
      desarrollos: [
        {
          idAvisoNavplat: 59677897,
          codigoAviso: 'DEV53838',
          codigoDesarrollo: 'DEV53838',
          titulo: 'Torre en construcción',
          tipoDePublicacion: 'DESARROLLO_SUPER_DESTACADOS',
          claveInterna: 'EMP0001',
          ubicacion: { ubicacion: 'Ciudadela, Tres de Febrero, GBA Oeste, Argentina' },
          unidades: [
            {
              idAvisoNavplat: 59677898,
              codigoAviso: 'DEV53838-EMP0001 AP0001',
              titulo: 'Departamento 2 ambientes',
              claveInterna: null,
            },
            { idAvisoNavplat: 59677899, codigoAviso: 'U-SIN-CODIGO', titulo: null },
          ],
        },
      ],
    },
  ],
};

const LISTING_ID = '01920000-0000-7000-8000-00000000a001';
const UNIT_ID = '01920000-0000-7000-8000-0000000000c1';

function setup(responses: (() => Response | Promise<Response>)[]) {
  const requests: { method: string; url: URL }[] = [];
  const logger: InfraLogger = {
    info: () => undefined,
    warn: () => undefined,
    error: () => undefined,
  };
  const fakeFetch: typeof fetch = (input, init) => {
    requests.push({
      method: init?.method ?? 'GET',
      url: new URL(input instanceof Request ? input.url : input.toString()),
    });
    const next = responses.shift();
    if (!next) throw new Error('Unexpected request');
    return Promise.resolve(next());
  };
  const api = new ZonapropApi({
    config: { baseUrl: 'https://api-zp.sandbox.test', clientId: 'NordeCRM', clientSecret: 'x' },
    logger,
    now: () => Date.parse('2026-10-16T12:00:00Z'),
    userAgent: 'NordeGestion/test',
    fetch: fakeFetch,
  });
  const catalog = new ZonapropListingCatalog({ api, logger });
  const last = () => requests.at(-1);
  return { catalog, last, requests };
}

const json =
  (body: unknown, status = 200) =>
  () =>
    Response.json(body, { status });
const ONLINE = {
  portal: 'zonaprop',
  externalAccountId: '17310373',
  offset: 40,
  limit: 20,
} as const;

describe('ZonapropListingCatalog.online', () => {
  it('reads a page of the online listings, as Zonaprop pages them', async () => {
    const { catalog, last } = setup([json(TOKEN), json(SUMMARY)]);

    const page = unwrap(await catalog.online(ONLINE));

    expect(last()?.url.pathname).toBe('/v1/inmobiliarias/17310373/avisos/online/resumen');
    expect(last()?.url.searchParams.get('pageable.page')).toBe('2');
    expect(last()?.url.searchParams.get('pageable.size')).toBe('20');
    expect(page.total).toBe(120);
    expect(page.items).toEqual([
      {
        remoteId: '50044229',
        code: 'PRO3621230',
        reference: 'NHO1142594',
        title: 'VENTA • MATADEROS • CASA 5 AMBIENTES',
        plan: 'HOME',
        location: 'Mataderos, Capital Federal, Argentina',
        permalink: 'https://www.zonaprop.com.ar/propiedades/clasificado/-50044229.html',
        isDevelopment: false,
        paused: false,
      },
      {
        remoteId: '50044300',
        code: undefined,
        reference: undefined,
        title: 'Aviso 50044300',
        plan: undefined,
        location: undefined,
        permalink: 'https://www.zonaprop.com.ar/propiedades/clasificado/-50044300.html',
        isDevelopment: true,
        paused: false,
      },
    ]);
  });

  it('filters by the listing number', async () => {
    const { catalog, last } = setup([json(TOKEN), json({ total: 0, content: [] })]);
    unwrap(await catalog.online({ ...ONLINE, offset: 0, limit: 1, remoteId: '50044229' }));
    expect(last()?.url.searchParams.get('idAvisoNavplat')).toBe('50044229');
  });

  it('reads no listings (204) as an empty page', async () => {
    const { catalog } = setup([json(TOKEN), () => new Response(null, { status: 204 })]);
    expect(unwrap(await catalog.online(ONLINE))).toEqual({ items: [], total: 0 });
  });

  it('reports a portal that does not answer', async () => {
    const { catalog } = setup([json(TOKEN), () => new Response('down', { status: 503 })]);
    expect(unwrapErr(await catalog.online(ONLINE))).toEqual({ type: 'PortalUnavailable' });
  });
});

describe('ZonapropListingCatalog.onlineByReference', () => {
  const BY_REFERENCE = {
    portal: 'zonaprop',
    externalAccountId: '17310373',
    reference: 'nho1142594',
  } as const;

  it('reads every page and keeps the listings with that internal key', async () => {
    const { catalog, requests } = setup([json(TOKEN), json(SUMMARY), json(SUMMARY), json(SUMMARY)]);

    const found = unwrap(await catalog.onlineByReference(BY_REFERENCE));

    // 120 avisos de a 50: tres páginas.
    expect(requests.slice(1).map((r) => r.url.searchParams.get('pageable.page'))).toEqual([
      '0',
      '1',
      '2',
    ]);
    expect(requests[1]?.url.searchParams.get('pageable.size')).toBe('50');
    expect(found.map((r) => r.remoteId)).toEqual(['50044229', '50044229', '50044229']);
  });

  it('finds none when no listing has the key', async () => {
    const { catalog } = setup([json(TOKEN), json({ total: 1, content: [SUMMARY.content[1]] })]);
    expect(unwrap(await catalog.onlineByReference(BY_REFERENCE))).toEqual([]);
  });

  it('rereads a page Zonaprop cannot build in small ranges and skips only the broken one', async () => {
    const down = () => new Response('down', { status: 503 });
    const one = { total: 30, content: [SUMMARY.content[0]] };
    const { catalog, requests } = setup([json(TOKEN), down, json(one), down, json(one)]);

    const found = unwrap(await catalog.onlineByReference(BY_REFERENCE));

    expect(
      requests
        .slice(1)
        .map((r) => [
          r.url.searchParams.get('pageable.page'),
          r.url.searchParams.get('pageable.size'),
        ]),
    ).toEqual([
      ['0', '50'],
      ['0', '10'],
      ['1', '10'],
      ['2', '10'],
    ]);
    expect(found.map((r) => r.remoteId)).toEqual(['50044229', '50044229']);
  });

  it('reports a portal that does not answer at all', async () => {
    const down = () => new Response('down', { status: 503 });
    const { catalog } = setup([json(TOKEN), down, down, down, down, down, down]);
    expect(unwrapErr(await catalog.onlineByReference(BY_REFERENCE))).toEqual({
      type: 'PortalUnavailable',
    });
  });
});

describe('ZonapropListingCatalog.link', () => {
  const LINK = {
    portal: 'zonaprop',
    externalAccountId: '17310373',
    remoteId: '50044229',
    listingId: LISTING_ID,
  } as const;

  it('associates the listing with the code of the Norde listing', async () => {
    const { catalog, last } = setup([
      json(TOKEN),
      json({ code: 'ok', respuesta: 'El aviso con id 50044229 se asocio.' }),
    ]);

    expect(unwrap(await catalog.link(LINK))).toEqual({
      externalId: '0192000000007000800000000000a001',
      permalink: 'https://www.zonaprop.com.ar/propiedades/clasificado/-50044229.html',
    });
    expect(last()?.method).toBe('PUT');
    expect(last()?.url.pathname).toBe(
      '/v1/inmobiliarias/17310373/avisos/0192000000007000800000000000a001/asociar/50044229',
    );
  });

  it('passes on a rejection', async () => {
    const { catalog } = setup([
      json(TOKEN),
      json({ code: 'error_inesperado', message: 'Access is denied' }),
    ]);
    expect(unwrapErr(await catalog.link(LINK))).toEqual({
      type: 'PortalRejected',
      reason: 'Zonaprop no vinculó el aviso: Access is denied',
    });
  });

  it('explains that linking needs a permission Zonaprop grants (403 no_permission)', async () => {
    const { catalog } = setup([
      json(TOKEN),
      json({ error: 'no_permission', error_description: 'Access is denied' }, 403),
    ]);
    const error = unwrapErr(await catalog.link(LINK));
    expect(error.type).toBe('PortalRejected');
    expect(error.type === 'PortalRejected' && error.reason).toContain('asociar avisos');
  });
});

describe('ZonapropListingCatalog.onlineDevelopments', () => {
  it('reads a page of the online developments with their units', async () => {
    const { catalog, last } = setup([json(TOKEN), json(DEVELOPMENTS)]);

    const page = unwrap(await catalog.onlineDevelopments(ONLINE));

    expect(last()?.url.pathname).toBe('/v1/inmobiliarias/17310373/desarrollos/online/resumen');
    expect(last()?.url.searchParams.get('pageable.page')).toBe('2');
    expect(page).toEqual({
      total: 12,
      items: [
        {
          remoteId: '59677897',
          code: 'DEV53838',
          reference: 'EMP0001',
          title: 'Torre en construcción',
          plan: 'DESARROLLO_SUPER_DESTACADOS',
          location: 'Ciudadela, Tres de Febrero, GBA Oeste, Argentina',
          permalink: 'https://www.zonaprop.com.ar/propiedades/clasificado/-59677897.html',
          units: [
            {
              remoteId: '59677898',
              code: 'DEV53838-EMP0001 AP0001',
              reference: 'AP0001',
              title: 'Departamento 2 ambientes',
            },
            {
              remoteId: '59677899',
              code: 'U-SIN-CODIGO',
              reference: undefined,
              title: 'Unidad 59677899',
            },
          ],
        },
      ],
    });
  });

  it('reads no developments (204) as an empty page', async () => {
    const { catalog } = setup([json(TOKEN), () => new Response(null, { status: 204 })]);
    expect(unwrap(await catalog.onlineDevelopments(ONLINE))).toEqual({ items: [], total: 0 });
  });
});

describe('ZonapropListingCatalog.linkDevelopment', () => {
  const LINK = {
    portal: 'zonaprop',
    externalAccountId: '17310373',
    remoteId: '59677897',
    listingId: LISTING_ID,
    units: [
      { remoteId: '59677898', propertyId: UNIT_ID },
      { remoteId: '59677899', propertyId: '01920000-0000-7000-8000-0000000000c2' },
    ],
  } as const;

  it('associates the development and each unit it can, with the Norde codes', async () => {
    const { catalog, requests } = setup([
      json(TOKEN),
      json({ code: 'ok' }),
      json({ code: 'ok' }),
      json({ code: 'error_inesperado', message: 'No existe' }),
    ]);

    expect(unwrap(await catalog.linkDevelopment(LINK))).toEqual({
      externalId: '0192000000007000800000000000a001',
      permalink: 'https://www.zonaprop.com.ar/propiedades/clasificado/-59677897.html',
      linkedUnits: 1,
    });
    expect(requests.slice(1).map((r) => r.url.pathname)).toEqual([
      '/v1/inmobiliarias/17310373/avisos/0192000000007000800000000000a001/asociar/59677897',
      '/v1/inmobiliarias/17310373/avisos/U019200000000700080000000000000c1/asociar/59677898',
      '/v1/inmobiliarias/17310373/avisos/U019200000000700080000000000000c2/asociar/59677899',
    ]);
  });

  it('does not link the units when the development cannot be linked', async () => {
    const { catalog, requests } = setup([
      json(TOKEN),
      json({ error: 'no_permission', error_description: 'Access is denied' }, 403),
    ]);
    const error = unwrapErr(await catalog.linkDevelopment(LINK));
    expect(error.type === 'PortalRejected' && error.reason).toContain('asociar avisos');
    expect(requests).toHaveLength(2);
  });
});
