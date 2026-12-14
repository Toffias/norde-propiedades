import { err, ok } from '@norde/core/shared';
import { unwrap, unwrapErr } from '@norde/core/shared/testing';
import { describe, expect, it } from 'vitest';

import type { InfraLogger } from '../../../shared/logger';

import { MercadoLibreAccountReader } from './mercadolibre-account-reader';

// Respuestas de la API de MercadoLibre, recortadas a lo que se lee (ver la doc de "Gestionar
// paquetes de inmuebles", "Ciclo de vida de las publicaciones" y "Moderaciones con pausado").
const TOKEN = 'APP_USR-test-access-token'; // gitleaks:allow

function item(id: string, status: string, extra: { sub_status?: string[]; tags?: string[] } = {}) {
  return { id, status_code: 200, body: { id, status, sub_status: [], tags: [], ...extra } };
}

const PACKAGES = [
  {
    id: 754985,
    user_id: '3773207548',
    promotion_pack_id: 'MPAB',
    category_id: 'MLA1459',
    description: 'Paquete 15 Básico',
    package_type: 'rotary',
    package_content: 'publications',
    status: 'active',
    date_expires: '2026-11-22T15:34:47.544-04:00',
    remaining_listings: 12,
    used_listings: 3,
    listing_details: [
      {
        listing_type_id: 'silver',
        available_listings: 15,
        used_listings: 3,
        remaining_listings: 12,
      },
    ],
  },
  {
    id: 754986,
    description: 'Destaques Oro Premium',
    package_content: 'upgrades',
    status: 'active',
    date_expires: null,
    listing_details: [
      { listing_type_id: 'gold_premium', available_listings: 5, remaining_listings: 5 },
    ],
  },
  {
    id: 754987,
    description: 'Ilimitado',
    package_content: 'publications',
    status: 'active',
    listing_details: [{ listing_type_id: 'silver', available_listings: null }],
  },
  { id: 1, description: 'Vencido', package_content: 'publications', status: 'finished' },
];

function setup(responses: (() => Response)[], options: { tokenMissing?: boolean } = {}) {
  const requests: { path: string; query: URLSearchParams; auth: string | undefined }[] = [];
  const logs: string[] = [];
  const logger: InfraLogger = {
    info: (details) => logs.push(JSON.stringify(details)),
    warn: (details) => logs.push(JSON.stringify(details)),
    error: (details) => logs.push(JSON.stringify(details)),
  };
  const fakeFetch: typeof fetch = (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    const headers = (init?.headers ?? {}) as Record<string, string>; // RequestInit de prueba: siempre un objeto plano.
    requests.push({ path: url.pathname, query: url.searchParams, auth: headers.Authorization });
    const next = responses.shift();
    if (!next) throw new Error(`Unexpected request ${url.pathname}`);
    return Promise.resolve(next());
  };
  const reader = new MercadoLibreAccountReader({
    tokens: {
      accessToken: () =>
        Promise.resolve(
          options.tokenMissing ? err({ type: 'PortalCredentialsMissing' as const }) : ok(TOKEN),
        ),
    },
    logger,
    fetch: fakeFetch,
  });
  return { reader, requests, logs };
}

describe('MercadoLibreAccountReader.createdState', () => {
  it('confirms only a matching item, with one GET and no moderation calls', async () => {
    const { reader, requests } = setup([
      () => Response.json({ id: 'MLA1', seller_id: 123, status: 'active' }),
      () => Response.json({ id: 'MLA1', seller_id: 123, status: 'under_review' }),
      () => Response.json({ id: 'MLA1', seller_id: 123, status: 'closed' }),
    ]);
    expect(unwrap(await reader.createdState('123', 'MLA1'))?.state).toBe('active');
    expect(unwrap(await reader.createdState('123', 'MLA1'))).toBeUndefined();
    expect(unwrap(await reader.createdState('123', 'MLA1'))?.state).toBe('closed');
    expect(requests.map((r) => r.path)).toEqual(['/items/MLA1', '/items/MLA1', '/items/MLA1']);
  });

  it.each([403, 404, 429, 503])('does not infer a closure or retry on HTTP %i', async (status) => {
    const { reader, requests } = setup([() => Response.json({}, { status })]);
    expect(unwrapErr(await reader.createdState('123', 'MLA1')).type).toBe('PortalUnavailable');
    expect(requests).toHaveLength(1);
  });

  it.each([{ id: 'MLA1', seller_id: 456 }, { id: 'MLA2', seller_id: 123 }, { id: 'MLA1' }])(
    'does not accept another seller or item',
    async (data) => {
      const { reader } = setup([() => Response.json({ ...data, status: 'closed' })]);
      expect(unwrapErr(await reader.createdState('123', 'MLA1')).type).toBe('PortalUnavailable');
    },
  );
});

