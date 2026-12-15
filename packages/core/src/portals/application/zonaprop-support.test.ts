import { describe, expect, it } from 'vitest';

import { Actor, parseId } from '../../shared';
import { unwrap, unwrapErr } from '../../shared/testing';
import type { ListingSnapshot } from '../domain/listing';
import { FakePortalEnvironments, FakeZonapropSupport, InMemoryPortalsUnitOfWork } from '../testing';
import { SendZonapropTestLead } from './commands/send-zonaprop-test-lead';
import { DiagnoseZonaprop } from './queries/diagnose-zonaprop';

const ADMIN = Actor.user('admin-1', ['portals:manage']);
const PUBLISHER = Actor.user('agent-1', ['portals:publish', 'portals:read']);
const NOW = new Date('2026-12-14T20:00:00.000Z');
const AGENCY = '17310373';
const TARGET = {
  url: 'https://gestion.norde.test/api/webhooks/portals/zonaprop',
  headerName: 'x-norde-token',
  headerValue: 'callback-token',
};

function listingRow(n: number, overrides: Partial<ListingSnapshot> = {}): ListingSnapshot {
  return {
    id: unwrap(
      parseId<'Listing'>(`01920000-0000-7000-8000-0000000001${String(n).padStart(2, '0')}`),
    ),
    portal: 'zonaprop',
    owner: {
      kind: 'property',
      id: `01920000-0000-7000-8000-0000000002${String(n).padStart(2, '0')}`,
    },
    operation: undefined,
    listingType: 'simple',
    plan: 'HOME',
    status: 'published',
    intent: 'active',
    externalId: `019200000000700080000000000001${String(n).padStart(2, '0')}`,
    permalink: 'https://www.zonaprop.com.ar/propiedades/clasificado/-60948399.html',
    lastError: undefined,
    retryCount: 0,
    lastSyncedAt: undefined,
    publishedAt: undefined,
    contentHash: undefined,
    picturesHash: undefined,
    createdAt: NOW,
    ...overrides,
  };
}

function setup(options: { connected?: boolean; sandbox?: boolean } = {}) {
  const uow = new InMemoryPortalsUnitOfWork();
  if (options.connected ?? true) {
    uow.accounts.rows.set('zonaprop', {
      portal: 'zonaprop',
      isEnabled: true,
      connection: {
        externalAccountId: AGENCY,
        accountName: 'Norde Propiedades',
        connectedAt: NOW,
        connectedBy: 'admin-1',
      },
    });
  }
  const support = new FakeZonapropSupport();
  const environments = new FakePortalEnvironments(
    new Set((options.sandbox ?? true) ? (['zonaprop'] as const) : []),
  );
  const deps = { accounts: uow.accounts, uow, support, environments };
  return {
    uow,
    support,
    diagnose: new DiagnoseZonaprop(deps),
    testLead: new SendZonapropTestLead({ ...deps, target: TARGET }),
    testLeadWithoutTarget: new SendZonapropTestLead({ ...deps, target: undefined }),
  };
}

function addListing(uow: InMemoryPortalsUnitOfWork, row: ListingSnapshot) {
  uow.listings.rows.set(row.id, row);
  return row;
}

describe('DiagnoseZonaprop', () => {
  it('reads the listings by their system id, with how the system keeps them', async () => {
    const { uow, support, diagnose } = setup();
    const row = addListing(uow, listingRow(1));

    const view = unwrap(await diagnose.execute({ listingIds: [row.id, row.id] }, ADMIN));

    expect(support.adReads).toEqual([
      { agencyCode: AGENCY, ads: [{ code: row.externalId, kind: 'property' }] },
    ]);
    expect(view).toMatchObject({
      environment: 'sandbox',
      agencyCode: AGENCY,
      skipped: [],
      account: undefined,
      listings: [
        {
          listingId: row.id,
          code: row.externalId,
          kind: 'property',
          local: { id: row.id, status: 'published', plan: 'HOME' },
          probes: { status: { status: 200, body: { estado: 'ONLINE' } } },
        },
      ],
    });
  });

  it('reads loose listing codes too, such as the ones Tokko published', async () => {
    const { support, diagnose } = setup();

    const view = unwrap(
      await diagnose.execute(
        { codes: [{ code: 'NAP8633936' }, { code: 'D12', kind: 'development' }] },
        ADMIN,
      ),
    );

    expect(support.adReads[0]?.ads).toEqual([
      { code: 'NAP8633936', kind: 'property' },
      { code: 'D12', kind: 'development' },
    ]);
    expect(view.listings.map((l) => [l.code, l.local])).toEqual([
      ['NAP8633936', undefined],
      ['D12', undefined],
    ]);
  });

  it('tells which listings it could not read in Zonaprop and why', async () => {
    const { uow, support, diagnose } = setup();
    const other = addListing(uow, listingRow(1, { portal: 'mercadolibre', externalId: 'MLA1' }));
    const pending = addListing(uow, listingRow(2, { externalId: undefined, status: 'pending' }));
    const missing = listingRow(3).id;

    const view = unwrap(
      await diagnose.execute({ listingIds: [other.id, pending.id, missing] }, ADMIN),
    );

    expect(view.skipped).toEqual([
      { listingId: other.id, reason: 'OtherPortal' },
      { listingId: pending.id, reason: 'NeverSent' },
      { listingId: missing, reason: 'NotFound' },
    ]);
    expect(view.listings).toEqual([]);
    expect(support.adReads).toEqual([]);
  });

  it('reads the account on request', async () => {
    const { support, diagnose } = setup();

    const view = unwrap(await diagnose.execute({ includeAccount: true }, ADMIN));

    expect(support.accountReads).toEqual([AGENCY]);
    expect(view.account).toEqual({
      availability: { status: 200, body: { disponibles: [{ plan: 'HOME', cantidad: 3 }] } },
    });
  });

  it('says when the account works against production', async () => {
    const { diagnose } = setup({ sandbox: false });
    expect(unwrap(await diagnose.execute({ includeAccount: true }, ADMIN)).environment).toBe(
      'production',
    );
  });

  it('needs something to read, and at most five listings', async () => {
    const { diagnose } = setup();
    expect(unwrapErr(await diagnose.execute({}, ADMIN))).toMatchObject({
      type: 'ValidationFailed',
    });
    const codes = Array.from({ length: 6 }, (_, i) => ({ code: `C${String(i)}` }));
    expect(unwrapErr(await diagnose.execute({ codes }, ADMIN))).toMatchObject({
      type: 'ValidationFailed',
    });
  });

  it('needs the Zonaprop account connected', async () => {
    const { diagnose } = setup({ connected: false });
    expect(unwrapErr(await diagnose.execute({ includeAccount: true }, ADMIN))).toEqual({
      type: 'PortalNotConnected',
    });
  });

  it('returns the error when the integrator credentials are missing', async () => {
    const { support, diagnose } = setup();
    support.failWith = { type: 'PortalCredentialsMissing' };
    expect(unwrapErr(await diagnose.execute({ includeAccount: true }, ADMIN))).toEqual({
      type: 'PortalCredentialsMissing',
    });
  });

  it('requires portals:manage', async () => {
    const { support, diagnose } = setup();
    expect(unwrapErr(await diagnose.execute({ includeAccount: true }, PUBLISHER))).toEqual({
      type: 'Forbidden',
    });
    expect(support.accountReads).toEqual([]);
  });
});

