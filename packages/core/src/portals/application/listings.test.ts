import { describe, expect, it } from 'vitest';

import { Actor } from '../../shared';
import { FixedClock, SequentialIdGenerator, unwrap, unwrapErr } from '../../shared/testing';
import { PortalAccount } from '../domain/portal-account';
import { Listing } from '../domain/listing';
import {
  FakeDevelopmentListingSourceReader,
  FakeListingSourceReader,
  FakePortalAccountDirectory,
  FakePortalConnector,
  FakePortalListingCatalog,
  InMemoryPortalsUnitOfWork,
  LISTED_PROPERTY_ID,
  listingSource,
  FakePortalEnvironments,
} from '../testing';
import { ChangeListingType } from './commands/change-listing-type';
import { ChangeListingPlan } from './commands/change-listing-plan';
import { PauseListing } from './commands/pause-listing';
import { RequestAllListingsSync } from './commands/request-all-listings-sync';
import { RequestListingSync } from './commands/request-listing-sync';
import { RequestPublication } from './commands/request-publication';
import { ResumeListing } from './commands/resume-listing';
import { ResyncListing } from './commands/resync-listing';
import { SyncListing } from './commands/sync-listing';
import { UnpublishListing } from './commands/unpublish-listing';
import { GetPropertyListings } from './queries/get-property-listings';

const AGENT = Actor.user('agent-1', ['portals:publish']);
const VIEWER = Actor.user('agent-2', ['properties:read']);
const PORTAL_SYNC = Actor.system('portal-sync', ['portals:sync']);
const NOW = '2026-10-06T12:00:00.000Z';
const SALE = { propertyId: LISTED_PROPERTY_ID, operation: 'sale' } as const;

function connectedAccount(enabled = true) {
  const account = PortalAccount.notConnected('mercadolibre');
  unwrap(
    account.connect(
      {
        externalAccountId: '123',
        accountName: 'NORDE',
        connectedAt: new Date(NOW),
        connectedBy: 'admin-1',
      },
      [],
      false,
    ),
  );
  if (enabled) unwrap(account.enable());
  return account.toSnapshot();
}

function setup() {
  const uow = new InMemoryPortalsUnitOfWork();
  uow.accounts.rows.set('mercadolibre', connectedAccount());
  const reader = new FakeListingSourceReader();
  reader.sources.set(LISTED_PROPERTY_ID, listingSource());
  const connector = new FakePortalConnector();
  const clock = new FixedClock(NOW);
  const developments = new FakeDevelopmentListingSourceReader();
  const catalog = new FakePortalListingCatalog();
  const deps = { uow, reader, developments, connector, clock, catalog };
  return {
    ...deps,
    request: new RequestPublication({
      ...deps,
      directory: new FakePortalAccountDirectory(),
      ids: new SequentialIdGenerator(),
    }),
    sync: new SyncListing(deps),
    syncProperty: new RequestListingSync({ uow, clock }),
    syncAll: new RequestAllListingsSync({ uow, clock }),
    pause: new PauseListing({ uow, clock }),
    resume: new ResumeListing({ uow, directory: new FakePortalAccountDirectory(), clock }),
    unpublish: new UnpublishListing({ uow, clock }),
    changeType: new ChangeListingType({ uow, clock }),
    changePlan: new ChangeListingPlan({ uow, directory: new FakePortalAccountDirectory(), clock }),
    resync: new ResyncListing(deps),
    list: new GetPropertyListings({ ...deps, environments: new FakePortalEnvironments() }),
  };
}

/** Pide publicar la venta y corre el job: queda creada en el portal. */
async function published() {
  const s = setup();
  const { listingId } = unwrap(await s.request.execute(SALE, AGENT));
  unwrap(await s.sync.execute({ listingId }, PORTAL_SYNC));
  s.connector.calls.length = 0;
  return { ...s, listingId };
}

