import { unwrap, unwrapErr } from '@norde/core/shared/testing';
import { describe, expect, it } from 'vitest';

import type { InfraLogger } from '../../../shared/logger';

import { ConfiguredPortalEnvironments } from '../portal-environments';
import { ZonapropApi, zonapropEnvironment } from './zonaprop-api';
import { ZonapropSupportReader, withoutPersonalData } from './zonaprop-support';

// Respuestas con la forma de la API de Open Navent, con datos inventados.
const TOKEN = { access_token: 'tok-1234', token_type: 'bearer', expires_in: 3600 }; // gitleaks:allow
const AGENCY = '/v1/inmobiliarias/17310373';
const TARGET = {
  url: 'https://appuat.test/api/webhooks/portals/zonaprop',
  headerName: 'x-norde-token',
  headerValue: 'callback-token', // gitleaks:allow
};

interface Sent {
  readonly method: string;
  readonly path: string;
  readonly search: string;
  readonly body: unknown;
}

function setup(
  responses: Record<string, () => Response>,
  configured = true,
  login: () => Response = () => Response.json(TOKEN),
) {
  const sent: Sent[] = [];
  let logins = 0;
  const logger: InfraLogger = {
    info: () => undefined,
    warn: () => undefined,
    error: () => undefined,
  };
  const fakeFetch: typeof fetch = (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    if (url.pathname === '/v1/application/login') {
      logins += 1;
      return Promise.resolve(login());
    }
    const raw = typeof init?.body === 'string' ? init.body : undefined;
    url.searchParams.delete('access_token');
    sent.push({
      method: init?.method ?? 'GET',
      path: url.pathname,
      search: url.search,
      body: raw === undefined ? undefined : (JSON.parse(raw) as unknown),
    });
    const respond = responses[url.pathname];
    if (!respond) return Promise.resolve(new Response(null, { status: 404 }));
    return Promise.resolve(respond());
  };
  const api = new ZonapropApi({
    config: configured
      ? {
          baseUrl: 'https://api-zp-sandbox-open.test',
          clientId: 'NordeCRM',
          clientSecret: 'secret-9876', // gitleaks:allow
        }
      : undefined,
    logger,
    now: () => Date.parse('2026-12-14T12:00:00Z'),
    userAgent: 'NordeGestion/test',
    fetch: (input, init) => fakeFetch(input, init),
  });
  return {
    support: new ZonapropSupportReader({
      api,
      clock: { now: () => new Date('2026-12-14T12:00:00Z') },
    }),
    sent,
    logins: () => logins,
  };
}

