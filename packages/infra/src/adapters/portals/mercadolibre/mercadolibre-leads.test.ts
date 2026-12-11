import { err, ok } from '@norde/core/shared';
import { unwrap, unwrapErr } from '@norde/core/shared/testing';
import { describe, expect, it } from 'vitest';

import type { InfraLogger } from '../../../shared/logger';

import { MercadoLibreLeads } from './mercadolibre-leads';

// Respuestas de `/vis/users/{id}/leads/buyers` y `/questions/{id}`, recortadas de la doc de "Leads"
// de la guía de inmuebles. `/items/bulk` lo contesta `items` (por defecto, sin avisos).
const TOKEN = 'APP_USR-test-access-token'; // gitleaks:allow
const SINCE = new Date('2026-10-16T12:00:00Z');
const ACCOUNT = { portal: 'mercadolibre', externalAccountId: '3773207548', since: SINCE } as const;

function buyer(id: number, leads: object[], extra: object = {}) {
  return {
    id,
    item_id: 'MLA1430828018',
    name: 'John Doe',
    email: 'john@example.com',
    phone: '+5491198765432',
    leads,
    ...extra,
  };
}

const QUESTION_LEAD = {
  id: '6b4aebf8-5570-47b8-9224-c1c177621575',
  contact_type: 'question',
  created_at: '2026-10-17T14:15:39Z',
  external_id: '12776297658',
  item_id: 'MLA1430828018',
  status: 'active',
};
const WHATSAPP_LEAD = {
  id: 'b711e264-ec67-480e-90b2-444d8f47d5ed',
  channel: 'whatsapp',
  contact_type: 'whatsapp',
  created_at: '2026-10-17T21:01:47Z',
  external_id: '',
  item_id: 'MLA1430828018',
};

function setup(
  responses: (() => Response)[],
  options: { tokenMissing?: boolean; items?: (ids: string[]) => Response } = {},
) {
  const requests: { path: string; query: URLSearchParams }[] = [];
  const logs: string[] = [];
  const logger: InfraLogger = {
    info: (details) => logs.push(JSON.stringify(details)),
    warn: (details) => logs.push(JSON.stringify(details)),
    error: (details) => logs.push(JSON.stringify(details)),
  };
  const fakeFetch: typeof fetch = (input) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    requests.push({ path: url.pathname, query: url.searchParams });
    if (url.pathname === '/items/bulk') {
      const ids = (url.searchParams.get('ids') ?? '').split(',');
      return Promise.resolve(options.items ? options.items(ids) : Response.json([]));
    }
    const next = responses.shift();
    if (!next) throw new Error(`Unexpected request ${url.pathname}`);
    return Promise.resolve(next());
  };
  const leads = new MercadoLibreLeads({
    tokens: {
      accessToken: () =>
        Promise.resolve(
          options.tokenMissing ? err({ type: 'PortalCredentialsMissing' as const }) : ok(TOKEN),
        ),
    },
    logger,
    fetch: fakeFetch,
  });
  return { leads, requests, logs };
}

