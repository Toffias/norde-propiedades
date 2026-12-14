import { describe, expect, it } from 'vitest';

import { Actor, parseId } from '../../shared';
import { FixedClock, unwrap, unwrapErr } from '../../shared/testing';
import type { ListingSnapshot } from '../domain/listing';
import {
  FakePortalAuthorizer,
  FakePortalConnector,
  InMemoryPortalListingCounter,
  InMemoryPortalsUnitOfWork,
  FakePortalEnvironments,
} from '../testing';
import { CloseAccountListings } from './commands/close-account-listings';
import { ConnectPortalAccount } from './commands/connect-portal-account';
import { DisconnectPortalAccount } from './commands/disconnect-portal-account';
import { SetPortalAccountEnabled } from './commands/set-portal-account-enabled';
import { StartPortalConnection } from './commands/start-portal-connection';
import { ListPortalAccounts } from './queries/list-portal-accounts';

const ADMIN = Actor.user('admin-1', ['portals:*']);
const SYNC = Actor.system('portal-sync', ['portals:sync']);
const PUBLISHER = Actor.user('agent-1', ['portals:publish']);
const NOBODY = Actor.user('agent-2', ['properties:read']);
const NOW = '2026-10-05T12:00:00.000Z';

function setup() {
  const uow = new InMemoryPortalsUnitOfWork();
  const authorizer = new FakePortalAuthorizer();
  const clock = new FixedClock(NOW);
  const connector = new FakePortalConnector();
  return {
    uow,
    authorizer,
    connector,
    closeListings: new CloseAccountListings({ uow, connector, clock }),
    start: new StartPortalConnection({ authorizer }),
    connect: new ConnectPortalAccount({ uow, authorizer, clock }),
    disconnect: new DisconnectPortalAccount({ uow, clock }),
    setEnabled: new SetPortalAccountEnabled({ uow }),
    list: new ListPortalAccounts({
      accounts: uow.accounts,
      counter: new InMemoryPortalListingCounter(uow.listings),
      environments: new FakePortalEnvironments(new Set(['zonaprop'])),
    }),
  };
}

const NO_LINKED = { published: 0, paused: 0, error: 0 };

function listingRow(n: number, overrides: Partial<ListingSnapshot>): ListingSnapshot {
  return {
    id: unwrap(
      parseId<'Listing'>(`01920000-0000-7000-8000-0000000001${String(n).padStart(2, '0')}`),
    ),
    portal: 'mercadolibre',
    owner: {
      kind: 'property',
      id: `01920000-0000-7000-8000-0000000002${String(n).padStart(2, '0')}`,
    },
    operation: 'sale',
    listingType: 'simple',
    plan: undefined,
    status: 'published',
    intent: 'active',
    externalId: `MLA${String(n)}`,
    permalink: undefined,
    lastError: undefined,
    retryCount: 0,
    lastSyncedAt: undefined,
    publishedAt: undefined,
    contentHash: undefined,
    picturesHash: undefined,
    createdAt: new Date(NOW),
    ...overrides,
  };
}

const CALLBACK = {
  portal: 'mercadolibre',
  code: 'TG-code',
  state: 'state-1',
  expectedState: 'state-1',
  codeVerifier: 'v'.repeat(43),
} as const;

async function connected(portal: 'mercadolibre' | 'mercadolibre_developments' = 'mercadolibre') {
  const s = setup();
  unwrap(await s.connect.execute({ ...CALLBACK, portal }, ADMIN));
  return s;
}