describe('ZonapropSupportReader.probeAds', () => {
  it('reads every endpoint of a listing, without contact data, the token or the media lists', async () => {
    const listing = `${AGENCY}/avisos/A1`;
    const { support, sent } = setup({
      [listing]: () =>
        Response.json({
          codigoAviso: 'A1',
          titulo: 'Monoambiente con parrilla',
          descripcion: 'Muy luminoso.',
          localizacion: { nombre: 'Mataderos', idUbicacion: 'V1-C-4' },
          publicador: { nombre: 'Norde', email: 'ventas@norde.test', telefono: '1144445555' },
          multimedia: { imagenes: [{ url: 'a' }, { url: 'b' }], videos: [] },
        }),
      [`${listing}/status`]: () =>
        Response.json({ estado: 'ONLINE', idAvisoNavplat: 60948399, errores: [] }),
      [`${listing}/calidad`]: () => new Response(null, { status: 204 }),
      [`${listing}/discovery`]: () => Response.json({ idnavplat: 60948399 }),
      [`${listing}/performance`]: () =>
        Response.json(
          { error: 'invalid_token', message: 'Token tok-1234 inválido' },
          { status: 500 },
        ),
      [`${listing}/mensajes`]: () =>
        Response.json({
          content: [
            {
              idMensaje: 7,
              fecha: '20261214',
              nombre: 'Ana',
              email: 'ana@example.com',
              telefono: '',
              textoMensaje: 'Hola',
            },
          ],
        }),
    });

    const [ad] = unwrap(
      await support.probeAds({ agencyCode: '17310373', ads: [{ code: 'A1', kind: 'property' }] }),
    );

    expect(sent.map((s) => s.path)).toEqual([
      listing,
      `${listing}/status`,
      `${listing}/calidad`,
      `${listing}/discovery`,
      `${listing}/performance`,
      `${listing}/mensajes`,
    ]);
    expect(sent.at(-1)?.search).toBe('?pageable.size=20');
    expect(ad?.probes).toEqual({
      listing: {
        status: 200,
        body: {
          codigoAviso: 'A1',
          titulo: 'Monoambiente con parrilla',
          descripcion: { length: 13 },
          localizacion: { nombre: 'Mataderos', idUbicacion: 'V1-C-4' },
          publicador: { nombre: 'Norde', email: '[oculto]', telefono: '[oculto]' },
          multimedia: { imagenes: { count: 2 }, videos: { count: 0 } },
        },
      },
      status: { status: 200, body: { estado: 'ONLINE', idAvisoNavplat: 60948399, errores: [] } },
      quality: { status: 204, body: undefined },
      discovery: { status: 200, body: { idnavplat: 60948399 } },
      performance: {
        status: 500,
        body: { error: 'invalid_token', message: 'Token [token] inválido' },
      },
      messages: {
        status: 200,
        body: {
          content: [
            {
              idMensaje: 7,
              fecha: '20261214',
              nombre: '[oculto]',
              email: '[oculto]',
              telefono: '',
              textoMensaje: '[oculto]',
            },
          ],
        },
      },
    });
  });

  it('reads a development and its status', async () => {
    const { support, sent } = setup({
      [`${AGENCY}/desarrollos/D1`]: () => Response.json({ codigoAviso: 'D1', unidades: [] }),
    });

    const [ad] = unwrap(
      await support.probeAds({
        agencyCode: '17310373',
        ads: [{ code: 'D1', kind: 'development' }],
      }),
    );

    expect(sent.map((s) => s.path)).toEqual([
      `${AGENCY}/desarrollos/D1`,
      `${AGENCY}/avisos/D1/status`,
    ]);
    expect(ad?.probes).toEqual({
      development: { status: 200, body: { codigoAviso: 'D1', unidades: [] } },
      status: { status: 404, body: undefined },
    });
  });

  it('keeps an answer that is not JSON as short text', async () => {
    const { support } = setup({
      [`${AGENCY}/avisos/A1`]: () => new Response('<html>Bad gateway</html>', { status: 502 }),
    });
    const [ad] = unwrap(
      await support.probeAds({ agencyCode: '17310373', ads: [{ code: 'A1', kind: 'property' }] }),
    );
    expect(ad?.probes.listing).toEqual({ status: 502, body: { text: '<html>Bad gateway</html>' } });
  });

  it('fails without integrator credentials', async () => {
    const { support } = setup({}, false);
    expect(
      unwrapErr(
        await support.probeAds({ agencyCode: '17310373', ads: [{ code: 'A1', kind: 'property' }] }),
      ),
    ).toEqual({ type: 'PortalCredentialsMissing' });
  });
});

describe('ZonapropSupportReader when the login fails', () => {
  const down = () => new Response('<html>Web server is down</html>', { status: 521 });

  it('returns the login status and body on every probe, after a single login', async () => {
    const { support, sent, logins } = setup({}, true, down);
    const [ad] = unwrap(
      await support.probeAds({ agencyCode: '17310373', ads: [{ code: 'A1', kind: 'property' }] }),
    );
    const failed = {
      status: 521,
      body: { text: '<html>Web server is down</html>' },
      stage: 'login',
    };
    expect(ad?.probes).toEqual({
      listing: failed,
      status: failed,
      quality: failed,
      discovery: failed,
      performance: failed,
      messages: failed,
    });
    expect(logins()).toBe(1);
    expect(sent).toEqual([]);
  });

  it('hides the integrator credentials if the login answer repeats them', async () => {
    const { support } = setup({}, true, () =>
      Response.json(
        { error: 'invalid_client', message: 'client NordeCRM with secret secret-9876' }, // gitleaks:allow
        { status: 401 },
      ),
    );
    const probes = unwrap(await support.probeAccount({ agencyCode: '17310373' }));
    expect(probes.availability).toEqual({
      status: 401,
      body: { error: 'invalid_client', message: 'client [integrador] with secret [secreto]' },
      stage: 'login',
    });
  });

  it('does not say the agency is unlinked when the list could not be read', async () => {
    const { support } = setup({}, true, down);
    const probes = unwrap(await support.probeAccount({ agencyCode: '17310373' }));
    expect(probes.agencies).toEqual({
      status: 521,
      body: { agencyListed: null, response: { text: '<html>Web server is down</html>' } },
      stage: 'login',
    });
  });

  it('says why the test lead was not sent', async () => {
    const { support, sent } = setup({}, true, down);
    const response = unwrap(
      await support.sendTestLead({
        agencyCode: '17310373',
        code: 'A1',
        event: 'CONTACTO',
        target: TARGET,
      }),
    );
    expect(response).toMatchObject({ status: 521, stage: 'login' });
    expect(sent).toEqual([]);
  });

  it('reports a network failure on the login as unreachable', async () => {
    const { support } = setup({}, true, () => {
      throw new TypeError('fetch failed');
    });
    const probes = unwrap(await support.probeAccount({ agencyCode: '17310373' }));
    expect(probes.quality).toEqual({ status: 'unreachable', body: undefined, stage: 'login' });
  });
});