describe('RequestPublication', () => {
  it('publishes a simple MercadoLibre listing as silver, and asks which plan features it', async () => {
    const { request, uow } = setup();
    const { listingId } = unwrap(await request.execute(SALE, AGENT));
    expect(uow.listings.rows.get(listingId)).toMatchObject({
      plan: 'silver',
      listingType: 'simple',
    });

    const other = setup();
    expect(
      unwrapErr(await other.request.execute({ ...SALE, listingType: 'featured' }, AGENT)),
    ).toEqual({ type: 'PlanRequired' });
  });

  it('does not publish with a plan the account has no quota for', async () => {
    const { request, uow } = setup();
    expect(unwrapErr(await request.execute({ ...SALE, plan: 'gold_premium' }, AGENT))).toEqual({
      type: 'NoCreditsLeft',
      plan: 'gold_premium',
    });
    expect(uow.listings.rows.size).toBe(0);
  });

  it('creates a pending listing, asks for the job and audits it on the property', async () => {
    const { request, uow } = setup();

    const { listingId } = unwrap(await request.execute({ ...SALE, plan: 'gold' }, AGENT));

    expect(uow.listings.rows.get(listingId)).toMatchObject({
      portal: 'mercadolibre',
      owner: { kind: 'property', id: LISTED_PROPERTY_ID },
      operation: 'sale',
      listingType: 'featured',
      plan: 'gold',
      status: 'pending',
      intent: 'active',
    });
    expect(uow.events.published).toEqual([
      expect.objectContaining({
        type: 'portals.listing_sync_requested',
        payload: { listingId, ownerKind: 'property', ownerId: LISTED_PROPERTY_ID },
      }),
    ]);
    expect(uow.audit.entries).toEqual([
      expect.objectContaining({
        action: 'property.portal_publish_requested',
        entityType: 'property',
        entityId: LISTED_PROPERTY_ID,
        changes: {
          [`listings.${listingId}`]: {
            before: null,
            after: {
              listingId,
              portal: 'mercadolibre',
              operation: 'sale',
              listingType: 'featured',
              plan: 'gold',
              externalId: null,
            },
          },
        },
      }),
    ]);
  });

  it('rejects a second listing of the same operation', async () => {
    const { request } = await published();
    expect(unwrapErr(await request.execute(SALE, AGENT))).toEqual({ type: 'ListingAlreadyExists' });
  });

  it('republishes an operation that was unpublished', async () => {
    const { request, unpublish, sync, uow, listingId } = await published();
    unwrap(await unpublish.execute({ listingId }, AGENT));
    unwrap(await sync.execute({ listingId }, PORTAL_SYNC));

    const again = unwrap(await request.execute(SALE, AGENT));

    expect(again.listingId).toBe(listingId);
    expect(uow.listings.rows.get(listingId)).toMatchObject({
      status: 'pending',
      intent: 'active',
      externalId: undefined,
    });
  });

  it('waits for a sync in progress before asking for the listing again', async () => {
    const { request, unpublish, sync, connector, uow, listingId } = await published();
    unwrap(await unpublish.execute({ listingId }, AGENT));
    uow.listings.holdingLock = () => sync.execute({ listingId }, PORTAL_SYNC);

    unwrap(await request.execute(SALE, AGENT));

    expect(connector.calls.map((c) => c.method)).toEqual(['close']);
    expect(uow.listings.rows.get(listingId)).toMatchObject({
      status: 'pending',
      intent: 'active',
      externalId: undefined,
    });
  });

  it('requires a connected and enabled account', async () => {
    const { request, uow } = setup();
    uow.accounts.rows.set('mercadolibre', connectedAccount(false));
    expect(unwrapErr(await request.execute(SALE, AGENT))).toEqual({
      type: 'PortalNotEnabled',
      portal: 'mercadolibre',
    });
    expect(uow.listings.rows.size).toBe(0);
  });

  it('does not publish properties through the developments account', async () => {
    const { request } = setup();
    expect(
      unwrapErr(await request.execute({ ...SALE, portal: 'mercadolibre_developments' }, AGENT)),
    ).toEqual({ type: 'PortalNotForProperties' });
  });

  it('fails for an unknown property', async () => {
    const { request, reader } = setup();
    reader.sources.clear();
    expect(unwrapErr(await request.execute(SALE, AGENT))).toEqual({ type: 'PropertyNotFound' });
  });

  it('leaves the units to their development', async () => {
    const { request, reader } = setup();
    reader.sources.set(
      LISTED_PROPERTY_ID,
      listingSource({ developmentId: '01920000-0000-7000-8000-0000000000c1' }),
    );
    expect(unwrapErr(await request.execute(SALE, AGENT))).toEqual({
      type: 'UnitPublishedWithDevelopment',
    });
  });

  it('only publishes an available property', async () => {
    const { request, reader } = setup();
    reader.sources.set(LISTED_PROPERTY_ID, listingSource({ availability: 'paused' }));
    expect(unwrapErr(await request.execute(SALE, AGENT))).toEqual({ type: 'PropertyNotAvailable' });
  });

  it('only publishes an operation the property offers', async () => {
    const { request } = setup();
    expect(
      unwrapErr(await request.execute({ ...SALE, operation: 'temporary_rent' }, AGENT)),
    ).toEqual({ type: 'OperationNotOffered' });
  });

  it('requires a price', async () => {
    const { request } = setup();
    expect(unwrapErr(await request.execute({ ...SALE, operation: 'rent' }, AGENT))).toEqual({
      type: 'PriceRequired',
    });
  });

  it('lists what the portal is missing', async () => {
    const { request, connector } = setup();
    connector.problemsFound = ['Falta la superficie cubierta.'];
    expect(unwrapErr(await request.execute(SALE, AGENT))).toEqual({
      type: 'MissingListingData',
      problems: ['Falta la superficie cubierta.'],
    });
  });

  it('requires portals:publish', async () => {
    const { request } = setup();
    expect(unwrapErr(await request.execute(SALE, VIEWER))).toEqual({ type: 'Forbidden' });
  });
});

