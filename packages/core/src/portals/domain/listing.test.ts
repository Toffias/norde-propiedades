import { describe, expect, it } from 'vitest';

import { parseId } from '../../shared/domain/id';
import { unwrap, unwrapErr } from '../../shared/testing';

import {
  LEGACY_PORTAL_UNAVAILABLE_REASON,
  Listing,
  PORTAL_UNAVAILABLE_REASON,
  developmentAvailability,
  ownerAvailability,
} from './listing';

const NOW = new Date('2026-10-06T12:00:00Z');
const LATER = new Date('2026-10-06T13:00:00Z');
const ID = unwrap(parseId<'Listing'>('01920000-0000-7000-8000-0000000000a1'));
const PROPERTY = '01920000-0000-7000-8000-0000000000b1';

function requested() {
  return Listing.request({
    id: ID,
    portal: 'mercadolibre',
    owner: { kind: 'property', id: PROPERTY },
    operation: 'sale',
    listingType: 'simple',
    plan: undefined,
    now: NOW,
  });
}

/** Un aviso ya creado en el portal, con el contenido `hash-1`. */
function published() {
  const listing = requested();
  listing.recordCreated({
    externalId: 'MLA1',
    permalink: 'https://ml/1',
    contentHash: 'hash-1',
    now: NOW,
  });
  listing.pullEvents();
  return listing;
}

describe('ownerAvailability', () => {
  it.each([
    ['available', false, 'active'],
    ['reserved', false, 'paused'],
    ['paused', false, 'paused'],
    ['sold', false, 'closed'],
    ['rented', false, 'closed'],
    ['withdrawn', false, 'closed'],
    ['draft', false, 'closed'],
    ['available', true, 'closed'],
  ] as const)('%s (deleted: %s) is %s', (status, deleted, expected) => {
    expect(ownerAvailability(status, deleted)).toBe(expected);
  });
});

describe('developmentAvailability', () => {
  it.each([
    ['marketing', false, 2, 'active'],
    ['marketing', false, 0, 'paused'],
    ['loading', false, 2, 'paused'],
    ['marketing', true, 2, 'closed'],
  ] as const)('%s, deleted %s, %d units: %s', (status, isDeleted, publishableUnits, expected) => {
    expect(developmentAvailability({ status, isDeleted, publishableUnits })).toBe(expected);
  });
});

describe('Listing.request', () => {
  it('starts pending and asks for a sync', () => {
    const listing = requested();
    expect(listing.toSnapshot()).toMatchObject({
      status: 'pending',
      intent: 'active',
      retryCount: 0,
    });
    expect(listing.pullEvents()).toEqual([
      expect.objectContaining({
        type: 'portals.listing_sync_requested',
        payload: { listingId: ID, ownerKind: 'property', ownerId: PROPERTY },
      }),
    ]);
  });
});

describe('Listing.plan', () => {
  it('creates the listing when the property is available', () => {
    expect(requested().plan('active', 'hash-1')).toEqual({ kind: 'create' });
  });

  it('does nothing when the content did not change', () => {
    expect(published().plan('active', 'hash-1')).toEqual({ kind: 'none' });
  });

  it('updates when the content changed', () => {
    expect(published().plan('active', 'hash-2')).toEqual({
      kind: 'update',
      activate: false,
      contentChanged: true,
    });
  });

  it('sends everything again after an error', () => {
    const listing = published();
    listing.recordFailure('boom', NOW);
    expect(listing.plan('active', 'hash-1')).toMatchObject({
      kind: 'update',
      contentChanged: true,
    });
  });

  it('pauses the listing when the property is reserved', () => {
    expect(published().plan('paused', 'hash-1')).toEqual({ kind: 'pause', contentChanged: false });
  });

  it('pauses the listing when the team asked for it', () => {
    const listing = published();
    unwrap(listing.pause(NOW));
    expect(listing.plan('active', 'hash-1')).toEqual({ kind: 'pause', contentChanged: false });
  });

  it('reactivates a paused listing when the property is available again', () => {
    const listing = published();
    listing.recordPaused('hash-1', NOW);
    expect(listing.plan('active', 'hash-1')).toEqual({
      kind: 'update',
      activate: true,
      contentChanged: false,
    });
  });

  it('closes the listing when the property is sold', () => {
    expect(published().plan('closed', 'hash-1')).toEqual({ kind: 'close' });
  });

  it('closes the listing when the team unpublished it', () => {
    const listing = published();
    listing.unpublish(NOW);
    expect(listing.plan('active', 'hash-1')).toEqual({ kind: 'close' });
  });

  it('only marks a listing that never reached the portal', () => {
    expect(requested().plan('paused', 'hash-1')).toEqual({ kind: 'mark', status: 'paused' });
    expect(requested().plan('closed', 'hash-1')).toEqual({ kind: 'mark', status: 'unpublished' });
  });

  it('has nothing to do once closed', () => {
    const listing = published();
    listing.recordClosed(NOW);
    expect(listing.isFinished).toBe(true);
    expect(listing.plan('active', 'hash-2')).toEqual({ kind: 'none' });
  });
});