describe('StartPortalConnection', () => {
  it('returns the URL where the user authorizes Norde', async () => {
    const { start } = setup();
    const request = unwrap(await start.execute({ portal: 'mercadolibre' }, ADMIN));
    expect(request.url).toContain('portal=mercadolibre');
    expect(request.state).toBe('state-1');
  });

  it('fails when the portal app is not configured', async () => {
    const { start, authorizer } = setup();
    authorizer.notConfigured = true;
    expect(unwrapErr(await start.execute({ portal: 'mercadolibre' }, ADMIN))).toEqual({
      type: 'PortalNotConfigured',
    });
  });

  it('requires portals:manage', async () => {
    const { start } = setup();
    expect(unwrapErr(await start.execute({ portal: 'mercadolibre' }, PUBLISHER))).toEqual({
      type: 'Forbidden',
    });
  });

  it('rejects an unknown portal', async () => {
    const { start } = setup();
    expect(unwrapErr(await start.execute({ portal: 'argenprop' as never }, ADMIN)).type).toBe(
      'ValidationFailed',
    );
  });

  it('rejects a portal that is connected by its account code', async () => {
    const { start } = setup();
    expect(unwrapErr(await start.execute({ portal: 'zonaprop' }, ADMIN))).toEqual({
      type: 'WrongConnectionMethod',
    });
  });
});

describe('ConnectPortalAccount', () => {
  it('links the account, stores the credentials and audits it', async () => {
    const { connect, uow, authorizer } = setup();

    const result = unwrap(await connect.execute(CALLBACK, ADMIN));

    expect(result).toEqual({ accountName: 'NORDEPROPIEDADES' });
    expect(authorizer.completed).toEqual([
      { portal: 'mercadolibre', code: 'TG-code', codeVerifier: 'v'.repeat(43) },
    ]);
    expect(uow.accounts.rows.get('mercadolibre')).toEqual({
      portal: 'mercadolibre',
      isEnabled: false,
      connection: {
        externalAccountId: '123456789',
        accountName: 'NORDEPROPIEDADES',
        connectedAt: new Date(NOW),
        connectedBy: 'admin-1',
      },
    });
    expect(uow.credentials.stored.get('mercadolibre')?.refreshToken).toBe('TG-refresh');
    expect(uow.audit.entries).toEqual([
      expect.objectContaining({
        kind: 'action',
        action: 'portal_account.connected',
        entityType: 'portal_account',
        entityId: 'mercadolibre',
        actorId: 'admin-1',
        clientIds: [],
        changes: {
          account: {
            before: null,
            after: { externalAccountId: '123456789', accountName: 'NORDEPROPIEDADES' },
          },
        },
      }),
    ]);
    // Los tokens nunca van a la auditoría.
    expect(JSON.stringify(uow.audit.entries)).not.toContain('APP_USR');
  });

  it('rejects a portal that is connected by its account code', async () => {
    const { connect, authorizer } = setup();
    expect(unwrapErr(await connect.execute({ ...CALLBACK, portal: 'zonaprop' }, ADMIN))).toEqual({
      type: 'WrongConnectionMethod',
    });
    expect(authorizer.completed).toHaveLength(0);
  });

  it('rejects a state that does not match the one saved at the start', async () => {
    const { connect, uow, authorizer } = setup();
    expect(unwrapErr(await connect.execute({ ...CALLBACK, state: 'other' }, ADMIN))).toEqual({
      type: 'InvalidAuthorizationState',
    });
    expect(authorizer.completed).toHaveLength(0);
    expect(uow.accounts.rows.size).toBe(0);
  });

  it('returns the portal error and saves nothing when the code is rejected', async () => {
    const { connect, uow, authorizer } = setup();
    authorizer.failWith = { type: 'PortalAuthorizationRejected', reason: 'invalid_grant' };

    expect(unwrapErr(await connect.execute(CALLBACK, ADMIN))).toEqual({
      type: 'PortalAuthorizationRejected',
      reason: 'invalid_grant',
    });
    expect(uow.credentials.stored.size).toBe(0);
    expect(uow.audit.entries).toHaveLength(0);
  });

  it('rejects the account already connected to the other MercadoLibre account', async () => {
    const { connect, uow } = await connected('mercadolibre');

    expect(
      unwrapErr(await connect.execute({ ...CALLBACK, portal: 'mercadolibre_developments' }, ADMIN)),
    ).toEqual({ type: 'PortalAccountInUse', portal: 'mercadolibre' });
    expect(uow.accounts.rows.has('mercadolibre_developments')).toBe(false);
    expect(uow.credentials.stored.has('mercadolibre_developments')).toBe(false);
  });

  it('audits the previous account when it reconnects another one', async () => {
    const { connect, uow, authorizer } = await connected();
    authorizer.grant = { ...authorizer.grant, externalAccountId: '999', accountName: 'NUEVA' };

    unwrap(await connect.execute(CALLBACK, ADMIN));

    expect(uow.audit.entries.at(-1)?.changes).toEqual({
      account: {
        before: { externalAccountId: '123456789', accountName: 'NORDEPROPIEDADES' },
        after: { externalAccountId: '999', accountName: 'NUEVA' },
      },
    });
  });

  it('does not connect another MercadoLibre user while the listings are live', async () => {
    const { connect, uow, authorizer } = await connected();
    const row = listingRow(1, {});
    uow.listings.rows.set(row.id, row);
    authorizer.grant = { ...authorizer.grant, externalAccountId: '999', accountName: 'NUEVA' };

    expect(unwrapErr(await connect.execute(CALLBACK, ADMIN))).toEqual({
      type: 'PortalAccountChanged',
    });
    expect(uow.accounts.rows.get('mercadolibre')?.connection?.externalAccountId).toBe('123456789');
  });

  it('asks again for the listings that failed for credentials once it reconnects', async () => {
    const { connect, uow } = await connected();
    const reconnect = listingRow(1, {
      status: 'error',
      lastError: 'El portal pide volver a conectar la cuenta (Mi empresa → Portales).',
    });
    const rejected = listingRow(2, { status: 'error', lastError: 'Falta la superficie.' });
    uow.listings.rows.set(reconnect.id, reconnect);
    uow.listings.rows.set(rejected.id, rejected);

    unwrap(await connect.execute(CALLBACK, ADMIN));

    expect(uow.events.published.map((e) => [e.type, e.aggregateId])).toEqual([
      ['portals.listing_sync_requested', reconnect.id],
    ]);
  });

  it('requires portals:manage', async () => {
    const { connect, authorizer } = setup();
    expect(unwrapErr(await connect.execute(CALLBACK, PUBLISHER))).toEqual({ type: 'Forbidden' });
    expect(authorizer.completed).toHaveLength(0);
  });
});

