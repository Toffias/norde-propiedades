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
  date_created: '2026-12-05T18:44:42.848Z',
  stop_time: '2026-12-05T18:46:23.235Z',
  last_updated: '2026-12-05T18:46:23.257Z',
  seller_contact: { contact: 'Ana', phone: '1144445555', email: 'ana@norde.com' },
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
  pictures: [{ id: '123-MLA', url: 'http://x', size: '500x375', max_size: '1200x900' }],
};

function setup(responses: (() => Response)[], options: { tokenMissing?: boolean } = {}) {
  const paths: string[] = [];
  const logs: string[] = [];
  const logger: InfraLogger = {
    info: (details) => logs.push(JSON.stringify(details)),
    warn: (details) => logs.push(JSON.stringify(details)),
    error: (details) => logs.push(JSON.stringify(details)),
  };
  const fakeFetch: typeof fetch = (input) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    paths.push(`${url.pathname}${url.search}`);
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
  return { diagnostics, paths };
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
      '/items/MLA1',
      '/users/3773207548/classifieds_promotion_packs?package_content=ALL',
      '/users/me',
      '/users/3773207548/applications',
      '/communications/notices?limit=20&offset=0',
      '/users/3773207548/classifieds_promotion_packs/silver?categoryId=MLA1459',
    ]);
    expect(diagnosis.items[0]?.probes).toEqual({
      infractions: { status: 200, body: { infractions: [] } },
      availableListingTypes: { status: 403, body: { message: 'forbidden' } },
    });
    expect(diagnosis.accountProbes).toEqual({
      applications: { status: 200, body: [{ id: 1, name: 'Otro CRM' }] },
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
      stop_time: '2026-12-05T18:46:23.235Z',
      attributes: [{ id: 'OPERATION', value: 'Venta' }],
      pictures: [{ id: '123-MLA', size: '500x375', maxSize: '1200x900' }],
    });
    expect(JSON.stringify(item)).not.toMatch(/seller_contact|1144445555|ana@|Carhue/);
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

    const down = setup([
      () => Response.json(CLOSED_ITEM),
      () => Response.json({}, { status: 500 }),
      () => Response.json({}, { status: 500 }),
      () => Response.json({}, { status: 503 }),
    ]);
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

  it('tells a moderation it could not read from one that does not exist', async () => {
    const { diagnostics } = setup([
      () => Response.json(CLOSED_ITEM),
      () => Response.json({}, { status: 403 }),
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
      }),
    );

    expect(diagnosis.items[0]?.moderationRead).toBe('failed');
    expect(diagnosis.items[0]?.item).toMatchObject({ status: 'closed' });
    expect(diagnosis.items[0]?.item?.description_length).toBeUndefined();
    expect(diagnosis.account).toBeUndefined();
  });
});
