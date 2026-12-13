import { describe, expect, it, vi } from 'vitest';

import { Actor, err, ok, parseId, type Result } from '../../shared';
import { FixedClock, unwrap, unwrapErr } from '../../shared/testing';
import { Listing, type RemoteListingState } from '../domain/listing';
import type { PortalUnavailableError } from './ports/portal-authorizer';
import { ObserveCreatedListing } from './commands/observe-created-listing';
import type { PortalId } from '../domain/portal';
import { PortalAccount } from '../domain/portal-account';
import {
  FakePortalListingStateReader,
  FakePortalListingStatsReader,
  FakePortalPackageReader,
  InMemoryPortalsUnitOfWork,
  LISTED_PROPERTY_ID,
} from '../testing';
import { NotifyListingChanged } from './commands/notify-listing-changed';
import { ReconcileListing } from './commands/reconcile-listing';
import { ReconcileListings } from './commands/reconcile-listings';
import { GetListingStats } from './queries/get-listing-stats';
import { GetPortalPackages } from './queries/get-portal-packages';

const NO_UNREAD = { unread: 0, unreadByCause: {}, unreadIds: [] };

const PORTAL_SYNC = Actor.system('portal-sync', ['portals:sync']);
const ADMIN = Actor.user('admin-1', ['portals:manage']);
const AGENT = Actor.user('agent-1', ['portals:publish']);
const VIEWER = Actor.user('agent-2', ['properties:read']);
const NOW = '2026-10-17T06:00:00.000Z';
const EXPIRED = { state: 'closed', reason: 'MercadoLibre venció el aviso.' } as const;

function connect(uow: InMemoryPortalsUnitOfWork, portal: PortalId = 'mercadolibre') {
  const account = PortalAccount.notConnected(portal);
  unwrap(
    account.connect(
      {
        externalAccountId: '3773207548',
        accountName: 'NORDE',
        connectedAt: new Date(NOW),
        connectedBy: 'admin-1',
      },
      [],
      false,
    ),
  );
  uow.accounts.rows.set(portal, account.toSnapshot());
}

/** Una publicación ya creada en el portal como `MLA<n>`. */
function seedPublished(
  uow: InMemoryPortalsUnitOfWork,
  n: number,
  portal: PortalId = 'mercadolibre',
) {
  const id = unwrap(
    parseId<'Listing'>(`01920000-0000-7000-8000-${n.toString().padStart(12, '0')}`),
  );
  const listing = Listing.request({
    id,
    portal,
    owner: { kind: 'property', id: LISTED_PROPERTY_ID },
    operation: n % 2 === 0 ? 'sale' : 'rent',
    listingType: 'simple',
    plan: undefined,
    now: new Date(NOW),
  });
  listing.recordCreated({
    externalId: `MLA${n.toString()}`,
    permalink: undefined,
    contentHash: 'hash',
    now: new Date(NOW),
  });
  listing.pullEvents();
  uow.listings.rows.set(id, listing.toSnapshot());
  return id;
}

function setup() {
  const uow = new InMemoryPortalsUnitOfWork();
  connect(uow);
  const reader = new FakePortalListingStateReader();
  const reconcile = new ReconcileListings({ uow, reader, clock: new FixedClock(NOW) });
  return { uow, reader, reconcile };
}