describe('DisconnectPortalAccount', () => {
  it('unlinks the account, deletes the credentials and audits it', async () => {
    const { disconnect, setEnabled, uow } = await connected();
    unwrap(await setEnabled.execute({ portal: 'mercadolibre', enabled: true }, ADMIN));

    unwrap(await disconnect.execute({ portal: 'mercadolibre' }, ADMIN));

    expect(uow.accounts.rows.get('mercadolibre')).toEqual({
      portal: 'mercadolibre',
      // Recuerda que estaba activa: vuelve así si se reconecta la misma cuenta.
      isEnabled: true,
      connection: undefined,
      formerExternalAccountId: '123456789',
    });
    expect(uow.credentials.stored.has('mercadolibre')).toBe(false);
    expect(uow.audit.entries.at(-1)).toMatchObject({
      action: 'portal_account.disconnected',
      entityId: 'mercadolibre',
      changes: {
        account: {
          before: { externalAccountId: '123456789', accountName: 'NORDEPROPIEDADES' },
          after: null,
        },
      },
    });
  });

  it('fails when the account is not connected', async () => {
    const { disconnect, uow } = setup();
    expect(unwrapErr(await disconnect.execute({ portal: 'mercadolibre' }, ADMIN))).toEqual({
      type: 'PortalNotConnected',
    });
    expect(uow.audit.entries).toHaveLength(0);
  });

  it('returns that it disconnected right away', async () => {
    const { disconnect } = await connected();
    expect(unwrap(await disconnect.execute({ portal: 'mercadolibre' }, ADMIN))).toBe(
      'disconnected',
    );
  });

  it('with closeListings keeps the account connected, disables it and asks to close them', async () => {
    const { disconnect, setEnabled, uow } = await connected();
    unwrap(await setEnabled.execute({ portal: 'mercadolibre', enabled: true }, ADMIN));
    const row = listingRow(1, {});
    uow.listings.rows.set(row.id, row);

    const outcome = unwrap(
      await disconnect.execute({ portal: 'mercadolibre', closeListings: true }, ADMIN),
    );

    expect(outcome).toBe('closing_listings');
    const account = uow.accounts.rows.get('mercadolibre');
    expect(account?.isEnabled).toBe(false);
    expect(account?.connection?.externalAccountId).toBe('123456789');
    expect(uow.credentials.stored.has('mercadolibre')).toBe(true);
    // La publicación no se toca hasta que el job cierre el aviso.
    expect(uow.listings.rows.get(row.id)?.status).toBe('published');
    expect(uow.events.published.at(-1)).toMatchObject({
      type: 'portals.account_closing_requested',
      aggregateId: 'mercadolibre',
      payload: { portal: 'mercadolibre' },
    });
    expect(uow.audit.entries.at(-1)).toMatchObject({
      action: 'portal_account.closing_requested',
      actorId: 'admin-1',
      entityId: 'mercadolibre',
      changes: { isEnabled: { before: true, after: false } },
    });
  });

  it('with closeListings fails when the account is not connected', async () => {
    const { disconnect, uow } = setup();
    expect(
      unwrapErr(await disconnect.execute({ portal: 'mercadolibre', closeListings: true }, ADMIN)),
    ).toEqual({ type: 'PortalNotConnected' });
    expect(uow.events.published).toHaveLength(0);
    expect(uow.audit.entries).toHaveLength(0);
  });

  it('requires portals:manage', async () => {
    const { disconnect } = await connected();
    expect(unwrapErr(await disconnect.execute({ portal: 'mercadolibre' }, PUBLISHER))).toEqual({
      type: 'Forbidden',
    });
  });
});