describe('Listing pictures', () => {
  it('sends the pictures until they were sent, and again when they change or after an error', () => {
    const listing = published();
    expect(listing.picturesChanged('pics-1')).toBe(true);
    listing.recordPicturesSent('pics-1');
    expect(listing.picturesChanged('pics-1')).toBe(false);
    expect(listing.picturesChanged('pics-2')).toBe(true);
    listing.recordFailure('MercadoLibre no respondió.', LATER);
    expect(listing.picturesChanged('pics-1')).toBe(true);
  });
});

describe('Listing results', () => {
  it('records the created listing and clears the last error', () => {
    const listing = requested();
    listing.recordFailure('Sin fotos', NOW);
    listing.recordCreated({
      externalId: 'MLA1',
      permalink: 'https://ml/1',
      contentHash: 'h',
      now: LATER,
    });
    expect(listing.toSnapshot()).toMatchObject({
      status: 'published',
      externalId: 'MLA1',
      permalink: 'https://ml/1',
      lastError: undefined,
      retryCount: 0,
      publishedAt: LATER,
      lastSyncedAt: LATER,
    });
  });

  it('keeps the listing but not the fingerprints when its content is pending, and asks to sync again', () => {
    const listing = requested();
    listing.pullEvents();
    listing.recordPicturesSent('pics-1');
    listing.recordCreated({
      externalId: 'MLA1',
      permalink: 'https://ml/1',
      contentHash: 'hash-1',
      now: LATER,
      contentPending: true,
    });

    expect(listing.toSnapshot()).toMatchObject({
      status: 'published',
      externalId: 'MLA1',
      contentHash: undefined,
      picturesHash: undefined,
    });
    expect(listing.pullEvents().map((e) => e.type)).toEqual(['portals.listing_sync_requested']);
    // El mismo aviso recibe el contenido y las fotos, sin otra alta.
    expect(listing.plan('active', 'hash-1')).toEqual({
      kind: 'update',
      activate: false,
      contentChanged: true,
    });
    expect(listing.picturesChanged('pics-1')).toBe(true);
  });

  it('respects a pause or a close asked after a creation with pending content', () => {
    const listing = requested();
    listing.recordCreated({
      externalId: 'MLA1',
      permalink: 'https://ml/1',
      contentHash: 'hash-1',
      now: NOW,
      contentPending: true,
    });
    expect(listing.plan('closed', 'hash-1')).toEqual({ kind: 'close' });
    expect(listing.plan('paused', 'hash-1')).toMatchObject({ kind: 'pause' });
  });

  it('keeps the reason of a failure and counts it', () => {
    const listing = published();
    listing.recordFailure('Falta el WhatsApp', NOW);
    listing.recordFailure('Falta el WhatsApp', LATER);
    expect(listing.toSnapshot()).toMatchObject({
      status: 'error',
      lastError: 'Falta el WhatsApp',
      retryCount: 2,
    });
    expect(listing.pullEvents().map((event) => event.type)).toEqual([
      'portals.listing_sync_failed',
      'portals.listing_sync_failed',
    ]);
  });

  it('records when an up-to-date listing was checked, but not over a failure', () => {
    const listing = published();
    expect(listing.recordUpToDate(LATER)).toBe(true);
    expect(listing.toSnapshot().lastSyncedAt).toEqual(LATER);

    const failed = published();
    failed.recordFailure('Falta el WhatsApp', NOW);
    expect(failed.recordUpToDate(LATER)).toBe(false);
    expect(failed.toSnapshot().lastSyncedAt).toEqual(NOW);
  });

  it('closes for good when the portal closed it', () => {
    const listing = published();
    listing.recordClosed(NOW);
    expect(listing.toSnapshot()).toMatchObject({ status: 'unpublished', intent: 'closed' });
  });
});