describe('SendZonapropTestLead', () => {
  it('asks the sandbox for a test lead on the listing of a publication', async () => {
    const { uow, support, testLead } = setup();
    const row = addListing(uow, listingRow(1));

    const view = unwrap(await testLead.execute({ listingId: row.id }, ADMIN));

    expect(support.testLeads).toEqual([
      { agencyCode: AGENCY, code: row.externalId, event: 'CONTACTO_MENSAJE', target: TARGET },
    ]);
    expect(view).toEqual({
      code: row.externalId,
      event: 'CONTACTO_MENSAJE',
      response: { status: 201, body: { resultado: 'OK' } },
    });
  });

  it('takes a loose listing code and the event', async () => {
    const { support, testLead } = setup();
    unwrap(await testLead.execute({ code: 'NAP8633936', event: 'CONTACTO' }, ADMIN));
    expect(support.testLeads).toEqual([
      { agencyCode: AGENCY, code: 'NAP8633936', event: 'CONTACTO', target: TARGET },
    ]);
  });

  it('refuses to run against production, where the lead would look real', async () => {
    const { support, testLead } = setup({ sandbox: false });
    expect(unwrapErr(await testLead.execute({ code: 'NAP8633936' }, ADMIN))).toEqual({
      type: 'PortalNotSandbox',
    });
    expect(support.testLeads).toEqual([]);
  });

  it('needs the callback token configured on the server', async () => {
    const { support, testLeadWithoutTarget } = setup();
    expect(unwrapErr(await testLeadWithoutTarget.execute({ code: 'A1' }, ADMIN))).toEqual({
      type: 'PortalNotConfigured',
    });
    expect(support.testLeads).toEqual([]);
  });

  it('needs a publication with a listing in Zonaprop', async () => {
    const { uow, testLead } = setup();
    const other = addListing(uow, listingRow(1, { portal: 'mercadolibre', externalId: 'MLA1' }));
    const pending = addListing(uow, listingRow(2, { externalId: undefined }));
    const development = addListing(
      uow,
      listingRow(3, { owner: { kind: 'development', id: listingRow(9).owner.id } }),
    );

    for (const id of [other.id, pending.id, development.id]) {
      expect(unwrapErr(await testLead.execute({ listingId: id }, ADMIN))).toEqual({
        type: 'ListingNotOnZonaprop',
      });
    }
    expect(unwrapErr(await testLead.execute({ listingId: listingRow(4).id }, ADMIN))).toEqual({
      type: 'ListingNotFound',
    });
  });

  it('takes either the publication or the code, not both', async () => {
    const { testLead } = setup();
    expect(
      unwrapErr(await testLead.execute({ listingId: listingRow(1).id, code: 'X1' }, ADMIN)),
    ).toMatchObject({ type: 'ValidationFailed' });
    expect(unwrapErr(await testLead.execute({}, ADMIN))).toMatchObject({
      type: 'ValidationFailed',
    });
  });

  it('needs the Zonaprop account connected', async () => {
    const { testLead } = setup({ connected: false });
    expect(unwrapErr(await testLead.execute({ code: 'X1' }, ADMIN))).toEqual({
      type: 'PortalNotConnected',
    });
  });

  it('requires portals:manage', async () => {
    const { support, testLead } = setup();
    expect(unwrapErr(await testLead.execute({ code: 'X1' }, PUBLISHER))).toEqual({
      type: 'Forbidden',
    });
    expect(support.testLeads).toEqual([]);
  });
});