describe('CloseAccountListings', () => {
  async function closing() {
    const s = await connected();
    unwrap(await s.disconnect.execute({ portal: 'mercadolibre', closeListings: true }, ADMIN));
    return s;
  }

  it('closes every live listing of the account on the portal and then disconnects it', async () => {
    const { closeListings, connector, uow } = await closing();
    const published = listingRow(1, {});
    const paused = listingRow(2, { status: 'paused', intent: 'paused' });
    const failed = listingRow(3, { status: 'error', lastError: 'Falta la superficie.' });
    const closed = listingRow(4, { status: 'unpublished', intent: 'closed' });
    const otherAccount = listingRow(5, { portal: 'mercadolibre_developments' });
    for (const row of [published, paused, failed, closed, otherAccount]) {
      uow.listings.rows.set(row.id, row);
    }

    const outcome = unwrap(await closeListings.execute({ portal: 'mercadolibre' }, SYNC));

    expect(outcome).toEqual({ closed: 3, failed: 0, retry: 0, disconnected: true });
    expect(connector.calls).toEqual([
      { method: 'close', externalId: 'MLA1', kind: 'property' },
      { method: 'close', externalId: 'MLA2', kind: 'property' },
      { method: 'close', externalId: 'MLA3', kind: 'property' },
    ]);
    for (const row of [published, paused, failed]) {
      expect(uow.listings.rows.get(row.id)).toMatchObject({
        status: 'unpublished',
        intent: 'closed',
      });
    }
    expect(uow.listings.rows.get(otherAccount.id)?.status).toBe('published');
    expect(uow.accounts.rows.get('mercadolibre')?.connection).toBeUndefined();
    expect(uow.credentials.stored.has('mercadolibre')).toBe(false);
    // Cada baja queda en el historial de la propiedad, y la desconexión, en el de la cuenta.
    expect(uow.audit.entries.filter((e) => e.action === 'property.portal_unpublished')).toEqual([
      expect.objectContaining({
        actorId: 'system:portal-sync',
        entityId: published.owner.id,
        changes: expect.objectContaining({
          [`listings.${published.id}.status`]: { before: 'published', after: 'unpublished' },
        }) as unknown,
      }),
      expect.objectContaining({ entityId: paused.owner.id }),
      expect.objectContaining({ entityId: failed.owner.id }),
    ]);
    expect(uow.audit.entries.at(-1)).toMatchObject({
      action: 'portal_account.disconnected',
      actorId: 'system:portal-sync',
      entityId: 'mercadolibre',
    });
  });

  it('keeps the account connected when the portal rejects closing a listing', async () => {
    const { closeListings, connector, uow } = await closing();
    const ok1 = listingRow(1, {});
    const rejected = listingRow(2, {});
    for (const row of [ok1, rejected]) uow.listings.rows.set(row.id, row);
    connector.closeFailures.set('MLA2', { type: 'PortalRejected', reason: 'Está en revisión.' });

    const outcome = unwrap(await closeListings.execute({ portal: 'mercadolibre' }, SYNC));

    expect(outcome).toEqual({ closed: 1, failed: 1, retry: 0, disconnected: false });
    expect(uow.listings.rows.get(ok1.id)?.status).toBe('unpublished');
    expect(uow.listings.rows.get(rejected.id)).toMatchObject({
      status: 'error',
      lastError: 'Está en revisión.',
    });
    expect(uow.accounts.rows.get('mercadolibre')?.connection).toBeDefined();
    expect(uow.credentials.stored.has('mercadolibre')).toBe(true);
  });

  it('leaves the listing untouched when the portal does not answer, for the job to retry', async () => {
    const { closeListings, connector, uow } = await closing();
    const row = listingRow(1, {});
    uow.listings.rows.set(row.id, row);
    connector.closeFailures.set('MLA1', { type: 'PortalUnavailable' });

    const outcome = unwrap(await closeListings.execute({ portal: 'mercadolibre' }, SYNC));

    expect(outcome).toEqual({ closed: 0, failed: 0, retry: 1, disconnected: false });
    expect(uow.listings.rows.get(row.id)).toEqual(row);
    expect(uow.accounts.rows.get('mercadolibre')?.connection).toBeDefined();

    // El reintento, con el portal de vuelta, termina el trabajo.
    connector.closeFailures.clear();
    expect(unwrap(await closeListings.execute({ portal: 'mercadolibre' }, SYNC))).toEqual({
      closed: 1,
      failed: 0,
      retry: 0,
      disconnected: true,
    });
  });

  it('disconnects an account without live listings', async () => {
    const { closeListings, connector, uow } = await closing();
    expect(unwrap(await closeListings.execute({ portal: 'mercadolibre' }, SYNC))).toEqual({
      closed: 0,
      failed: 0,
      retry: 0,
      disconnected: true,
    });
    expect(connector.calls).toHaveLength(0);
    expect(uow.accounts.rows.get('mercadolibre')?.connection).toBeUndefined();
  });

  it('does nothing when the account is already disconnected', async () => {
    const { closeListings, connector, uow } = setup();
    const row = listingRow(1, {});
    uow.listings.rows.set(row.id, row);
    expect(unwrap(await closeListings.execute({ portal: 'mercadolibre' }, SYNC))).toEqual({
      closed: 0,
      failed: 0,
      retry: 0,
      disconnected: false,
    });
    expect(connector.calls).toHaveLength(0);
  });

  it('requires portals:sync', async () => {
    const { closeListings } = await closing();
    expect(unwrapErr(await closeListings.execute({ portal: 'mercadolibre' }, NOBODY))).toEqual({
      type: 'Forbidden',
    });
  });
});