describe('Listing commands', () => {
  it('pauses and resumes, asking for a sync each time', () => {
    const listing = published();
    expect(unwrap(listing.pause(NOW))).toBe(true);
    expect(unwrap(listing.pause(NOW))).toBe(false);
    expect(unwrap(listing.resume(NOW))).toBe(true);
    expect(listing.pullEvents()).toHaveLength(2);
  });

  it('cannot pause or resume a closed listing', () => {
    const listing = published();
    listing.unpublish(NOW);
    expect(unwrapErr(listing.pause(NOW))).toEqual({ type: 'ListingClosed' });
    expect(unwrapErr(listing.resume(NOW))).toEqual({ type: 'ListingClosed' });
  });

  it('changes the plan and forces a full update', () => {
    const listing = published();
    expect(unwrap(listing.changePlan('HOME', NOW))).toBe(true);
    expect(listing.toSnapshot()).toMatchObject({ plan: 'HOME', contentHash: undefined });
    expect(listing.plan('active', 'hash-1')).toMatchObject({
      kind: 'update',
      contentChanged: true,
    });
    expect(unwrap(listing.changePlan('HOME', NOW))).toBe(false);
  });

  it('cannot change the plan of a closed listing', () => {
    const listing = published();
    listing.unpublish(NOW);
    expect(unwrapErr(listing.changePlan('HOME', NOW))).toEqual({ type: 'ListingClosed' });
  });

  it('republishes with a new plan', () => {
    const listing = published();
    listing.unpublish(NOW);
    listing.recordClosed(NOW);
    unwrap(listing.republish({ listingType: 'simple', plan: 'HOME' }, NOW));
    expect(listing.toSnapshot()).toMatchObject({
      plan: 'HOME',
      status: 'pending',
      intent: 'active',
    });
  });

  it('does not switch simple or featured where the plan decides it (MercadoLibre)', () => {
    const listing = published();
    expect(unwrapErr(listing.changeType('featured', NOW))).toEqual({ type: 'ListingTypeFixed' });
  });

  it('features a MercadoLibre listing with a gold plan, and makes it simple again with silver', () => {
    const listing = published();
    expect(unwrap(listing.changePlan('gold_premium', NOW))).toBe(true);
    expect(listing.toSnapshot()).toMatchObject({
      plan: 'gold_premium',
      listingType: 'featured',
      contentHash: undefined,
    });
    expect(unwrap(listing.changePlan('silver', NOW))).toBe(true);
    expect(listing.toSnapshot().listingType).toBe('simple');
  });

  it('takes the type from the plan when requested, linked or republished', () => {
    const requested = Listing.request({
      id: ID,
      portal: 'mercadolibre',
      owner: { kind: 'property', id: PROPERTY },
      operation: 'sale',
      listingType: 'simple',
      plan: 'gold',
      now: NOW,
    });
    expect(requested.toSnapshot().listingType).toBe('featured');
    requested.unpublish(NOW);
    unwrap(requested.republish({ listingType: 'featured', plan: 'silver' }, NOW));
    expect(requested.toSnapshot()).toMatchObject({ plan: 'silver', listingType: 'simple' });
  });

  it('keeps the type of a development listing: the package or the plan gives it', () => {
    const listing = Listing.request({
      id: ID,
      portal: 'mercadolibre_developments',
      owner: { kind: 'development', id: PROPERTY },
      operation: undefined,
      listingType: 'simple',
      plan: undefined,
      now: NOW,
    });
    expect(unwrapErr(listing.changeType('featured', NOW))).toEqual({ type: 'ListingTypeFixed' });
    expect(listing.toSnapshot().listingType).toBe('simple');
  });

  it('republishes a closed listing as a new one', () => {
    const listing = published();
    listing.recordClosed(NOW);
    listing.pullEvents();

    unwrap(listing.republish({ listingType: 'featured', plan: undefined }, LATER));

    expect(listing.toSnapshot()).toMatchObject({
      status: 'pending',
      intent: 'active',
      listingType: 'featured',
      externalId: undefined,
      permalink: undefined,
    });
    expect(listing.plan('active', 'hash-1')).toEqual({ kind: 'create' });
    expect(listing.pullEvents()).toHaveLength(1);
  });

  it('only republishes a closed listing', () => {
    expect(
      unwrapErr(published().republish({ listingType: 'simple', plan: undefined }, NOW)),
    ).toEqual({ type: 'ListingNotClosed' });
  });

  it('does not ask for a sync once finished', () => {
    const listing = published();
    listing.recordClosed(NOW);
    listing.requestSync(LATER);
    expect(listing.pullEvents()).toEqual([]);
  });

  it('asks to read how the listing is on the portal', () => {
    const listing = published();
    listing.requestPortalCheck(LATER);
    expect(listing.pullEvents()).toEqual([
      {
        type: 'portals.listing_changed_on_portal',
        aggregateId: ID,
        occurredAt: LATER,
        payload: { listingId: ID },
      },
    ]);
  });

  it('does not ask to read a listing that never reached the portal or is closed', () => {
    const pending = requested();
    pending.pullEvents();
    pending.requestPortalCheck(LATER);
    expect(pending.pullEvents()).toEqual([]);

    const closed = published();
    closed.recordClosed(NOW);
    closed.requestPortalCheck(LATER);
    expect(closed.pullEvents()).toEqual([]);
  });

  it('keeps why the portal closed the listing', () => {
    const listing = published();
    listing.recordClosed(LATER, 'El aviso se cerró en MercadoLibre.');
    expect(listing.toSnapshot()).toMatchObject({
      status: 'unpublished',
      intent: 'closed',
      lastError: 'El aviso se cerró en MercadoLibre.',
    });
  });
});