describe('SyncListing', () => {
  it('creates the listing in the portal and audits it as published', async () => {
    const s = setup();
    const { listingId } = unwrap(await s.request.execute(SALE, AGENT));

    expect(unwrap(await s.sync.execute({ listingId }, PORTAL_SYNC))).toBe('synced');

    expect(s.connector.calls.map((c) => c.method)).toEqual(['create']);
    expect(s.uow.listings.rows.get(listingId)).toMatchObject({
      status: 'published',
      externalId: 'MLA1',
      permalink: 'https://ml.test/MLA1',
      publishedAt: new Date(NOW),
    });
    expect(s.uow.audit.entries.at(-1)).toMatchObject({
      action: 'property.portal_published',
      actorId: 'system:portal-sync',
      entityId: LISTED_PROPERTY_ID,
      changes: {
        [`listings.${listingId}.status`]: { before: 'pending', after: 'published' },
        [`listings.${listingId}.externalId`]: { before: null, after: 'MLA1' },
      },
    });
  });

  it('keeps the remote ID of a listing the portal is still processing, without calling it published', async () => {
    const s = setup();
    s.connector.createdState = 'processing';
    const { listingId } = unwrap(await s.request.execute(SALE, AGENT));

    expect(unwrap(await s.sync.execute({ listingId }, PORTAL_SYNC))).toBe('synced');
    expect(s.uow.listings.rows.get(listingId)).toMatchObject({
      status: 'processing',
      externalId: 'MLA1',
      lastError: 'Esperando: processing',
    });
    expect(s.uow.audit.entries.at(-1)).toMatchObject({
      action: 'property.portal_processing',
      changes: {
        [`listings.${listingId}.status`]: { before: 'pending', after: 'processing' },
        [`listings.${listingId}.externalId`]: { before: null, after: 'MLA1' },
      },
    });

    // El reintento sigue sobre el mismo aviso: no crea otro.
    s.connector.calls.length = 0;
    expect(unwrap(await s.sync.execute({ listingId }, PORTAL_SYNC))).toBe('unchanged');
    expect(s.connector.calls).toEqual([]);
    expect(s.uow.listings.rows.get(listingId)?.externalId).toBe('MLA1');
  });

  it('repairs the same listing when the creation left its content pending (#305)', async () => {
    const s = setup();
    s.connector.createdContentPending = true;
    const { listingId } = unwrap(await s.request.execute(SALE, AGENT));
    s.uow.events.published.length = 0;

    expect(unwrap(await s.sync.execute({ listingId }, PORTAL_SYNC))).toBe('synced');
    expect(s.uow.listings.rows.get(listingId)).toMatchObject({
      status: 'published',
      externalId: 'MLA1',
      contentHash: undefined,
      picturesHash: undefined,
    });
    // Pide la sincronización que completa el contenido, sin esperar una edición de la ficha.
    expect(s.uow.events.published.map((e) => e.type)).toEqual([
      'portals.listing_sync_requested',
      'portals.mercadolibre_listing_created',
    ]);
    expect(s.uow.events.published.at(-1)).toEqual({
      type: 'portals.mercadolibre_listing_created',
      aggregateId: listingId,
      occurredAt: new Date(NOW),
      payload: { listingId, externalId: 'MLA1', externalAccountId: '123' },
    });

    s.connector.calls.length = 0;
    expect(unwrap(await s.sync.execute({ listingId }, PORTAL_SYNC))).toBe('synced');
    // El mismo aviso recibe el contenido y las fotos: ni otra alta ni otra republicación.
    expect(s.connector.calls).toEqual([
      expect.objectContaining({ method: 'update', externalId: 'MLA1', state: 'active' }),
    ]);
    expect(s.connector.calls[0]).toHaveProperty('content');
    expect(s.connector.calls[0]).not.toHaveProperty('keepsPictures');

    expect(
      s.uow.events.published.filter((e) => e.type === 'portals.mercadolibre_listing_created'),
    ).toHaveLength(1);
    // Ya confirmado, no se vuelve a mandar.
    s.connector.calls.length = 0;
    expect(unwrap(await s.sync.execute({ listingId }, PORTAL_SYNC))).toBe('unchanged');
    expect(s.connector.calls).toEqual([]);
  });

  it('keeps a pending creation for the retry when the repair fails', async () => {
    const s = setup();
    s.connector.createdContentPending = true;
    const { listingId } = unwrap(await s.request.execute(SALE, AGENT));
    unwrap(await s.sync.execute({ listingId }, PORTAL_SYNC));

    s.connector.failWith = { type: 'PortalUnavailable' };
    expect(unwrap(await s.sync.execute({ listingId }, PORTAL_SYNC))).toBe('retry');
    expect(s.uow.listings.rows.get(listingId)).toMatchObject({
      externalId: 'MLA1',
      status: 'error',
    });

    s.connector.failWith = undefined;
    s.connector.calls.length = 0;
    expect(unwrap(await s.sync.execute({ listingId }, PORTAL_SYNC))).toBe('synced');
    expect(s.connector.calls.map((c) => [c.method, c.externalId])).toEqual([['update', 'MLA1']]);
  });

  it('does not call the portal when nothing changed, but records the check', async () => {
    const { sync, connector, listingId, uow, clock } = await published();
    const audits = uow.audit.entries.length;
    clock.advance(60_000);
    expect(unwrap(await sync.execute({ listingId }, PORTAL_SYNC))).toBe('unchanged');
    expect(connector.calls).toEqual([]);
    expect(uow.audit.entries).toHaveLength(audits);
    expect(uow.listings.rows.get(listingId)?.lastSyncedAt).toEqual(clock.now());
  });

  it('sends the new content when the property changed, without a new audit entry', async () => {
    const { sync, connector, reader, listingId, uow } = await published();
    reader.sources.set(LISTED_PROPERTY_ID, listingSource({ title: 'Nuevo título' }));
    const audits = uow.audit.entries.length;

    expect(unwrap(await sync.execute({ listingId }, PORTAL_SYNC))).toBe('synced');

    expect(connector.calls).toMatchObject([
      { method: 'update', externalId: 'MLA1', state: 'active', content: { operation: 'sale' } },
    ]);
    expect(uow.audit.entries).toHaveLength(audits);
  });

  it('keeps the pictures the portal has when only the rest changed (D-28)', async () => {
    const { sync, connector, reader, listingId } = await published();
    reader.sources.set(LISTED_PROPERTY_ID, listingSource({ title: 'Nuevo título' }));
    unwrap(await sync.execute({ listingId }, PORTAL_SYNC));
    expect(connector.calls[0]).toMatchObject({ method: 'update', keepsPictures: true });

    connector.calls.length = 0;
    const photos = [
      { id: 'photo-2', version: '2026-10-02T00:00:00.000Z', url: 'https://signed/new' },
    ];
    reader.sources.set(LISTED_PROPERTY_ID, listingSource({ title: 'Nuevo título', photos }));
    unwrap(await sync.execute({ listingId }, PORTAL_SYNC));
    expect(connector.calls[0]).toMatchObject({ method: 'update', content: { operation: 'sale' } });
    expect(connector.calls[0]).not.toHaveProperty('keepsPictures');
  });

  it('ignores a new signed URL for the same photo', async () => {
    const { sync, connector, reader, listingId } = await published();
    const photos = [
      { id: 'photo-1', version: '2026-10-01T00:00:00.000Z', url: 'https://signed/other' },
    ];
    reader.sources.set(LISTED_PROPERTY_ID, listingSource({ photos }));
    expect(unwrap(await sync.execute({ listingId }, PORTAL_SYNC))).toBe('unchanged');
    expect(connector.calls).toEqual([]);
  });

  it('pauses the listing while the property is reserved and reactivates it later', async () => {
    const { sync, connector, reader, listingId, uow } = await published();
    reader.sources.set(LISTED_PROPERTY_ID, listingSource({ availability: 'paused' }));
    unwrap(await sync.execute({ listingId }, PORTAL_SYNC));
    expect(uow.listings.rows.get(listingId)?.status).toBe('paused');
    expect(uow.audit.entries.at(-1)?.action).toBe('property.portal_paused');

    reader.sources.set(LISTED_PROPERTY_ID, listingSource());
    unwrap(await sync.execute({ listingId }, PORTAL_SYNC));

    expect(connector.calls.map((c) => [c.method, c.state])).toEqual([
      ['update', 'paused'],
      ['update', 'active'],
    ]);
    expect(uow.listings.rows.get(listingId)?.status).toBe('published');
  });

  it('closes the listing for good when the property is sold', async () => {
    const { sync, connector, reader, listingId, uow } = await published();
    reader.sources.set(LISTED_PROPERTY_ID, listingSource({ availability: 'closed' }));

    unwrap(await sync.execute({ listingId }, PORTAL_SYNC));

    expect(connector.calls).toEqual([{ method: 'close', externalId: 'MLA1', kind: 'property' }]);
    expect(uow.listings.rows.get(listingId)).toMatchObject({
      status: 'unpublished',
      intent: 'closed',
    });
    expect(uow.audit.entries.at(-1)?.action).toBe('property.portal_unpublished');
  });

  it('closes the listing when the property was deleted', async () => {
    const { sync, connector, reader, listingId } = await published();
    reader.sources.clear();
    unwrap(await sync.execute({ listingId }, PORTAL_SYNC));
    expect(connector.calls.map((c) => c.method)).toEqual(['close']);
  });

  it('records that the portal closed the listing on its own', async () => {
    const { sync, connector, reader, listingId, uow } = await published();
    reader.sources.set(LISTED_PROPERTY_ID, listingSource({ title: 'Otro' }));
    connector.remoteState = 'closed';
    connector.remoteReason = 'El aviso se cerró en MercadoLibre.';
    unwrap(await sync.execute({ listingId }, PORTAL_SYNC));
    expect(uow.listings.rows.get(listingId)).toMatchObject({
      status: 'unpublished',
      lastError: 'El aviso se cerró en MercadoLibre.',
    });
    expect(uow.audit.entries.at(-1)).toMatchObject({
      action: 'property.portal_unpublished',
      entityId: LISTED_PROPERTY_ID,
    });
  });

  it('keeps the reason when the portal rejects the listing', async () => {
    const s = setup();
    const { listingId } = unwrap(await s.request.execute(SALE, AGENT));
    s.connector.failWith = { type: 'PortalRejected', reason: 'El título tiene datos de contacto.' };

    expect(unwrap(await s.sync.execute({ listingId }, PORTAL_SYNC))).toBe('failed');

    expect(s.uow.listings.rows.get(listingId)).toMatchObject({
      status: 'error',
      lastError: 'El título tiene datos de contacto.',
      retryCount: 1,
    });
    expect(s.uow.events.published.at(-1)?.type).toBe('portals.listing_sync_failed');
    expect(s.uow.audit.entries.at(-1)).toMatchObject({
      action: 'property.portal_sync_failed',
      changes: {
        [`listings.${listingId}.lastError`]: {
          before: null,
          after: 'El título tiene datos de contacto.',
        },
      },
    });
  });

  it('blocks edits and queued work after a failed ML create until an explicit retry', async () => {
    const s = setup();
    const { listingId } = unwrap(await s.request.execute(SALE, AGENT));
    s.connector.failWith = { type: 'PortalUnavailable' };
    expect(unwrap(await s.sync.execute({ listingId }, PORTAL_SYNC))).toBe('failed');
    expect(s.uow.listings.rows.get(listingId)?.status).toBe('error');
    s.connector.failWith = undefined;
    s.connector.calls.length = 0;
    expect(
      unwrap(await s.syncProperty.execute({ propertyId: LISTED_PROPERTY_ID }, PORTAL_SYNC)),
    ).toEqual({ requested: 0 });
    expect(unwrap(await s.sync.execute({ listingId }, PORTAL_SYNC))).toBe('unchanged');
    expect(s.connector.calls).toHaveLength(0);
    unwrap(await s.resync.execute({ listingId }, AGENT));
    expect(s.uow.listings.rows.get(listingId)?.status).toBe('pending');
    expect(unwrap(await s.sync.execute({ listingId }, PORTAL_SYNC))).toBe('synced');
    expect(s.connector.calls).toHaveLength(1);
  });

  it('asks to reconnect the account when the portal revoked it', async () => {
    const s = setup();
    const { listingId } = unwrap(await s.request.execute(SALE, AGENT));
    s.connector.failWith = { type: 'PortalCredentialsMissing' };
    unwrap(await s.sync.execute({ listingId }, PORTAL_SYNC));
    expect(s.uow.listings.rows.get(listingId)?.lastError).toContain('volver a conectar');

    // La cuenta queda pidiendo reconectar, una sola vez.
    expect(s.uow.accounts.rows.get('mercadolibre')?.connection?.credentialsRejectedAt).toEqual(
      new Date(NOW),
    );
    unwrap(await s.sync.execute({ listingId }, PORTAL_SYNC));
    expect(
      s.uow.audit.entries.filter((e) => e.action === 'portal_account.credentials_rejected'),
    ).toEqual([
      expect.objectContaining({
        entityType: 'portal_account',
        entityId: 'mercadolibre',
        actorId: 'system:portal-sync',
      }),
    ]);
  });

  it('does not call the portal when the account was disabled', async () => {
    const s = setup();
    const { listingId } = unwrap(await s.request.execute(SALE, AGENT));
    s.uow.accounts.rows.set('mercadolibre', connectedAccount(false));
    expect(unwrap(await s.sync.execute({ listingId }, PORTAL_SYNC))).toBe('failed');
    expect(s.connector.calls).toEqual([]);
  });

  it('pauses a listing that lost its price instead of leaving the old one online', async () => {
    const { sync, connector, reader, listingId, uow } = await published();
    reader.sources.set(
      LISTED_PROPERTY_ID,
      listingSource({
        operations: [
          { operation: 'sale', currency: 'USD', priceCents: undefined, priceOnRequest: true },
        ],
      }),
    );
    expect(unwrap(await sync.execute({ listingId }, PORTAL_SYNC))).toBe('failed');
    // Se pausa sin mandar el contenido nuevo.
    expect(connector.calls).toEqual([{ method: 'update', externalId: 'MLA1', state: 'paused' }]);
    expect(uow.listings.rows.get(listingId)).toMatchObject({ status: 'paused', intent: 'active' });
    expect(uow.listings.rows.get(listingId)?.lastError).toContain('precio');
    expect(uow.audit.entries.at(-1)?.action).toBe('property.portal_paused');

    // Con el precio de vuelta, manda el contenido y lo reactiva.
    reader.sources.set(LISTED_PROPERTY_ID, listingSource());
    expect(unwrap(await sync.execute({ listingId }, PORTAL_SYNC))).toBe('synced');
    expect(connector.calls.at(-1)).toMatchObject({ method: 'update', state: 'active' });
    expect(uow.listings.rows.get(listingId)).toMatchObject({
      status: 'published',
      lastError: undefined,
    });
  });

  it('pauses a listing whose operation the property no longer offers', async () => {
    const { sync, connector, reader, listingId, uow } = await published();
    reader.sources.set(
      LISTED_PROPERTY_ID,
      listingSource({
        operations: [
          { operation: 'rent', currency: 'ARS', priceCents: 50_000_000n, priceOnRequest: false },
        ],
      }),
    );
    unwrap(await sync.execute({ listingId }, PORTAL_SYNC));
    expect(connector.calls.map((c) => [c.method, c.state])).toEqual([['update', 'paused']]);
    expect(uow.listings.rows.get(listingId)?.lastError).toBe(
      'La propiedad ya no ofrece esta operación.',
    );
  });

  it('keeps the error when the stale listing cannot be paused', async () => {
    const { sync, connector, reader, listingId, uow } = await published();
    reader.sources.set(LISTED_PROPERTY_ID, listingSource({ title: 'Otro' }));
    connector.problemsFound = ['Falta la superficie cubierta.'];
    connector.failWith = { type: 'PortalUnavailable' };
    expect(unwrap(await sync.execute({ listingId }, PORTAL_SYNC))).toBe('retry');
    expect(uow.listings.rows.get(listingId)).toMatchObject({
      status: 'error',
      lastError: 'Falta la superficie cubierta.',
    });
  });

  it('does not create a listing that has no price', async () => {
    const s = setup();
    const { listingId } = unwrap(await s.request.execute(SALE, AGENT));
    s.reader.sources.set(
      LISTED_PROPERTY_ID,
      listingSource({
        operations: [
          { operation: 'sale', currency: 'USD', priceCents: undefined, priceOnRequest: true },
        ],
      }),
    );
    expect(unwrap(await s.sync.execute({ listingId }, PORTAL_SYNC))).toBe('failed');
    expect(s.connector.calls).toEqual([]);
    expect(s.uow.listings.rows.get(listingId)?.status).toBe('error');
  });

  it('keeps the listing paused with the reason when the portal cannot activate it', async () => {
    const { sync, connector, reader, listingId, uow } = await published();
    reader.sources.set(LISTED_PROPERTY_ID, listingSource({ title: 'Otro' }));
    connector.remoteState = 'paused';
    connector.remoteReason = 'MercadoLibre está revisando el aviso.';
    expect(unwrap(await sync.execute({ listingId }, PORTAL_SYNC))).toBe('synced');
    expect(uow.listings.rows.get(listingId)).toMatchObject({
      status: 'paused',
      intent: 'active',
      lastError: 'MercadoLibre está revisando el aviso.',
      retryCount: 0,
    });
  });

  it('requires portals:sync', async () => {
    const { sync, listingId } = await published();
    expect(unwrapErr(await sync.execute({ listingId }, AGENT))).toEqual({ type: 'Forbidden' });
  });

  it('fails for an unknown listing', async () => {
    const { sync } = setup();
    expect(
      unwrapErr(
        await sync.execute({ listingId: '01920000-0000-7000-8000-00000000ffff' }, PORTAL_SYNC),
      ),
    ).toEqual({ type: 'ListingNotFound' });
  });
});