describe('SetPortalAccountEnabled', () => {
  it('enables a connected account and audits the change', async () => {
    const { setEnabled, uow } = await connected();

    unwrap(await setEnabled.execute({ portal: 'mercadolibre', enabled: true }, ADMIN));

    expect(uow.accounts.rows.get('mercadolibre')?.isEnabled).toBe(true);
    expect(uow.audit.entries.at(-1)).toMatchObject({
      action: 'portal_account.enabled',
      changes: { isEnabled: { before: false, after: true } },
    });
  });

  it('disables an account', async () => {
    const { setEnabled, uow } = await connected();
    unwrap(await setEnabled.execute({ portal: 'mercadolibre', enabled: true }, ADMIN));

    unwrap(await setEnabled.execute({ portal: 'mercadolibre', enabled: false }, ADMIN));

    expect(uow.accounts.rows.get('mercadolibre')?.isEnabled).toBe(false);
    expect(uow.audit.entries.at(-1)?.action).toBe('portal_account.disabled');
  });

  it('does not audit when nothing changes', async () => {
    const { setEnabled, uow } = await connected();
    const before = uow.audit.entries.length;
    unwrap(await setEnabled.execute({ portal: 'mercadolibre', enabled: false }, ADMIN));
    expect(uow.audit.entries).toHaveLength(before);
  });

  it('cannot enable an account that is not connected', async () => {
    const { setEnabled } = setup();
    expect(
      unwrapErr(await setEnabled.execute({ portal: 'mercadolibre', enabled: true }, ADMIN)),
    ).toEqual({ type: 'PortalNotConnected' });
  });

  it('requires portals:manage', async () => {
    const { setEnabled } = await connected();
    expect(
      unwrapErr(await setEnabled.execute({ portal: 'mercadolibre', enabled: true }, PUBLISHER)),
    ).toEqual({ type: 'Forbidden' });
  });
});