describe('ObserveCreatedListing', () => {
  function observation() {
    const { uow } = setup();
    const account = uow.accounts.rows.get('mercadolibre');
    if (!account) throw new Error('Missing test account');
    uow.accounts.rows.set('mercadolibre', { ...account, isEnabled: true });
    const listingId = seedPublished(uow, 1);
    const listing = uow.listings.rows.get(listingId);
    if (!listing) throw new Error('Missing test listing');
    const clock = new FixedClock(NOW);
    const input = {
      listingId,
      externalId: 'MLA1',
      externalAccountId: '3773207548',
      createdAt: clock.now(),
      delaySeconds: 120,
    };
    clock.advance(120_000);
    const createdState = vi
      .fn<() => Promise<Result<RemoteListingState | undefined, PortalUnavailableError>>>()
      .mockResolvedValue(ok(EXPIRED));
    const observe = new ObserveCreatedListing({ uow, reader: { createdState }, clock });
    return { uow, clock, listing, input, createdState, observe };
  }

  it('observes activation and closure, keeps evidence and never queues a sync', async () => {
    const { uow, clock, listing, input, createdState, observe } = observation();
    uow.listings.rows.set(listing.id, { ...listing, status: 'processing' });
    createdState.mockResolvedValueOnce(ok({ state: 'active', reason: undefined }));
    expect(unwrap(await observe.execute(input, PORTAL_SYNC))).toBe('changed');
    expect(uow.listings.rows.get(listing.id)?.status).toBe('published');
    clock.advance(180_000);
    expect(unwrap(await observe.execute({ ...input, delaySeconds: 300 }, PORTAL_SYNC))).toBe(
      'changed',
    );
    expect(uow.listings.rows.get(listing.id)).toMatchObject({
      status: 'unpublished',
      intent: 'closed',
      lastError: EXPIRED.reason,
    });
    expect(uow.audit.entries.map((entry) => entry.action)).toEqual([
      'property.portal_published',
      'property.portal_unpublished',
    ]);
    expect(createdState).toHaveBeenCalledTimes(2);
    expect(createdState).toHaveBeenCalledWith(input.externalAccountId, input.externalId);
    expect(uow.events.published).toEqual([]);
  });

  it('retains the prior state on a failed read, with no retry or sync', async () => {
    const { uow, listing, input, createdState, observe } = observation();
    createdState.mockResolvedValueOnce(err({ type: 'PortalUnavailable' }));
    expect(unwrapErr(await observe.execute(input, PORTAL_SYNC))).toEqual({
      type: 'PortalUnavailable',
    });
    expect(uow.listings.rows.get(listing.id)).toEqual(listing);
    expect(createdState).toHaveBeenCalledTimes(1);
    expect(uow.events.published).toEqual([]);
    expect(uow.audit.entries).toEqual([]);
  });

  it('skips a newer webhook closure or replacement while acquiring the lock', async () => {
    for (const next of [
      { status: 'unpublished', intent: 'closed' },
      { externalId: 'MLA2' },
    ] as const) {
      const { uow, listing, input, createdState, observe } = observation();
      uow.listings.holdingLock = () => {
        uow.listings.rows.set(listing.id, { ...listing, ...next });
        return Promise.resolve();
      };
      expect(unwrap(await observe.execute(input, PORTAL_SYNC))).toBe('skipped');
      expect(createdState).not.toHaveBeenCalled();
      expect(uow.events.published).toEqual([]);
    }
  });

  it('does not disturb a pause, an update error, a newer check or a different generation', async () => {
    const { uow, clock, listing, input, createdState, observe } = observation();
    for (const change of [
      { status: 'error', lastError: 'No se pudo actualizar' },
      { status: 'paused' },
      { intent: 'paused' },
      { intent: 'closed' },
      { publishedAt: clock.now() },
      { lastSyncedAt: clock.now() },
    ] as const) {
      const current = { ...listing, ...change };
      uow.listings.rows.set(listing.id, current);
      expect(unwrap(await observe.execute(input, PORTAL_SYNC))).toBe('skipped');
      expect(uow.listings.rows.get(listing.id)).toEqual(current);
    }
    expect(createdState).not.toHaveBeenCalled();
    expect(uow.events.published).toEqual([]);
  });

  it('requires sync permission, a matching connected account and a timely job', async () => {
    const { uow, clock, input, createdState, observe } = observation();
    expect(unwrapErr(await observe.execute(input, VIEWER))).toEqual({ type: 'Forbidden' });
    expect(
      unwrap(await observe.execute({ ...input, externalAccountId: 'other' }, PORTAL_SYNC)),
    ).toBe('skipped');
    expect(unwrap(await observe.execute({ ...input, delaySeconds: 300 }, PORTAL_SYNC))).toBe(
      'skipped',
    );
    clock.advance(61_000);
    expect(unwrap(await observe.execute(input, PORTAL_SYNC))).toBe('skipped');
    clock.advance(119_000);
    uow.accounts.rows.clear();
    expect(unwrap(await observe.execute({ ...input, delaySeconds: 300 }, PORTAL_SYNC))).toBe(
      'skipped',
    );
    expect(createdState).not.toHaveBeenCalled();
  });
});