describe('team actions on a listing', () => {
  it('pauses and resumes, auditing the request', async () => {
    const { pause, resume, sync, connector, listingId, uow } = await published();

    unwrap(await pause.execute({ listingId }, AGENT));
    expect(uow.audit.entries.at(-1)).toMatchObject({
      action: 'property.portal_pause_requested',
      changes: { [`listings.${listingId}.intent`]: { before: 'active', after: 'paused' } },
    });
    unwrap(await sync.execute({ listingId }, PORTAL_SYNC));
    unwrap(await resume.execute({ listingId }, AGENT));
    unwrap(await sync.execute({ listingId }, PORTAL_SYNC));

    expect(connector.calls.map((c) => c.state)).toEqual(['paused', 'active']);
  });

  it('does not audit a pause that changes nothing', async () => {
    const { pause, listingId, uow } = await published();
    unwrap(await pause.execute({ listingId }, AGENT));
    const audits = uow.audit.entries.length;
    unwrap(await pause.execute({ listingId }, AGENT));
    expect(uow.audit.entries).toHaveLength(audits);
  });

  it('unpublishes and then cannot pause', async () => {
    const { unpublish, pause, listingId, uow } = await published();
    unwrap(await unpublish.execute({ listingId }, AGENT));
    expect(uow.audit.entries.at(-1)?.action).toBe('property.portal_unpublish_requested');
    expect(unwrapErr(await pause.execute({ listingId }, AGENT))).toEqual({ type: 'ListingClosed' });
  });

  it('waits for the sync that is creating the listing and keeps its portal id', async () => {
    const { request, unpublish, sync, uow } = setup();
    const { listingId } = unwrap(await request.execute(SALE, AGENT));
    uow.listings.holdingLock = () => sync.execute({ listingId }, PORTAL_SYNC);

    unwrap(await unpublish.execute({ listingId }, AGENT));

    const row = uow.listings.rows.get(listingId);
    expect(row?.intent).toBe('closed');
    expect(row?.externalId).toBeDefined();
  });

  it('does not switch simple or featured on MercadoLibre: the plan decides it', async () => {
    const { changeType, listingId } = await published();
    expect(
      unwrapErr(await changeType.execute({ listingId, listingType: 'featured' }, AGENT)),
    ).toEqual({ type: 'ListingTypeFixed' });
  });

  it('changes the plan, featuring the listing, and sends it again', async () => {
    const { changePlan, sync, connector, listingId, uow } = await published();
    unwrap(await changePlan.execute({ listingId, plan: 'gold' }, AGENT));
    expect(uow.audit.entries.at(-1)).toMatchObject({
      action: 'property.portal_plan_changed',
      changes: { [`listings.${listingId}.plan`]: { before: 'silver', after: 'gold' } },
    });
    expect(uow.listings.rows.get(listingId)).toMatchObject({
      plan: 'gold',
      listingType: 'featured',
    });
    unwrap(await sync.execute({ listingId }, PORTAL_SYNC));
    expect(connector.calls[0]?.content).toMatchObject({ plan: 'gold', listingType: 'featured' });
  });

  it('does not change to a plan without quota left', async () => {
    const { changePlan, listingId, uow } = await published();
    expect(unwrapErr(await changePlan.execute({ listingId, plan: 'gold_premium' }, AGENT))).toEqual(
      { type: 'NoCreditsLeft', plan: 'gold_premium' },
    );
    expect(uow.listings.rows.get(listingId)?.plan).toBe('silver');
  });

  it('asks for a sync and to read the portal, without changing data', async () => {
    const { resync, listingId, uow } = await published();
    const audits = uow.audit.entries.length;
    const events = uow.events.published.length;
    unwrap(await resync.execute({ listingId }, AGENT));
    // Sin cambios, sincronizar no llama al portal: leer el aviso es lo que detecta un cierre allá.
    expect(uow.events.published.slice(events).map((e) => e.type)).toEqual([
      'portals.listing_sync_requested',
      'portals.listing_changed_on_portal',
    ]);
    expect(uow.audit.entries).toHaveLength(audits);
  });

  it('only asks for the sync when the listing never reached the portal', async () => {
    const s = setup();
    const { listingId } = unwrap(await s.request.execute(SALE, AGENT));
    const events = s.uow.events.published.length;
    unwrap(await s.resync.execute({ listingId }, AGENT));
    expect(s.uow.events.published.slice(events).map((e) => e.type)).toEqual([
      'portals.listing_sync_requested',
    ]);
  });

  it('fails for an unknown listing', async () => {
    const { pause } = setup();
    expect(
      unwrapErr(await pause.execute({ listingId: '01920000-0000-7000-8000-00000000ffff' }, AGENT)),
    ).toEqual({ type: 'ListingNotFound' });
  });

  it('requires portals:publish', async () => {
    const { pause, resume, unpublish, changeType, resync, listingId } = await published();
    expect(unwrapErr(await resync.execute({ listingId }, VIEWER))).toEqual({ type: 'Forbidden' });
    expect(unwrapErr(await resume.execute({ listingId }, VIEWER))).toEqual({ type: 'Forbidden' });
    for (const result of [
      await pause.execute({ listingId }, VIEWER),
      await unpublish.execute({ listingId }, VIEWER),
      await changeType.execute({ listingId, listingType: 'featured' }, VIEWER),
    ]) {
      expect(unwrapErr(result)).toEqual({ type: 'Forbidden' });
    }
  });
});