describe('MercadoLibreAccountReader.states', () => {
  it('maps active, expired, deleted and missing listings', async () => {
    const { reader, requests } = setup([
      () =>
        Response.json([
          { id: 'MLA4', status_code: 404, body: { message: 'Item with id MLA4 not found' } },
          item('MLA1', 'active'),
          item('MLA2', 'closed', { sub_status: ['expired'] }),
          item('MLA3', 'closed', { sub_status: ['deleted'] }),
        ]),
    ]);

    const { states } = unwrap(
      await reader.states('mercadolibre', ['MLA1', 'MLA2', 'MLA3', 'MLA4']),
    );

    expect(Object.fromEntries(states)).toEqual({
      MLA1: { state: 'active', reason: undefined },
      MLA2: { state: 'closed', reason: 'MercadoLibre venció el aviso: terminó su vigencia.' },
      MLA3: { state: 'closed', reason: 'El aviso se borró en MercadoLibre.' },
      MLA4: { state: 'closed', reason: 'El aviso ya no existe en MercadoLibre.' },
    });
    expect(requests[0]?.path).toBe('/items/bulk');
    expect(requests[0]?.query.get('ids')).toBe('MLA1,MLA2,MLA3,MLA4');
    expect(requests[0]?.query.has('attributes')).toBe(false);
    expect(requests[0]?.auth).toBe(`Bearer ${TOKEN}`);
  });

  it('reads the moderation reason of a listing paused or under review by MercadoLibre', async () => {
    const { reader, requests } = setup([
      () =>
        Response.json([
          item('MLA1', 'paused', { tags: ['moderation_penalty'] }),
          item('MLA2', 'under_review', { sub_status: ['forbidden'] }),
        ]),
      () =>
        Response.json([
          {
            name: 'ABANDONED_ITEM_REX_DEN',
            wordings: [
              { type: 'REASON', value: 'Reportada como no disponible.' },
              { type: 'REMEDY', value: 'Reactivala desde el listado.' },
            ],
          },
        ]),
      () => Response.json({ message: 'boom' }, { status: 500 }),
    ]);

    const { states } = unwrap(await reader.states('mercadolibre', ['MLA1', 'MLA2']));

    expect(Object.fromEntries(states)).toEqual({
      MLA1: {
        state: 'paused',
        reason:
          'MercadoLibre pausó el aviso: Reportada como no disponible. Qué hacer: Reactivala desde el listado.',
      },
      MLA2: {
        state: 'paused',
        reason:
          'MercadoLibre está revisando el aviso por moderación. Revisalo en la cuenta de MercadoLibre.',
      },
    });
    expect(requests.map((r) => r.path)).toEqual([
      '/items/bulk',
      '/moderations/last_moderation/MLA1-ITM',
      '/moderations/last_moderation/MLA2-ITM',
    ]);
  });

  it('marks a listing paused from MercadoLibre without moderation, and reports processing and unpaid ones', async () => {
    const { reader } = setup([
      () =>
        Response.json([
          item('MLA1', 'paused'),
          item('MLA2', 'not_yet_active', { sub_status: ['picture_download_pending'] }),
          item('MLA3', 'paused', { sub_status: ['picture_download_pending'] }),
          item('MLA4', 'something_new'),
          item('MLA5', 'payment_required'),
        ]),
    ]);

    const { states } = unwrap(
      await reader.states('mercadolibre', ['MLA1', 'MLA2', 'MLA3', 'MLA4', 'MLA5']),
    );

    expect([...states.keys()]).toEqual(['MLA1', 'MLA2', 'MLA3', 'MLA5']);
    expect(states.get('MLA1')?.state).toBe('paused');
    expect(states.get('MLA2')?.state).toBe('processing');
    expect(states.get('MLA3')?.state).toBe('processing');
    expect(states.get('MLA5')).toEqual({
      state: 'payment_required',
      reason: 'MercadoLibre espera un pago para mostrar el aviso.',
    });
  });

  it('logs why and when MercadoLibre stopped showing a listing, and nothing for active ones', async () => {
    const { reader, logs } = setup([
      () =>
        Response.json([
          item('MLA1', 'active'),
          {
            id: 'MLA2',
            status_code: 200,
            body: {
              id: 'MLA2',
              status: 'closed',
              sub_status: [],
              tags: ['immediate_payment'],
              listing_type_id: 'silver',
              date_created: '2026-12-02T12:31:15.000-03:00',
              last_updated: '2026-12-03T08:10:00.000-03:00',
              stop_time: '2026-12-03T08:10:00.000-03:00',
            },
          },
        ]),
    ]);

    unwrap(await reader.states('mercadolibre', ['MLA1', 'MLA2']));

    expect(logs.map((l) => JSON.parse(l) as unknown)).toEqual([
      {
        portal: 'mercadolibre',
        externalId: 'MLA2',
        status: 'closed',
        subStatus: [],
        tags: ['immediate_payment'],
        listingType: 'silver',
        createdAt: '2026-12-02T12:31:15.000-03:00',
        lastUpdated: '2026-12-03T08:10:00.000-03:00',
        stopTime: '2026-12-03T08:10:00.000-03:00',
      },
    ]);
  });

  it('logs when a single-item check finds the listing active', async () => {
    const { reader, logs } = setup([
      () =>
        Response.json({
          id: 'MLA1',
          status: 'active',
          sub_status: ['pack_quota_assigned'],
          tags: [],
          listing_type_id: 'silver',
          date_created: '2026-12-10T15:00:00.000Z',
          last_updated: '2026-12-10T15:01:20.000Z',
          stop_time: '2027-09-06T04:00:00.000Z',
        }),
    ]);

    unwrap(await reader.states('mercadolibre', ['MLA1']));

    expect(logs.map((l) => JSON.parse(l) as unknown)).toEqual([
      {
        portal: 'mercadolibre',
        externalId: 'MLA1',
        status: 'active',
        subStatus: ['pack_quota_assigned'],
        tags: [],
        listingType: 'silver',
        createdAt: '2026-12-10T15:00:00.000Z',
        lastUpdated: '2026-12-10T15:01:20.000Z',
        stopTime: '2027-09-06T04:00:00.000Z',
      },
    ]);
  });

  it('reads the notified item directly and observes processing followed by a remote closure', async () => {
    const { reader, requests } = setup([
      () =>
        Response.json(item('MLA1', 'not_yet_active', { sub_status: ['pack_quota_pending'] }).body),
      () => Response.json(item('MLA1', 'closed', { sub_status: ['pack_quota_assigned'] }).body),
    ]);
    expect(unwrap(await reader.states('mercadolibre', ['MLA1'])).states.get('MLA1')?.state).toBe(
      'processing',
    );
    expect(unwrap(await reader.states('mercadolibre', ['MLA1'])).states.get('MLA1')?.state).toBe(
      'closed',
    );
    expect(requests.map((r) => r.path)).toEqual(['/items/MLA1', '/items/MLA1']);
  });

  it('treats only an explicit 404 as a missing item, never an unreadable or unrelated response', async () => {
    const { reader } = setup([
      () => new Response(null, { status: 200 }),
      () => Response.json(item('MLA2', 'closed').body),
      () => Response.json({ error: 'forbidden' }, { status: 403 }),
      () => Response.json({ error: 'not_found' }, { status: 404 }),
    ]);
    for (let n = 0; n < 3; n++) {
      expect(unwrapErr(await reader.states('mercadolibre', ['MLA1']))).toEqual({
        type: 'PortalUnavailable',
      });
    }
    expect(unwrap(await reader.states('mercadolibre', ['MLA1'])).states.get('MLA1')).toEqual({
      state: 'closed',
      reason: 'El aviso ya no existe en MercadoLibre.',
    });
  });

  it('does not retry a rejected batch with one request per listing', async () => {
    const batch = setup([() => Response.json({ message: 'forbidden' }, { status: 403 })]);
    expect(unwrapErr(await batch.reader.states('mercadolibre', ['MLA1', 'MLA2']))).toEqual({
      type: 'PortalUnavailable',
    });
    expect(batch.requests).toHaveLength(1);
  });

  it('reports a listing the batch denied inside a 200 as unread, and applies the valid one', async () => {
    const { reader, logs } = setup([
      () =>
        Response.json([
          item('MLA1', 'active'),
          { id: 'MLA2', status_code: 403, body: { message: 'forbidden' } },
        ]),
    ]);

    const read = unwrap(await reader.states('mercadolibre', ['MLA1', 'MLA2']));

    expect(Object.fromEntries(read.states)).toEqual({
      MLA1: { state: 'active', reason: undefined },
    });
    expect(Object.fromEntries(read.unread)).toEqual({ MLA2: 'forbidden' });
    expect(logs.some((line) => line.includes('"cause":"forbidden"'))).toBe(true);
  });

  it('reports a listing the batch left out as unread', async () => {
    const { reader } = setup([() => Response.json([item('MLA1', 'active')])]);

    const read = unwrap(await reader.states('mercadolibre', ['MLA1', 'MLA2']));

    expect([...read.states.keys()]).toEqual(['MLA1']);
    expect(Object.fromEntries(read.unread)).toEqual({ MLA2: 'missing' });
  });

  it('matches an out-of-order batch by ID and tells each unreliable entry apart', async () => {
    const { reader } = setup([
      () =>
        Response.json([
          { id: 'MLA5', status_code: 500, body: { message: 'boom' } },
          { id: 'MLA4', status_code: 200, body: { id: 'MLA9', status: 'active' } },
          { id: 'MLA3', status_code: 200, body: { unexpected: true } },
          { id: 'MLA2', status_code: 404, body: { message: 'not found' } },
          item('MLA1', 'closed', { sub_status: ['expired'] }),
        ]),
    ]);

    const read = unwrap(
      await reader.states('mercadolibre', ['MLA1', 'MLA2', 'MLA3', 'MLA4', 'MLA5']),
    );

    expect(Object.fromEntries(read.states)).toEqual({
      MLA1: { state: 'closed', reason: 'MercadoLibre venció el aviso: terminó su vigencia.' },
      MLA2: { state: 'closed', reason: 'El aviso ya no existe en MercadoLibre.' },
    });
    expect(Object.fromEntries(read.unread)).toEqual({
      MLA3: 'invalid_body',
      MLA4: 'id_mismatch',
      MLA5: 'unexpected_status',
    });
  });

  it('asks for at most 20 listings per request', async () => {
    const ids = Array.from({ length: 21 }, (_, i) => `MLA${(i + 1).toString()}`);
    const { reader, requests } = setup([
      () => Response.json(ids.slice(0, 20).map((id) => item(id, 'active'))),
      () => Response.json([item('MLA21', 'active')]),
    ]);

    expect(unwrap(await reader.states('mercadolibre', ids)).states.size).toBe(21);
    expect(requests.map((r) => r.query.get('ids')?.split(',').length)).toEqual([20, 1]);
  });

  it('asks to reconnect on 401 and reports MercadoLibre down on 5xx or a bad answer', async () => {
    expect(
      unwrapErr(
        await setup([() => Response.json({}, { status: 401 })]).reader.states('mercadolibre', [
          'MLA1',
        ]),
      ),
    ).toEqual({ type: 'PortalCredentialsMissing' });
    expect(
      unwrapErr(
        await setup([() => Response.json({}, { status: 503 })]).reader.states('mercadolibre', [
          'MLA1',
        ]),
      ),
    ).toEqual({ type: 'PortalUnavailable' });
    expect(
      unwrapErr(
        await setup([() => Response.json({ unexpected: true })]).reader.states('mercadolibre', [
          'MLA1',
        ]),
      ),
    ).toEqual({ type: 'PortalUnavailable' });
  });

  it('does not call MercadoLibre without credentials', async () => {
    const { reader, requests } = setup([], { tokenMissing: true });
    expect(unwrapErr(await reader.states('mercadolibre', ['MLA1']))).toEqual({
      type: 'PortalCredentialsMissing',
    });
    expect(requests).toEqual([]);
  });
});