describe('Listing.reconcile', () => {
  const EXPIRED = { state: 'closed', reason: 'MercadoLibre venció el aviso.' } as const;
  const MODERATED = { state: 'paused', reason: 'MercadoLibre pausó el aviso.' } as const;
  const ACTIVE = { state: 'active', reason: undefined } as const;

  it('closes a listing the portal closed, keeping the reason', () => {
    const listing = published();
    expect(listing.reconcile(EXPIRED, LATER)).toBe(true);
    expect(listing.toSnapshot()).toMatchObject({
      status: 'unpublished',
      intent: 'closed',
      lastError: 'MercadoLibre venció el aviso.',
      lastSyncedAt: LATER,
    });
    expect(listing.isFinished).toBe(true);
    expect(listing.pullEvents()).toEqual([]);
  });

  it('pauses a listing the portal paused, with the reason', () => {
    const listing = published();
    expect(listing.reconcile(MODERATED, LATER)).toBe(true);
    expect(listing.toSnapshot()).toMatchObject({
      status: 'paused',
      intent: 'active',
      lastError: 'MercadoLibre pausó el aviso.',
    });
    expect(listing.reconcile(MODERATED, LATER)).toBe(false);
  });

  it('keeps a paused listing the team paused without a reason', () => {
    const listing = published();
    unwrap(listing.pause(NOW));
    listing.recordPaused(undefined, NOW);
    listing.pullEvents();
    expect(listing.reconcile(MODERATED, LATER)).toBe(false);
    expect(listing.toSnapshot().lastError).toBeUndefined();
  });

  it('keeps the reason Norde paused it with', () => {
    const listing = published();
    listing.recordPaused(undefined, NOW, 'La propiedad ya no ofrece esta operación.');
    expect(listing.reconcile(MODERATED, LATER)).toBe(false);
    expect(listing.toSnapshot().lastError).toBe('La propiedad ya no ofrece esta operación.');
  });

  it('marks as published again a listing the portal reactivated', () => {
    const listing = published();
    listing.reconcile(MODERATED, NOW);
    expect(listing.reconcile(ACTIVE, LATER)).toBe(true);
    expect(listing.toSnapshot()).toMatchObject({ status: 'published', lastError: undefined });
    // Una sincronización la vuelve a pausar si la propiedad sigue reservada o sin precio.
    expect(listing.pullEvents().map((e) => e.type)).toEqual(['portals.listing_sync_requested']);
  });

  it('keeps the reason of a listing Norde paused when the portal reports it offline', () => {
    const listing = published();
    listing.recordPaused(undefined, NOW, 'Sin precio.');
    expect(listing.reconcile(MODERATED, LATER)).toBe(false);
    expect(listing.toSnapshot().lastError).toBe('Sin precio.');
  });

  it('keeps the permalink the portal reports when it reads the listing', () => {
    const listing = published();
    const permalink = 'https://www.zonaprop.com.ar/propiedades/clasificado/-50044229.html';
    expect(listing.reconcile({ ...ACTIVE, permalink }, LATER)).toBe(true);
    expect(listing.toSnapshot().permalink).toBe(permalink);
    expect(listing.reconcile({ ...ACTIVE, permalink }, LATER)).toBe(false);
  });

  it('asks to pause again a listing reactivated in the portal that the team had paused', () => {
    const listing = published();
    unwrap(listing.pause(NOW));
    listing.recordPaused(undefined, NOW);
    listing.pullEvents();
    expect(listing.reconcile(ACTIVE, LATER)).toBe(true);
    expect(listing.toSnapshot().status).toBe('published');
    expect(listing.pullEvents().map((e) => e.type)).toEqual(['portals.listing_sync_requested']);
    expect(listing.plan('active', 'hash-1')).toEqual({ kind: 'pause', contentChanged: false });
  });

  it('leaves an active listing, or one with an error about its content, as it is', () => {
    const listing = published();
    expect(listing.reconcile(ACTIVE, LATER)).toBe(false);
    listing.recordFailure('Falta la foto.', NOW);
    expect(listing.reconcile(ACTIVE, LATER)).toBe(false);
    expect(listing.toSnapshot().lastError).toBe('Falta la foto.');
  });

  it('ignores listings that never reached the portal or are already closed', () => {
    expect(requested().reconcile(EXPIRED, LATER)).toBe(false);
    const listing = published();
    listing.recordClosed(NOW);
    expect(listing.reconcile(ACTIVE, LATER)).toBe(false);
  });
});