describe('RequestAllListingsSync', () => {
  it('skips the listings already closed in the portal', async () => {
    const { syncAll, sync, unpublish, uow, listingId } = await published();
    unwrap(await unpublish.execute({ listingId }, AGENT));
    unwrap(await sync.execute({ listingId }, PORTAL_SYNC));
    const before = uow.events.published.length;

    expect(unwrap(await syncAll.execute({}, PORTAL_SYNC))).toEqual({ requested: 0 });
    expect(uow.events.published).toHaveLength(before);
  });

  it('requests a sync for a published listing', async () => {
    const { syncAll, uow, listingId } = await published();
    const before = uow.events.published.length;
    expect(unwrap(await syncAll.execute({}, PORTAL_SYNC))).toEqual({ requested: 1 });
    expect(uow.events.published.slice(before).map((e) => [e.type, e.aggregateId])).toEqual([
      ['portals.listing_sync_requested', listingId],
    ]);
  });

  it('requires portals:sync', async () => {
    const { syncAll } = setup();
    expect(unwrapErr(await syncAll.execute({}, AGENT))).toEqual({ type: 'Forbidden' });
  });
});

describe('RequestListingSync', () => {
  it('skips the listings already closed in the portal', async () => {
    const { syncProperty, sync, unpublish, uow, listingId } = await published();
    unwrap(await unpublish.execute({ listingId }, AGENT));
    unwrap(await sync.execute({ listingId }, PORTAL_SYNC));
    const before = uow.events.published.length;

    const { requested } = unwrap(
      await syncProperty.execute({ propertyId: LISTED_PROPERTY_ID }, PORTAL_SYNC),
    );

    expect(requested).toBe(0);
    expect(uow.events.published).toHaveLength(before);
  });

  it('requests one sync per published listing', async () => {
    const { syncProperty, uow } = await published();
    const before = uow.events.published.length;
    expect(
      unwrap(await syncProperty.execute({ propertyId: LISTED_PROPERTY_ID }, PORTAL_SYNC)).requested,
    ).toBe(1);
    expect(uow.events.published.slice(before).map((e) => e.type)).toEqual([
      'portals.listing_sync_requested',
    ]);
  });

  it('requires portals:sync', async () => {
    const { syncProperty } = setup();
    expect(
      unwrapErr(await syncProperty.execute({ propertyId: LISTED_PROPERTY_ID }, AGENT)),
    ).toEqual({ type: 'Forbidden' });
  });
});