describe('ReconcileListings', () => {
  it('closes the listings the portal expired and audits it with the reason', async () => {
    const { uow, reader, reconcile } = setup();
    const expired = seedPublished(uow, 1);
    seedPublished(uow, 2);
    reader.remote.set('MLA1', EXPIRED);
    reader.remote.set('MLA2', { state: 'active', reason: undefined });

    const outcome = unwrap(await reconcile.execute({ portal: 'mercadolibre' }, PORTAL_SYNC));

    expect(outcome).toEqual({ checked: 2, changed: 1, retried: 0, ...NO_UNREAD });
    expect(uow.listings.rows.get(expired)).toMatchObject({
      status: 'unpublished',
      intent: 'closed',
      lastError: 'MercadoLibre venció el aviso.',
    });
    expect(uow.audit.entries).toEqual([
      expect.objectContaining({
        action: 'property.portal_unpublished',
        entityId: LISTED_PROPERTY_ID,
        changes: {
          [`listings.${expired}.status`]: { before: 'published', after: 'unpublished' },
          [`listings.${expired}.lastError`]: {
            before: null,
            after: 'MercadoLibre venció el aviso.',
          },
        },
      }),
    ]);
  });

  it('pauses the listings the portal moderated', async () => {
    const { uow, reader, reconcile } = setup();
    const id = seedPublished(uow, 1);
    reader.remote.set('MLA1', { state: 'paused', reason: 'MercadoLibre pausó el aviso.' });

    unwrap(await reconcile.execute({ portal: 'mercadolibre' }, PORTAL_SYNC));

    expect(uow.listings.rows.get(id)).toMatchObject({
      status: 'paused',
      intent: 'active',
      lastError: 'MercadoLibre pausó el aviso.',
    });
    expect(uow.audit.entries[0]?.action).toBe('property.portal_paused');
  });

  it('reads the listings in batches and skips the ones the portal does not report', async () => {
    const { uow, reader, reconcile } = setup();
    for (let n = 1; n <= 51; n += 1) seedPublished(uow, n);
    reader.remote.set('MLA51', EXPIRED);

    const outcome = unwrap(await reconcile.execute({ portal: 'mercadolibre' }, PORTAL_SYNC));

    expect(reader.reads.map((ids) => ids.length)).toEqual([50, 1]);
    expect(outcome).toEqual({ checked: 1, changed: 1, retried: 0, ...NO_UNREAD });
  });

  it('counts the listings the portal did not report reliably, applies the rest and keeps them as they were', async () => {
    const { uow, reader, reconcile } = setup();
    const expired = seedPublished(uow, 1);
    const denied = seedPublished(uow, 2);
    const left = seedPublished(uow, 3);
    reader.remote.set('MLA1', EXPIRED);
    reader.unread.set('MLA2', 'forbidden');
    reader.unread.set('MLA3', 'missing');
    const before = [denied, left].map((id) => uow.listings.rows.get(id));

    const outcome = unwrap(await reconcile.execute({ portal: 'mercadolibre' }, PORTAL_SYNC));

    expect(outcome).toEqual({
      checked: 1,
      changed: 1,
      retried: 0,
      unread: 2,
      unreadByCause: { forbidden: 1, missing: 1 },
      unreadIds: ['MLA2', 'MLA3'],
    });
    expect(uow.listings.rows.get(expired)?.status).toBe('unpublished');
    expect([denied, left].map((id) => uow.listings.rows.get(id))).toEqual(before);
    expect(uow.audit.entries.map((e) => e.action)).toEqual(['property.portal_unpublished']);
    expect(uow.events.published.map((e) => e.type)).not.toContain('portals.listing_sync_requested');
  });

  it('applies a listing on the next run once the portal reports it again', async () => {
    const { uow, reader, reconcile } = setup();
    const id = seedPublished(uow, 1);
    reader.unread.set('MLA1', 'forbidden');
    expect(unwrap(await reconcile.execute({ portal: 'mercadolibre' }, PORTAL_SYNC)).unread).toBe(1);

    reader.unread.clear();
    reader.remote.set('MLA1', EXPIRED);
    const outcome = unwrap(await reconcile.execute({ portal: 'mercadolibre' }, PORTAL_SYNC));

    expect(outcome).toEqual({ checked: 1, changed: 1, retried: 0, ...NO_UNREAD });
    expect(uow.listings.rows.get(id)?.status).toBe('unpublished');
  });

  it('lists at most 20 unread IDs but counts them all', async () => {
    const { uow, reader, reconcile } = setup();
    for (let n = 1; n <= 25; n += 1) {
      seedPublished(uow, n);
      reader.unread.set(`MLA${n.toString()}`, 'missing');
    }

    const outcome = unwrap(await reconcile.execute({ portal: 'mercadolibre' }, PORTAL_SYNC));

    expect(outcome.unread).toBe(25);
    expect(outcome.unreadByCause).toEqual({ missing: 25 });
    expect(outcome.unreadIds).toHaveLength(20);
  });

  it('does not ask the portal for listings that are closed', async () => {
    const { uow, reader, reconcile } = setup();
    const id = seedPublished(uow, 1);
    const snapshot = uow.listings.rows.get(id);
    if (!snapshot) throw new Error('seeded listing missing');
    const listing = Listing.restore(snapshot);
    listing.recordClosed(new Date(NOW));
    uow.listings.rows.set(id, listing.toSnapshot());

    expect(unwrap(await reconcile.execute({ portal: 'mercadolibre' }, PORTAL_SYNC))).toEqual({
      checked: 0,
      changed: 0,
      retried: 0,
      ...NO_UNREAD,
    });
    expect(reader.reads).toEqual([]);
  });

  it('does nothing without a connected account', async () => {
    const { uow, reader, reconcile } = setup();
    uow.accounts.rows.clear();
    seedPublished(uow, 1);

    expect(unwrap(await reconcile.execute({ portal: 'mercadolibre' }, PORTAL_SYNC))).toEqual({
      checked: 0,
      changed: 0,
      retried: 0,
      ...NO_UNREAD,
    });
    expect(reader.reads).toEqual([]);
  });

  it('asks again for the listings the portal did not answer, and only those', async () => {
    const { uow, reader, reconcile } = setup();
    const unavailable = seedPublished(uow, 1);
    const rejected = seedPublished(uow, 2);
    for (const [id, reason] of [
      [unavailable, 'El portal no respondió. Se vuelve a intentar en unos minutos.'],
      [rejected, 'El título tiene datos de contacto.'],
    ] as const) {
      const snapshot = uow.listings.rows.get(id);
      if (!snapshot) throw new Error('seeded listing missing');
      const listing = Listing.restore(snapshot);
      listing.recordFailure(reason, new Date(NOW));
      listing.pullEvents();
      uow.listings.rows.set(id, listing.toSnapshot());
    }

    const outcome = unwrap(await reconcile.execute({ portal: 'mercadolibre' }, PORTAL_SYNC));

    expect(outcome.retried).toBe(1);
    expect(uow.events.published.map((e) => [e.type, e.aggregateId])).toEqual([
      ['portals.listing_sync_requested', unavailable],
    ]);
    expect(reader.reads).toEqual([['MLA1', 'MLA2']]);
  });

  it('pauses a Zonaprop listing the portal put offline and keeps its permalink', async () => {
    const { uow, reader, reconcile } = setup();
    connect(uow, 'zonaprop');
    const id = seedPublished(uow, 2, 'zonaprop');
    const permalink = 'https://www.zonaprop.com.ar/propiedades/clasificado/-50044229.html';
    reader.remote.set('MLA2', {
      state: 'paused',
      reason: 'Zonaprop tiene el aviso offline.',
      permalink,
    });

    expect(unwrap(await reconcile.execute({ portal: 'zonaprop' }, PORTAL_SYNC))).toEqual({
      checked: 1,
      changed: 1,
      retried: 0,
      ...NO_UNREAD,
    });
    expect(uow.listings.rows.get(id)).toMatchObject({
      status: 'paused',
      lastError: 'Zonaprop tiene el aviso offline.',
      permalink,
    });
  });

  it('fails when the portal does not answer, without touching the listings', async () => {
    const { uow, reader, reconcile } = setup();
    const id = seedPublished(uow, 1);
    reader.failWith = { type: 'PortalUnavailable' };

    expect(unwrapErr(await reconcile.execute({ portal: 'mercadolibre' }, PORTAL_SYNC))).toEqual({
      type: 'PortalUnavailable',
    });
    expect(uow.listings.rows.get(id)?.status).toBe('published');
  });

  it('rejects an unknown portal', async () => {
    const { reconcile } = setup();
    expect(
      unwrapErr(await reconcile.execute({ portal: 'argenprop' as never }, PORTAL_SYNC)).type,
    ).toBe('ValidationFailed');
  });

  it('requires portals:sync', async () => {
    const { reconcile } = setup();
    expect(unwrapErr(await reconcile.execute({ portal: 'mercadolibre' }, ADMIN))).toEqual({
      type: 'Forbidden',
    });
  });
});