describe('ZonapropSupportReader.probeAccount', () => {
  it('reads credits, quality, reputation, callbacks and whether the agency is still linked', async () => {
    const { support, sent } = setup({
      [`${AGENCY}/disponibilidad`]: () =>
        Response.json({ disponibles: [{ tipoDePublicacion: 'HOME', cantidadDisponible: 3 }] }),
      [`${AGENCY}/reputacion`]: () => Response.json({ puntaje: 4 }),
      '/v1/configuracion/callbacks': () =>
        Response.json({
          url: 'https://appuat.test/api/webhooks/portals/zonaprop',
          authorizationHeaderKey: 'x-norde-token',
          authorizationHeaderValue: 'secret-value',
        }),
      '/v1/inmobiliarias': () =>
        Response.json([{ codigoInmobiliaria: '17310373', nombre: 'Norde', email: 'a@b.test' }]),
    });

    const probes = unwrap(await support.probeAccount({ agencyCode: '17310373' }));

    expect(sent.map((s) => s.path)).toEqual([
      `${AGENCY}/disponibilidad`,
      `${AGENCY}/calidad`,
      `${AGENCY}/reputacion`,
      '/v1/configuracion/callbacks',
      '/v1/inmobiliarias',
      `${AGENCY}/mensajes`,
      '/v2/inmobiliarias/17310373/mensajes',
    ]);
    expect(probes).toEqual({
      availability: {
        status: 200,
        body: { disponibles: [{ tipoDePublicacion: 'HOME', cantidadDisponible: 3 }] },
      },
      quality: { status: 404, body: undefined },
      reputation: { status: 200, body: { puntaje: 4 } },
      callbacks: {
        status: 200,
        body: {
          url: 'https://appuat.test/api/webhooks/portals/zonaprop',
          authorizationHeaderKey: 'x-norde-token',
          authorizationHeaderValue: '[oculto]',
        },
      },
      agencies: {
        status: 200,
        body: {
          agencyListed: true,
          response: [{ codigoInmobiliaria: '17310373', nombre: '[oculto]', email: '[oculto]' }],
        },
      },
      inbox: { status: 404, body: undefined },
      inboxLatest: { status: 404, body: undefined },
    });
  });

  it('reads the contacts as the inbox does, and tells placeholders and invalid data apart', async () => {
    const message = { codigoAviso: 'A1', idContactoAccion: 6, idMensaje: null };
    const { support, sent } = setup({
      [`${AGENCY}/mensajes`]: () =>
        Response.json({
          total: 3,
          content: [
            { ...message, id: 1, nombre: 'ANONYMOUS', email: '–', telefono: '' },
            { ...message, id: 2, nombre: 'Ana', email: 'ana', telefono: '123' },
            { ...message, id: 3, nombre: 'Ana', email: 'ana@example.com', telefono: '1144445555' },
          ],
        }),
    });

    const probes = unwrap(await support.probeAccount({ agencyCode: '17310373' }));

    expect(sent.at(-1)?.search).toBe('?fromDate=20261212&pageable.page=0&pageable.size=100');
    expect(probes.inbox).toEqual({
      status: 200,
      body: {
        total: 3,
        content: [
          {
            ...message,
            id: 1,
            nombre: '[relleno: ANONYMOUS]',
            email: '[relleno: –]',
            telefono: '',
          },
          {
            ...message,
            id: 2,
            nombre: '[oculto]',
            email: '[oculto, no es válido]',
            telefono: '[oculto, no es válido]',
          },
          { ...message, id: 3, nombre: '[oculto]', email: '[oculto]', telefono: '[oculto]' },
        ],
      },
    });
  });

  it('says when the agency is no longer linked to the integration', async () => {
    const { support } = setup({ '/v1/inmobiliarias': () => Response.json([]) });
    const probes = unwrap(await support.probeAccount({ agencyCode: '17310373' }));
    expect(probes.agencies?.body).toEqual({ agencyListed: false, response: [] });
  });

  it('does not say the agency is unlinked when Zonaprop answers the list with an error', async () => {
    const { support } = setup({ '/v1/inmobiliarias': () => Response.json({}, { status: 500 }) });
    const probes = unwrap(await support.probeAccount({ agencyCode: '17310373' }));
    expect(probes.agencies?.body).toEqual({ agencyListed: null, response: {} });
  });
});