describe('MercadoLibreAccountReader.packages', () => {
  it('reads the active packages of the account with their quota per listing type', async () => {
    const { reader, requests, logs } = setup([() => Response.json(PACKAGES)]);

    const packages = unwrap(
      await reader.packages({ portal: 'mercadolibre', externalAccountId: '3773207548' }),
    );

    expect(packages).toEqual([
      {
        id: '754985',
        name: 'Paquete 15 Básico',
        content: 'publications',
        expiresAt: new Date('2026-11-22T19:34:47.544Z'),
        quotas: [{ tier: 'silver', total: 15, used: 3, remaining: 12 }],
      },
      {
        id: '754986',
        name: 'Destaques Oro Premium',
        content: 'upgrades',
        expiresAt: undefined,
        quotas: [{ tier: 'gold_premium', total: 5, used: 0, remaining: 5 }],
      },
      {
        id: '754987',
        name: 'Ilimitado',
        content: 'publications',
        expiresAt: undefined,
        quotas: [],
      },
    ]);
    expect(requests[0]?.path).toBe('/users/3773207548/classifieds_promotion_packs');
    expect(requests[0]?.query.get('status')).toBe('active');
    expect(logs.join()).not.toContain(TOKEN);
  });

  it('asks to reconnect on 401 and reports MercadoLibre down on 5xx or a bad answer', async () => {
    const account = { portal: 'mercadolibre', externalAccountId: '1' } as const;
    expect(
      unwrapErr(await setup([() => Response.json({}, { status: 401 })]).reader.packages(account)),
    ).toEqual({ type: 'PortalCredentialsMissing' });
    expect(
      unwrapErr(await setup([() => Response.json({}, { status: 500 })]).reader.packages(account)),
    ).toEqual({ type: 'PortalUnavailable' });
    expect(
      unwrapErr(await setup([() => Response.json({ not: 'a list' })]).reader.packages(account)),
    ).toEqual({ type: 'PortalUnavailable' });
  });
});