describe('MercadoLibreLeads.recent', () => {
  it('flattens the leads of each buyer and reads the text of the questions', async () => {
    const { leads, requests, logs } = setup([
      () =>
        Response.json({
          results: [buyer(2678328, [QUESTION_LEAD, WHATSAPP_LEAD])],
          paging: { offset: 0, limit: 50, total: 1 },
        }),
      () => Response.json({ id: 12776297658, status: 'UNANSWERED', text: '¿Acepta mascotas?' }),
    ]);

    const page = unwrap(await leads.recent({ ...ACCOUNT, offset: 0, limit: 100 }));

    expect(page.total).toBe(1);
    expect(page.items).toEqual([
      {
        externalId: '6b4aebf8-5570-47b8-9224-c1c177621575',
        kind: 'message',
        receivedAt: new Date('2026-10-17T14:15:39Z'),
        name: 'John Doe',
        email: 'john@example.com',
        phone: '+5491198765432',
        message: '¿Acepta mascotas?',
        listingCode: 'MLA1430828018',
        unitPropertyId: undefined,
      },
      expect.objectContaining({
        externalId: 'b711e264-ec67-480e-90b2-444d8f47d5ed',
        kind: 'whatsapp',
        message: undefined,
      }),
    ]);
    expect(requests.map((r) => r.path)).toEqual([
      '/vis/users/3773207548/leads/buyers',
      '/items/bulk',
      '/questions/12776297658',
    ]);
    expect(requests[0]?.query.get('date_from')).toBe('2026-10-16');
    expect(requests[0]?.query.get('limit')).toBe('50');
    expect(requests[2]?.query.get('api_version')).toBe('4');
    expect(logs.join()).not.toContain('john@example.com');
  });

  it('does not read the question of a lead the inbox already has', async () => {
    const { leads, requests } = setup([
      () =>
        Response.json({
          results: [buyer(2678328, [QUESTION_LEAD, WHATSAPP_LEAD])],
          paging: { total: 1 },
        }),
    ]);
    const asked: string[][] = [];

    const page = unwrap(
      await leads.recent({
        ...ACCOUNT,
        offset: 0,
        limit: 100,
        alreadyReceived: (ids) => {
          asked.push([...ids]);
          return Promise.resolve(new Set([QUESTION_LEAD.id]));
        },
      }),
    );

    expect(asked).toEqual([[QUESTION_LEAD.id, WHATSAPP_LEAD.id]]);
    expect(page.items.map((l) => [l.externalId, l.message])).toEqual([
      [QUESTION_LEAD.id, undefined],
      [WHATSAPP_LEAD.id, undefined],
    ]);
    expect(requests.map((r) => r.path)).toEqual([
      '/vis/users/3773207548/leads/buyers',
      '/items/bulk',
    ]);
    expect(requests[1]?.query.get('ids')).toBe(WHATSAPP_LEAD.item_id);
  });

  it('maps the contact types and leaves a banned or deleted question without text', async () => {
    const { leads } = setup([
      () =>
        Response.json({
          results: [
            buyer(1, [
              { ...QUESTION_LEAD, id: 'q-banned', external_id: '1' },
              { ...QUESTION_LEAD, id: 'q-gone', external_id: '2' },
              { ...WHATSAPP_LEAD, id: 'call', contact_type: 'call' },
              { ...WHATSAPP_LEAD, id: 'visit', contact_type: 'visit_request' },
              { ...WHATSAPP_LEAD, id: 'callback', contact_type: 'contact_request' },
              { ...WHATSAPP_LEAD, id: 'quote', contact_type: 'quotation' },
            ]),
          ],
          paging: { total: 1 },
        }),
      () => Response.json({ status: 'BANNED', text: '' }),
      () => Response.json({ message: 'not found' }, { status: 404 }),
    ]);

    const page = unwrap(await leads.recent({ ...ACCOUNT, offset: 0, limit: 100 }));

    expect(page.items.map((l) => [l.externalId, l.kind, l.message])).toEqual([
      ['q-banned', 'message', undefined],
      ['q-gone', 'message', undefined],
      ['call', 'contact_data', undefined],
      ['visit', 'visit', undefined],
      ['callback', 'call_me', undefined],
      ['quote', 'quote', undefined],
    ]);
  });

  it('takes the quoted unit from the variation Norde published', async () => {
    const UNIT = '01920000-0000-7000-8000-0000000000e1';
    const { leads, requests } = setup([
      () =>
        Response.json({
          results: [
            buyer(1, [
              {
                ...WHATSAPP_LEAD,
                id: 'quote-1',
                contact_type: 'quotation',
                external_id: '5992689',
              },
              {
                ...WHATSAPP_LEAD,
                id: 'quote-2',
                contact_type: 'quotation',
                external_id: '5992690',
              },
            ]),
          ],
          paging: { total: 1 },
        }),
      () => Response.json({ id: 5992689, variation: { id: 1, seller_custom_field: UNIT } }),
      () => Response.json({ id: 5992690, variation: { id: 2, seller_custom_field: 'NPH456198' } }),
    ]);

    const page = unwrap(await leads.recent({ ...ACCOUNT, offset: 0, limit: 100 }));

    expect(page.items.map((l) => [l.kind, l.unitPropertyId])).toEqual([
      ['quote', UNIT],
      ['quote', undefined],
    ]);
    expect(requests[2]?.path).toBe('/quotations/5992689');
    expect(requests[2]?.query.get('caller.type')).toBe('seller');
  });

  it('takes the internal key of the listing that another system published', async () => {
    const { leads, requests } = setup(
      [
        () =>
          Response.json({
            results: [
              buyer(1, [WHATSAPP_LEAD]),
              buyer(2, [{ ...WHATSAPP_LEAD, id: 'sku', item_id: 'MLA2' }]),
              buyer(3, [{ ...WHATSAPP_LEAD, id: 'unit', item_id: 'MLA3' }]),
              buyer(4, [{ ...WHATSAPP_LEAD, id: 'none', item_id: 'MLA4' }]),
              buyer(5, [{ ...WHATSAPP_LEAD, id: 'gone', item_id: 'MLA5' }]),
              buyer(6, [{ ...WHATSAPP_LEAD, id: 'again', item_id: 'MLA2' }]),
              buyer(7, [{ ...WHATSAPP_LEAD, id: 'tokko', item_id: 'MLA6' }]),
            ],
            paging: { total: 7 },
          }),
      ],
      {
        items: () =>
          Response.json([
            {
              id: 'MLA1430828018',
              status_code: 200,
              body: { id: 'MLA1430828018', seller_custom_field: ' NPH456198 ' },
            },
            {
              id: 'MLA2',
              status_code: 200,
              body: {
                id: 'MLA2',
                seller_custom_field: null,
                attributes: [{ id: 'SELLER_SKU', value_name: 'NAP7794303' }],
              },
            },
            {
              id: 'MLA3',
              status_code: 200,
              body: { id: 'MLA3', seller_custom_field: 'NBU70377 AP7794303' },
            },
            {
              id: 'MLA4',
              status_code: 200,
              body: { id: 'MLA4', seller_custom_field: '', attributes: [] },
            },
            {
              id: 'MLA6',
              status_code: 200,
              body: {
                id: 'MLA6',
                seller_custom_field: null,
                attributes: [
                  { id: 'SELLER_SKU', value_name: 'OTHER' },
                  { id: 'PROPERTY_CODE', value_name: 'NLA7741733' },
                ],
              },
            },
            { id: 'MLA5', status_code: 404, body: { message: 'not found' } },
          ]),
      },
    );

    const page = unwrap(await leads.recent({ ...ACCOUNT, offset: 0, limit: 100 }));

    expect(page.items.map((l) => [l.externalId, l.listingCode, l.listingReference])).toEqual([
      [WHATSAPP_LEAD.id, 'MLA1430828018', 'NPH456198'],
      ['sku', 'MLA2', 'NAP7794303'],
      ['unit', 'MLA3', 'NBU70377 AP7794303'],
      ['none', 'MLA4', undefined],
      ['gone', 'MLA5', undefined],
      ['again', 'MLA2', 'NAP7794303'],
      ['tokko', 'MLA6', 'NLA7741733'],
    ]);
    const items = requests.filter((r) => r.path === '/items/bulk');
    expect(items).toHaveLength(1);
    expect(items[0]?.query.get('ids')).toBe('MLA1430828018,MLA2,MLA3,MLA4,MLA5,MLA6');
    expect(items[0]?.query.get('attributes')).toBe(
      'body.id,body.seller_custom_field,body.attributes',
    );
  });

  it('asks for the listings 20 at a time and not for leads the inbox already has', async () => {
    const buyers = Array.from({ length: 25 }, (_, i) =>
      buyer(i, [{ ...WHATSAPP_LEAD, id: `w${String(i)}`, item_id: `MLA${String(i)}` }]),
    );
    const { leads, requests } = setup([
      () => Response.json({ results: buyers, paging: { total: 25 } }),
    ]);

    unwrap(
      await leads.recent({
        ...ACCOUNT,
        offset: 0,
        limit: 100,
        alreadyReceived: () => Promise.resolve(new Set(['w0'])),
      }),
    );

    const items = requests.filter((r) => r.path === '/items/bulk').map((r) => r.query.get('ids'));
    expect(items.map((ids) => ids?.split(',').length)).toEqual([20, 4]);
    expect(items.join(',').split(',')).not.toContain('MLA0');
  });

  it('reports MercadoLibre down when the listings cannot be read', async () => {
    const page = { ...ACCOUNT, offset: 0, limit: 100 };
    const buyers = () =>
      Response.json({ results: [buyer(1, [WHATSAPP_LEAD])], paging: { total: 1 } });
    expect(
      unwrapErr(
        await setup([buyers], { items: () => Response.json({}, { status: 500 }) }).leads.recent(
          page,
        ),
      ),
    ).toEqual({ type: 'PortalUnavailable' });
    expect(
      unwrapErr(await setup([buyers], { items: () => Response.json({ x: 1 }) }).leads.recent(page)),
    ).toEqual({ type: 'PortalUnavailable' });
  });

  it('keeps asking when MercadoLibre returns fewer buyers than requested', async () => {
    const { leads, requests } = setup([
      () => Response.json({ results: [buyer(1, [WHATSAPP_LEAD])], paging: { total: 3 } }),
      () =>
        Response.json({
          results: [
            buyer(2, [{ ...WHATSAPP_LEAD, id: 'w2' }]),
            buyer(3, [{ ...WHATSAPP_LEAD, id: 'w3' }]),
          ],
          paging: { total: 3 },
        }),
    ]);

    const page = unwrap(await leads.recent({ ...ACCOUNT, offset: 0, limit: 100 }));

    expect(page.items.map((l) => l.externalId)).toEqual([WHATSAPP_LEAD.id, 'w2', 'w3']);
    expect(
      requests.filter((r) => r.path !== '/items/bulk').map((r) => r.query.get('offset')),
    ).toEqual(['0', '1']);
  });

  it('counts buyers, not contacts, and the buyers that came without contacts', async () => {
    const { leads } = setup([
      () =>
        Response.json({
          results: [
            buyer(1, [
              WHATSAPP_LEAD,
              { ...WHATSAPP_LEAD, id: 'w1b' },
              { ...WHATSAPP_LEAD, id: 'w1c' },
            ]),
            buyer(2, []),
            buyer(3, [], { leads: undefined }),
          ],
          paging: { total: 3 },
        }),
    ]);

    const page = unwrap(await leads.recent({ ...ACCOUNT, offset: 0, limit: 100 }));

    expect(page).toMatchObject({ total: 3, read: 3, skipped: 2 });
    expect(page.items).toHaveLength(3);
  });

  it('reports MercadoLibre down on 5xx or a bad answer, and not configured without credentials', async () => {
    const page = { ...ACCOUNT, offset: 0, limit: 100 };
    expect(
      unwrapErr(await setup([() => Response.json({}, { status: 500 })]).leads.recent(page)),
    ).toEqual({ type: 'PortalUnavailable' });
    expect(
      unwrapErr(await setup([() => Response.json({ results: 'x' })]).leads.recent(page)),
    ).toEqual({ type: 'PortalUnavailable' });
    expect(
      unwrapErr(await setup([() => Response.json({}, { status: 401 })]).leads.recent(page)),
    ).toEqual({ type: 'PortalNotConfigured' });
    const missing = setup([], { tokenMissing: true });
    expect(unwrapErr(await missing.leads.recent(page))).toEqual({ type: 'PortalNotConfigured' });
    expect(missing.requests).toEqual([]);
  });
});