describe('ListPortalAccounts', () => {
  it('lists every account of the catalog with its connection', async () => {
    const { list } = await connected();

    expect(unwrap(await list.execute({}, ADMIN))).toEqual({
      canManage: true,
      accounts: [
        {
          portal: 'mercadolibre',
          connection: 'oauth',
          publishes: ['property'],
          paid: true,
          linksExisting: true,
          isEnabled: false,
          isConnected: true,
          needsReconnect: false,
          environment: 'production',
          accountName: 'NORDEPROPIEDADES',
          externalAccountId: '123456789',
          connectedAt: new Date(NOW),
          linked: { property: NO_LINKED, development: NO_LINKED },
        },
        {
          portal: 'mercadolibre_developments',
          connection: 'oauth',
          publishes: ['development'],
          paid: true,
          linksExisting: false,
          isEnabled: false,
          isConnected: false,
          needsReconnect: false,
          environment: 'production',
          accountName: undefined,
          externalAccountId: undefined,
          connectedAt: undefined,
          linked: { property: NO_LINKED, development: NO_LINKED },
        },
        {
          portal: 'zonaprop',
          connection: 'account_code',
          publishes: ['property', 'development'],
          paid: true,
          linksExisting: true,
          isEnabled: false,
          isConnected: false,
          needsReconnect: false,
          environment: 'sandbox',
          accountName: undefined,
          externalAccountId: undefined,
          connectedAt: undefined,
          linked: { property: NO_LINKED, development: NO_LINKED },
        },
      ],
    });
  });

  it('counts the listings linked to each account, by kind and status', async () => {
    const { list, uow } = setup();
    const rows = [
      listingRow(1, {}),
      listingRow(2, {}),
      listingRow(3, { status: 'paused' }),
      listingRow(4, { status: 'error' }),
      // Sin aviso todavía o dado de baja: no está vinculada.
      listingRow(5, { status: 'pending', externalId: undefined }),
      listingRow(6, { status: 'unpublished', intent: 'closed' }),
      listingRow(7, { portal: 'zonaprop', operation: undefined }),
      listingRow(8, {
        portal: 'zonaprop',
        operation: undefined,
        owner: { kind: 'development', id: '01920000-0000-7000-8000-0000000003a1' },
      }),
    ];
    for (const row of rows) uow.listings.rows.set(row.id, row);

    const { accounts } = unwrap(await list.execute({}, ADMIN));
    const linked = Object.fromEntries(accounts.map((a) => [a.portal, a.linked]));
    expect(linked).toEqual({
      mercadolibre: {
        property: { published: 2, paused: 1, error: 1 },
        development: NO_LINKED,
      },
      mercadolibre_developments: { property: NO_LINKED, development: NO_LINKED },
      zonaprop: {
        property: { published: 1, paused: 0, error: 0 },
        development: { published: 1, paused: 0, error: 0 },
      },
    });
  });

  it('lets publishers see the accounts without managing them', async () => {
    const { list } = setup();
    expect(unwrap(await list.execute({}, PUBLISHER)).canManage).toBe(false);
  });

  it('requires a portals permission', async () => {
    const { list } = setup();
    expect(unwrapErr(await list.execute({}, NOBODY))).toEqual({ type: 'Forbidden' });
  });
});