describe('MercadoLibreAccountReader.stats', () => {
  const INPUT = {
    portal: 'mercadolibre',
    externalId: 'MLA473861358',
    endingAt: new Date('2026-10-18T15:00:00Z'),
    days: 30,
  } as const;

  it('reads the total visits and the visits and contacts of the period', async () => {
    const { reader, requests } = setup([
      () => Response.json({ MLA473861358: 950 }),
      () =>
        Response.json({
          item_id: 'MLA473861358',
          date_from: '2026-09-18T00:00:00Z',
          date_to: '2026-10-18T00:00:00Z',
          total_visits: 120,
          visits_detail: [{ company: 'mercadolibre', quantity: 120 }],
        }),
      () => Response.json({ item_id: 'MLA473861358', total: 3 }),
      () => Response.json({ item_id: 'MLA473861358', total: 5 }),
      () => Response.json({ item_id: 'MLA473861358', total: 8 }),
    ]);

    const stats = unwrap(await reader.stats(INPUT));

    expect(stats).toEqual({
      totalVisits: 950,
      visits: 120,
      questions: 3,
      phoneViews: 5,
      whatsapp: 8,
    });
    expect(requests.map((r) => r.path)).toEqual([
      '/visits/items',
      '/items/visits',
      '/items/MLA473861358/contacts/questions',
      '/items/MLA473861358/contacts/phone_views',
      '/items/MLA473861358/contacts/whatsapp',
    ]);
    expect(requests[1]?.query.get('date_from')).toBe('2026-09-18');
    expect(requests[1]?.query.get('date_to')).toBe('2026-10-18');
    expect(requests[4]?.query.get('date_from')).toBe('2026-09-18');
  });

  it('keeps the stats five minutes instead of asking ML again', async () => {
    const zero = () => Response.json({ total: 0 });
    const { reader, requests } = setup([
      () => Response.json({ MLA473861358: 950 }),
      () => Response.json({ total_visits: 120 }),
      zero,
      zero,
      zero,
      () => Response.json({ MLA473861358: 951 }),
      () => Response.json({ total_visits: 121 }),
      zero,
      zero,
      zero,
    ]);
    const later = (minutes: number) => ({
      ...INPUT,
      endingAt: new Date(INPUT.endingAt.getTime() + minutes * 60_000),
    });

    expect(unwrap(await reader.stats(INPUT)).totalVisits).toBe(950);
    expect(unwrap(await reader.stats(later(4))).totalVisits).toBe(950);
    expect(requests).toHaveLength(5);
    expect(unwrap(await reader.stats(later(6))).totalVisits).toBe(951);
    expect(requests).toHaveLength(10);
  });

  it('counts 0 for a listing ML has no visits for, and takes the visits as a list', async () => {
    const { reader } = setup([
      () => Response.json({}),
      () => Response.json([{ item_id: 'MLA473861358', total_visits: 0 }]),
      () => Response.json({ total: 0 }),
      () => Response.json({ total: 0 }),
      () => Response.json({ total: 0 }),
    ]);
    expect(unwrap(await reader.stats(INPUT))).toMatchObject({ totalVisits: 0, visits: 0 });
  });

  it('shows the metrics ML gives when it denies or garbles the others', async () => {
    const { reader, requests } = setup([
      () => Response.json({ message: 'forbidden' }, { status: 403 }),
      () => Response.json({ total_visits: 'many' }),
      () => Response.json({ total: 3 }),
      () => new Response(null, { status: 503 }),
      () => Response.json({ total: 8 }),
    ]);

    expect(unwrap(await reader.stats(INPUT))).toEqual({
      totalVisits: null,
      visits: null,
      questions: 3,
      phoneViews: null,
      whatsapp: 8,
    });
    expect(requests).toHaveLength(5);
  });

  it('says the listing is of another account when ML denies all of it (#321)', async () => {
    const forbidden = () => Response.json({ message: 'forbidden', status: 403 }, { status: 403 });
    const { reader, requests } = setup(Array.from({ length: 6 }, () => forbidden));
    expect(unwrapErr(await reader.stats(INPUT))).toEqual({ type: 'RemoteListingOfOtherAccount' });
    expect(requests[5]?.path).toBe('/items/MLA473861358');
  });

  it('reports ML not answering and asks to reconnect without credentials', async () => {
    const down = setup(Array.from({ length: 6 }, () => () => new Response(null, { status: 503 })));
    expect(unwrapErr(await down.reader.stats(INPUT))).toEqual({ type: 'PortalUnavailable' });

    const unexpected = setup([
      ...Array.from({ length: 5 }, () => () => Response.json({ MLA473861358: 'many' })),
      () => Response.json({ id: 'MLA473861358', status: 'active' }),
    ]);
    expect(unwrapErr(await unexpected.reader.stats(INPUT))).toEqual({
      type: 'PortalUnavailable',
    });

    const missing = setup([], { tokenMissing: true });
    expect(unwrapErr(await missing.reader.stats(INPUT))).toEqual({
      type: 'PortalCredentialsMissing',
    });
  });
});