describe('ZonapropSupportReader.sendTestLead', () => {
  it('asks the sandbox for the event with made-up contact data', async () => {
    const { support, sent } = setup({
      '/v1/callbacks/generacion/evento': () =>
        Response.json({ contactEmail: 'prueba@example.com', resultado: 'OK' }, { status: 201 }),
    });

    const response = unwrap(
      await support.sendTestLead({
        agencyCode: '17310373',
        code: 'A1',
        event: 'CONTACTO',
        target: TARGET,
      }),
    );

    expect(sent).toEqual([
      {
        method: 'POST',
        path: '/v1/callbacks/generacion/evento',
        search: '',
        body: {
          tipoDeEvento: 'CONTACTO',
          codigoInmobiliaria: '17310373',
          codigoAviso: 'A1',
          contactName: 'Prueba Norde',
          contactEmail: 'prueba@example.com',
          contactPhone: '1100000000',
          contactMessage:
            'Consulta de prueba generada desde el panel de Norde (sandbox), 14/12/26, 09:00:00.',
          configuracionCallback: {
            url: TARGET.url,
            authorizationHeaderKey: 'x-norde-token',
            authorizationHeaderValue: 'callback-token', // gitleaks:allow
            lenguajeCallbackBody: 'ES',
            subscriptions: [
              'EVENTOS_CALLBACK_SUB_CONTACTO',
              'EVENTOS_CALLBACK_SUB_CONTACTO_MENSAJE',
            ],
          },
        },
      },
    ]);
    expect(response).toEqual({
      status: 201,
      body: { contactEmail: '[oculto]', resultado: 'OK' },
    });
  });
});

describe('withoutPersonalData', () => {
  it('keeps blank contact fields, to tell them apart from loaded ones', () => {
    expect(withoutPersonalData({ email: null, telefono: '', celular: '11' })).toEqual({
      email: null,
      telefono: '',
      celular: '[oculto]',
    });
  });
});

describe('withoutPersonalData in the answers of the sandbox', () => {
  it('hides the contact emails of the listing and of the agency users', () => {
    expect(
      withoutPersonalData({
        emailAsesor: 'asesor@example.com',
        emailDeContacto: 'contacto@example.com',
        emailsPorRol: { Usuario: ['usuario@example.com'] },
      }),
    ).toEqual({
      emailAsesor: '[oculto]',
      emailDeContacto: '[oculto]',
      emailsPorRol: '[oculto]',
    });
  });

  it('hides a phone or an email inside a message, and keeps the other numbers', () => {
    expect(
      withoutPersonalData([
        'El numero de telefono 5491100000000 es invalido',
        'Escribir a persona@example.com',
        'La inmobiliaria 17310373 no tiene reputacion',
      ]),
    ).toEqual([
      'El numero de telefono [oculto] es invalido',
      'Escribir a [oculto]',
      'La inmobiliaria 17310373 no tiene reputacion',
    ]);
  });

  it('hides the signature of the photo URLs', () => {
    expect(
      withoutPersonalData({
        urlOrigen: 'https://s3.example.com/a/web-1?X-Amz-Signature=abc&X-Amz-Expires=86400',
        urlNavplat: 'https://cdn.example.com/avisos/1200x1200/2098408008.jpg',
      }),
    ).toEqual({
      urlOrigen: 'https://s3.example.com/a/web-1?[oculto]',
      urlNavplat: 'https://cdn.example.com/avisos/1200x1200/2098408008.jpg',
    });
  });
});

describe('portal environments', () => {
  it('tells the Zonaprop sandbox by its API host', () => {
    expect(zonapropEnvironment('https://api-zp-sandbox-open.navent.com/')).toBe('sandbox');
    expect(zonapropEnvironment('https://api-zp-open.navent.com')).toBe('production');
    const environments = new ConfiguredPortalEnvironments({
      zonapropBaseUrl: 'https://api-zp-sandbox-open.navent.com',
    });
    expect(environments.environmentOf('zonaprop')).toBe('sandbox');
    expect(environments.environmentOf('mercadolibre')).toBe('production');
    expect(
      new ConfiguredPortalEnvironments({ zonapropBaseUrl: undefined }).environmentOf('zonaprop'),
    ).toBe('production');
  });
});