describe('NotifyListingChanged', () => {
  const NOTICE = { provider: 'mercadolibre', externalAccountId: '3773207548' } as const;

  function notifySetup() {
    const { uow } = setup();
    return { uow, notify: new NotifyListingChanged({ uow, clock: new FixedClock(NOW) }) };
  }

  it('asks to reconcile a live listing of a connected account', async () => {
    const { uow, notify } = notifySetup();
    const id = seedPublished(uow, 7);

    const result = unwrap(await notify.execute({ ...NOTICE, remoteId: 'MLA7' }, PORTAL_SYNC));

    expect(result).toEqual({ portal: 'mercadolibre' });
    expect(uow.events.published).toEqual([
      expect.objectContaining({
        type: 'portals.listing_changed_on_portal',
        aggregateId: id,
        payload: { listingId: id },
      }),
    ]);
  });

  it('ignores items that are not Norde listings or accounts that are not connected', async () => {
    const { uow, notify } = notifySetup();
    seedPublished(uow, 7);

    expect(unwrap(await notify.execute({ ...NOTICE, remoteId: 'MLA8' }, PORTAL_SYNC))).toEqual({
      portal: undefined,
    });
    expect(
      unwrap(
        await notify.execute(
          { ...NOTICE, externalAccountId: '999', remoteId: 'MLA7' },
          PORTAL_SYNC,
        ),
      ),
    ).toEqual({ portal: undefined });
    expect(uow.events.published).toEqual([]);
  });

  it('validates the item ID and requires portals:sync', async () => {
    const { notify } = notifySetup();
    expect(
      unwrapErr(await notify.execute({ ...NOTICE, remoteId: '/items/1' }, PORTAL_SYNC)),
    ).toMatchObject({ type: 'ValidationFailed' });
    expect(unwrapErr(await notify.execute({ ...NOTICE, remoteId: 'MLA7' }, AGENT))).toEqual({
      type: 'Forbidden',
    });
  });
});