describe('GetPropertyListings', () => {
  it('shows the listings and the enabled property portals', async () => {
    const { list, listingId } = await published();
    const view = unwrap(await list.execute({ propertyId: LISTED_PROPERTY_ID }, AGENT));
    expect(view).toMatchObject({
      canPublish: true,
      portals: [{ portal: 'mercadolibre', listingScope: 'operation', choosesPlan: true }],
      listings: [{ id: listingId, status: 'published', permalink: 'https://ml.test/MLA1' }],
      sandboxPortals: [],
    });
  });

  it('reports daily reconciliation without repeating a legacy promise of an imminent retry', async () => {
    const { list, listingId, uow } = await published();
    const snapshot = uow.listings.rows.get(listingId);
    if (!snapshot) throw new Error('published listing missing');
    const listing = Listing.restore(snapshot);
    listing.recordFailure(
      'El portal no respondió. Se vuelve a intentar en unos minutos.',
      new Date(NOW),
    );
    uow.listings.rows.set(listingId, listing.toSnapshot());

    const view = unwrap(await list.execute({ propertyId: LISTED_PROPERTY_ID }, AGENT));
    expect(view.listings).toMatchObject([
      { id: listingId, lastError: 'El portal no respondió.', automaticRetry: 'daily' },
    ]);
  });

  it('offers no portal while the account is disabled', async () => {
    const { list, uow } = setup();
    uow.accounts.rows.set('mercadolibre', connectedAccount(false));
    expect(unwrap(await list.execute({ propertyId: LISTED_PROPERTY_ID }, AGENT)).portals).toEqual(
      [],
    );
  });

  it('lets account managers see it without publishing', async () => {
    const { list } = setup();
    const manager = Actor.user('admin-2', ['portals:manage']);
    expect(unwrap(await list.execute({ propertyId: LISTED_PROPERTY_ID }, manager)).canPublish).toBe(
      false,
    );
  });

  it('lets whoever only reads the portals see it without publishing', async () => {
    const { list } = setup();
    const reader = Actor.user('agent-3', ['portals:read']);
    expect(unwrap(await list.execute({ propertyId: LISTED_PROPERTY_ID }, reader)).canPublish).toBe(
      false,
    );
  });

  it('requires a portals permission', async () => {
    const { list } = setup();
    expect(unwrapErr(await list.execute({ propertyId: LISTED_PROPERTY_ID }, VIEWER))).toEqual({
      type: 'Forbidden',
    });
  });
});