describe('Listing awaiting the portal (processing or payment)', () => {
  function created(state: 'processing' | 'payment_required', reason = 'motivo') {
    const listing = requested();
    listing.recordCreated({
      externalId: 'MLA1',
      permalink: 'https://ml/1',
      contentHash: 'hash-1',
      now: NOW,
      state,
      reason,
    });
    listing.pullEvents();
    return listing;
  }

  it('keeps the remote ID of a listing the portal is still processing, without calling it published', () => {
    const snapshot = created('processing', 'Procesando fotos').toSnapshot();
    expect(snapshot).toMatchObject({
      status: 'processing',
      externalId: 'MLA1',
      lastError: 'Procesando fotos',
    });
  });

  it('does not create the listing again on a retry: it continues on the same ID', () => {
    const listing = created('payment_required');
    expect(listing.plan('active', 'hash-1')).toEqual({ kind: 'none' });
    expect(listing.plan('active', 'hash-2')).toEqual({
      kind: 'update',
      activate: false,
      contentChanged: true,
    });
    listing.recordAwaiting('payment_required', 'hash-2', LATER, 'Pago');
    expect(listing.toSnapshot()).toMatchObject({
      status: 'payment_required',
      externalId: 'MLA1',
      contentHash: 'hash-2',
      lastError: 'Pago',
    });
  });

  it('becomes published only when the portal reports it active, and closed after that', () => {
    const listing = created('processing');
    expect(listing.reconcile({ state: 'processing', reason: 'motivo' }, LATER)).toBe(false);
    expect(listing.reconcile({ state: 'active', reason: undefined }, LATER)).toBe(true);
    expect(listing.toSnapshot()).toMatchObject({ status: 'published', lastError: undefined });
    expect(listing.pullEvents()).toEqual([]);

    expect(listing.reconcile({ state: 'closed', reason: 'Cerrado allá' }, LATER)).toBe(true);
    expect(listing.toSnapshot()).toMatchObject({
      status: 'unpublished',
      intent: 'closed',
      externalId: 'MLA1',
      lastError: 'Cerrado allá',
    });
  });

  it('corrects a listing shown as published that the portal reports unpaid', () => {
    const listing = published();
    expect(listing.reconcile({ state: 'payment_required', reason: 'Pago' }, LATER)).toBe(true);
    expect(listing.toSnapshot()).toMatchObject({ status: 'payment_required', lastError: 'Pago' });
  });

  it('asks the portal again for awaiting listings', () => {
    const listing = created('processing');
    listing.requestPortalCheck(LATER);
    expect(listing.pullEvents().map((e) => e.type)).toEqual(['portals.listing_changed_on_portal']);
  });
});