describe('ReconcileListing', () => {
  function oneSetup() {
    const { uow, reader } = setup();
    return {
      uow,
      reader,
      reconcile: new ReconcileListing({ uow, reader, clock: new FixedClock(NOW) }),
    };
  }

  it('reflects what the portal did to that listing and audits it', async () => {
    const { uow, reader, reconcile } = oneSetup();
    const id = seedPublished(uow, 3);
    seedPublished(uow, 4);
    reader.remote.set('MLA3', EXPIRED);

    expect(unwrap(await reconcile.execute({ listingId: id }, PORTAL_SYNC))).toBe(true);

    expect(reader.reads).toEqual([['MLA3']]);
    expect(uow.listings.rows.get(id)).toMatchObject({ status: 'unpublished', intent: 'closed' });
    expect(uow.audit.entries[0]?.action).toBe('property.portal_unpublished');
  });

  it('reads the portal after a sync in progress, not before', async () => {
    const { uow, reader, reconcile } = oneSetup();
    const id = seedPublished(uow, 3);
    reader.remote.set('MLA3', { state: 'paused', reason: 'Se pausó desde MercadoLibre.' });
    // Una sincronización que tiene la publicación bloqueada reactiva el aviso.
    uow.listings.holdingLock = () => {
      reader.remote.set('MLA3', { state: 'active', reason: undefined });
      return Promise.resolve();
    };

    expect(unwrap(await reconcile.execute({ listingId: id }, PORTAL_SYNC))).toBe(false);
    expect(uow.listings.rows.get(id)).toMatchObject({ status: 'published', lastError: undefined });
  });

  it('does nothing when the portal reports the same state, or nothing', async () => {
    const { uow, reader, reconcile } = oneSetup();
    const id = seedPublished(uow, 3);
    reader.remote.set('MLA3', { state: 'active', reason: undefined });
    expect(unwrap(await reconcile.execute({ listingId: id }, PORTAL_SYNC))).toBe(false);
    reader.remote.clear();
    expect(unwrap(await reconcile.execute({ listingId: id }, PORTAL_SYNC))).toBe(false);
    expect(
      unwrap(
        await reconcile.execute({ listingId: '01920000-0000-7000-8000-0000000009ff' }, PORTAL_SYNC),
      ),
    ).toBe(false);
    expect(uow.audit.entries).toEqual([]);
  });

  it('reports a portal that does not answer, and requires portals:sync', async () => {
    const { uow, reader, reconcile } = oneSetup();
    const id = seedPublished(uow, 3);
    reader.failWith = { type: 'PortalUnavailable' };
    expect(unwrapErr(await reconcile.execute({ listingId: id }, PORTAL_SYNC))).toEqual({
      type: 'PortalUnavailable',
    });
    expect(unwrapErr(await reconcile.execute({ listingId: id }, AGENT))).toEqual({
      type: 'Forbidden',
    });
  });
});