describe('automaticRetry', () => {
  const minutes = (n: number) => new Date(NOW.getTime() + n * 60_000);

  it('shows daily reconciliation even for a recent failure without assuming another queued job', () => {
    const listing = published();
    listing.recordFailure(PORTAL_UNAVAILABLE_REASON, NOW);
    expect(listing.automaticRetry()).toBe('daily');
  });

  it('does not promise an imminent retry after the last of five failed retries', () => {
    const listing = published();
    for (const elapsed of [0, 0.5, 1.5, 3.5, 7.5, 15.5]) {
      listing.recordFailure(PORTAL_UNAVAILABLE_REASON, minutes(elapsed));
    }
    expect(listing.toSnapshot().retryCount).toBe(6);
    expect(listing.automaticRetry()).toBe('daily');
  });

  it('offers a manual sync for a listing without a portal ID', () => {
    const listing = Listing.request({
      id: ID,
      portal: 'zonaprop',
      owner: { kind: 'property', id: PROPERTY },
      operation: undefined,
      listingType: 'simple',
      plan: 'SIMPLE',
      now: NOW,
    });
    listing.recordFailure(PORTAL_UNAVAILABLE_REASON, NOW);
    expect(listing.automaticRetry()).toBe('manual');
  });

  it('never promises a retry for an unconfirmed MercadoLibre create', () => {
    const listing = requested();
    listing.recordFailure(LEGACY_PORTAL_UNAVAILABLE_REASON, NOW);
    expect(listing.automaticRetry()).toBe('manual');
  });

  it('reads the message stored before #308 like the current one', () => {
    const listing = published();
    listing.recordFailure(LEGACY_PORTAL_UNAVAILABLE_REASON, NOW);
    expect(listing.automaticRetry()).toBe('daily');
  });

  it('has nothing to say for a rejection or a listing without errors', () => {
    const rejected = published();
    rejected.recordFailure('El título tiene datos de contacto.', NOW);
    expect(rejected.automaticRetry()).toBeUndefined();
    expect(published().automaticRetry()).toBeUndefined();
  });
});