describe('GetPortalPackages', () => {
  function packagesSetup() {
    const uow = new InMemoryPortalsUnitOfWork();
    connect(uow);
    const reader = new FakePortalPackageReader();
    return { uow, reader, get: new GetPortalPackages({ accounts: uow.accounts, reader }) };
  }

  it('reads the active packages of the connected account', async () => {
    const { reader, get } = packagesSetup();

    const packages = unwrap(await get.execute({ portal: 'mercadolibre' }, AGENT));

    expect(packages).toEqual([
      {
        id: '754985',
        name: 'Paquete 15 Básico',
        content: 'publications',
        expiresAt: new Date('2026-11-22T18:34:47.544Z'),
        quotas: [{ tier: 'silver', total: 15, used: 3, remaining: 12 }],
      },
    ]);
    expect(reader.reads).toEqual([{ portal: 'mercadolibre', externalAccountId: '3773207548' }]);
    expect(unwrap(await get.execute({ portal: 'mercadolibre' }, ADMIN))).toHaveLength(1);
  });

  it('fails without a connected account', async () => {
    const { get } = packagesSetup();
    expect(unwrapErr(await get.execute({ portal: 'mercadolibre_developments' }, ADMIN))).toEqual({
      type: 'PortalNotConnected',
    });
  });

  it('passes on the portal errors', async () => {
    const { reader, get } = packagesSetup();
    reader.failWith = { type: 'PortalCredentialsMissing' };
    expect(unwrapErr(await get.execute({ portal: 'mercadolibre' }, ADMIN))).toEqual({
      type: 'PortalCredentialsMissing',
    });
  });

  it('rejects a portal connected by its account code', async () => {
    const { get } = packagesSetup();
    expect(unwrapErr(await get.execute({ portal: 'zonaprop' }, ADMIN))).toEqual({
      type: 'WrongConnectionMethod',
    });
  });

  it('rejects an unknown portal', async () => {
    const { get } = packagesSetup();
    expect(unwrapErr(await get.execute({ portal: 'argenprop' as never }, ADMIN)).type).toBe(
      'ValidationFailed',
    );
  });

  it('requires portals:manage or portals:publish', async () => {
    const { get } = packagesSetup();
    expect(unwrapErr(await get.execute({ portal: 'mercadolibre' }, VIEWER))).toEqual({
      type: 'Forbidden',
    });
  });
});

describe('GetListingStats', () => {
  function statsSetup() {
    const { uow } = setup();
    const reader = new FakePortalListingStatsReader();
    return { uow, reader, get: new GetListingStats({ uow, reader, clock: new FixedClock(NOW) }) };
  }

  it('reads the visits and contacts of the last 30 days from the portal', async () => {
    const { uow, reader, get } = statsSetup();
    const id = seedPublished(uow, 5);

    const stats = unwrap(await get.execute({ listingId: id }, AGENT));

    expect(stats).toEqual({
      listingId: id,
      days: 30,
      totalVisits: 950,
      visits: 120,
      questions: 3,
      phoneViews: 5,
      whatsapp: 8,
    });
    expect(reader.reads).toEqual([
      { portal: 'mercadolibre', externalId: 'MLA5', endingAt: new Date(NOW), days: 30 },
    ]);
    expect(unwrap(await get.execute({ listingId: id }, ADMIN)).visits).toBe(120);
  });

  it('says when the portal gives no stats or the listing has no item yet', async () => {
    const { uow, reader, get } = statsSetup();
    const zonaprop = seedPublished(uow, 6, 'zonaprop');
    const pending = unwrap(parseId<'Listing'>('01920000-0000-7000-8000-0000000000f1'));
    uow.listings.rows.set(
      pending,
      Listing.request({
        id: pending,
        portal: 'mercadolibre',
        owner: { kind: 'property', id: LISTED_PROPERTY_ID },
        operation: 'sale',
        listingType: 'simple',
        plan: undefined,
        now: new Date(NOW),
      }).toSnapshot(),
    );

    for (const listingId of [zonaprop, pending]) {
      expect(unwrapErr(await get.execute({ listingId }, AGENT))).toEqual({
        type: 'ListingStatsNotAvailable',
      });
    }
    expect(
      unwrapErr(await get.execute({ listingId: '01920000-0000-7000-8000-0000000009ff' }, AGENT)),
    ).toEqual({ type: 'ListingNotFound' });
    expect(reader.reads).toEqual([]);
  });

  it('reports a portal that does not answer, and requires a portals permission', async () => {
    const { uow, reader, get } = statsSetup();
    const id = seedPublished(uow, 5);
    reader.failWith = { type: 'PortalUnavailable' };
    expect(unwrapErr(await get.execute({ listingId: id }, AGENT))).toEqual({
      type: 'PortalUnavailable',
    });
    expect(unwrapErr(await get.execute({ listingId: id }, VIEWER))).toEqual({ type: 'Forbidden' });
  });
});
