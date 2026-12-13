import {
  ConnectPortalAccount,
  ConnectPortalAccountWithCode,
  ReconcileListings,
  RequestDevelopmentPublication,
  RequestPublication,
  SetPortalAccountEnabled,
  SyncListing,
} from '@norde/core/portals';
import {
  FakeDevelopmentListingSourceReader,
  FakeListingSourceReader,
  FakePortalAuthorizer,
  FakePortalConnector,
  FakePortalListingCatalog,
  FakePortalListingStateReader,
  LISTED_DEVELOPMENT_ID,
  LISTED_PROPERTY_ID,
  developmentListingSource,
  listingSource,
  FakePortalAccountDirectory,
} from '@norde/core/portals/testing';
import { Actor } from '@norde/core/shared';
import { FixedClock, unwrap } from '@norde/core/shared/testing';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { useTestDatabase } from '../../test/database';
import { AesGcmSecretCipher } from '../adapters/crypto/aes-gcm-secret-cipher';
import { MercadoLibreAuthorizer } from '../adapters/portals/mercadolibre/mercadolibre-authorizer';
import { listingPermalink } from '../adapters/portals/zonaprop/zonaprop-listing';
import { auditLog, outbox, portalAccounts, portalListings } from '../db/schema';
import type { InfraLogger } from '../shared/logger';
import { UuidV7IdGenerator } from '../shared/uuid-v7-id-generator';

import { DrizzleListingRepository } from './drizzle-listing-repository';
import { DrizzlePortalAdLookup } from './drizzle-portal-ad-lookup';
import { DrizzlePortalListingCountsQuery } from './drizzle-portal-listing-counts-query';
import { MercadoLibreTokens } from './mercadolibre-tokens';
import { createPortalsUnitOfWork } from './portals-unit-of-work';

const NO_UNREAD = { unread: 0, unreadByCause: {}, unreadIds: [] };

const db = useTestDatabase();
const ids = new UuidV7IdGenerator();
const clock = new FixedClock('2026-10-06T12:00:00Z');
const cipher = new AesGcmSecretCipher(Buffer.alloc(32, 5).toString('base64')); // gitleaks:allow
const ADMIN = Actor.user('01920000-0000-7000-8000-0000000000ad', ['portals:*']);
const PORTAL_SYNC = Actor.system('portal-sync', ['portals:sync']);
const SALE = { propertyId: LISTED_PROPERTY_ID, operation: 'sale' } as const;
const silent: InfraLogger = {
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

async function setup() {
  const uow = createPortalsUnitOfWork(db, { ids, clock, cipher });
  const authorizer = new FakePortalAuthorizer();
  unwrap(
    await new ConnectPortalAccount({ uow, authorizer, clock }).execute(
      {
        portal: 'mercadolibre',
        code: 'TG-code',
        state: 's',
        expectedState: 's',
        codeVerifier: 'v'.repeat(43),
      },
      ADMIN,
    ),
  );
  unwrap(
    await new SetPortalAccountEnabled({ uow }).execute(
      { portal: 'mercadolibre', enabled: true },
      ADMIN,
    ),
  );
  const reader = new FakeListingSourceReader();
  reader.sources.set(LISTED_PROPERTY_ID, listingSource());
  const developments = new FakeDevelopmentListingSourceReader();
  developments.sources.set(LISTED_DEVELOPMENT_ID, developmentListingSource());
  const connector = new FakePortalConnector();
  return {
    reader,
    connector,
    requestDevelopment: new RequestDevelopmentPublication({
      uow,
      developments,
      connector,
      directory: new FakePortalAccountDirectory(),
      ids,
      clock,
    }),
    listings: new DrizzleListingRepository(db, clock),
    request: new RequestPublication({
      uow,
      reader,
      connector,
      directory: new FakePortalAccountDirectory(),
      catalog: new FakePortalListingCatalog(),
      ids,
      clock,
    }),
    sync: new SyncListing({ uow, reader, developments, connector, clock }),
  };
}

async function connectZonaprop() {
  const uow = createPortalsUnitOfWork(db, { ids, clock, cipher });
  const directory = new FakePortalAccountDirectory();
  unwrap(
    await new ConnectPortalAccountWithCode({ uow, directory, clock }).execute(
      { portal: 'zonaprop', accountCode: '17310373' },
      ADMIN,
    ),
  );
  unwrap(
    await new SetPortalAccountEnabled({ uow }).execute(
      { portal: 'zonaprop', enabled: true },
      ADMIN,
    ),
  );
}

describe('portal listings (Postgres)', () => {
  it('publishes, syncs and stores the listing with its outbox event and audit', async () => {
    const { request, sync, listings } = await setup();

    const { listingId } = unwrap(await request.execute(SALE, ADMIN));
    const events = await db.select().from(outbox).where(eq(outbox.aggregateId, listingId));
    expect(events.map((e) => e.eventType)).toEqual(['portals.listing_sync_requested']);

    expect(unwrap(await sync.execute({ listingId }, PORTAL_SYNC))).toBe('synced');

    const [row] = await db.select().from(portalListings).where(eq(portalListings.id, listingId));
    expect(row).toMatchObject({
      portal: 'mercadolibre',
      propertyId: LISTED_PROPERTY_ID,
      operation: 'sale',
      status: 'published',
      intent: 'active',
      externalId: 'MLA1',
      createdBy: ADMIN.id,
      updatedBy: 'system:portal-sync',
    });
    // La huella de las fotos que se mandaron (D-28) vuelve con la publicación.
    expect(row?.picturesHash).toMatch(/^[0-9a-f]+$/);
    const found = await listings.findForProperty(LISTED_PROPERTY_ID);
    expect(found.map((l) => l.toSnapshot().externalId)).toEqual(['MLA1']);
    expect(found[0]?.toSnapshot().picturesHash).toBe(row?.picturesHash);

    const audits = await db
      .select()
      .from(auditLog)
      .where(eq(auditLog.entityId, LISTED_PROPERTY_ID));
    expect(audits.map((a) => a.action)).toEqual([
      'property.portal_publish_requested',
      'property.portal_published',
    ]);
  });

  it('keeps one listing per portal, property and operation', async () => {
    const { request } = await setup();
    unwrap(await request.execute(SALE, ADMIN));
    const second = await request.execute(SALE, ADMIN);
    expect(second.isErr() && second.error.type).toBe('ListingAlreadyExists');
    const rows = await db.select().from(portalListings);
    expect(rows).toHaveLength(1);
  });

  it('serializes two syncs of the same listing: only one creates it in the portal', async () => {
    const { request, sync, connector } = await setup();
    const { listingId } = unwrap(await request.execute(SALE, ADMIN));

    const outcomes = await Promise.all([
      sync.execute({ listingId }, PORTAL_SYNC),
      sync.execute({ listingId }, PORTAL_SYNC),
    ]);

    expect(outcomes.map((o) => unwrap(o)).sort()).toEqual(['synced', 'unchanged']);
    expect(connector.calls.filter((c) => c.method === 'create')).toHaveLength(1);
  });

  it('finds the property of a live portal ad, by MercadoLibre item or Zonaprop link number', async () => {
    const { request, sync } = await setup();
    const { listingId } = unwrap(await request.execute(SALE, ADMIN));
    unwrap(await sync.execute({ listingId }, PORTAL_SYNC));
    const ads = new DrizzlePortalAdLookup(db);

    expect(await ads.propertyIdFor({ provider: 'mercadolibre', itemId: 'MLA1' })).toBe(
      LISTED_PROPERTY_ID,
    );
    expect(await ads.propertyIdFor({ provider: 'mercadolibre', itemId: 'MLA999' })).toBeUndefined();

    const now = clock.now();
    await db.insert(portalAccounts).values({
      portal: 'zonaprop',
      createdAt: now,
      updatedAt: now,
      createdBy: ADMIN.id,
      updatedBy: ADMIN.id,
    });
    await db
      .update(portalListings)
      .set({ portal: 'zonaprop', permalink: listingPermalink('54321678') })
      .where(eq(portalListings.id, listingId));
    expect(await ads.propertyIdFor({ provider: 'zonaprop', postingId: '54321678' })).toBe(
      LISTED_PROPERTY_ID,
    );

    await db
      .update(portalListings)
      .set({ status: 'unpublished' })
      .where(eq(portalListings.id, listingId));
    expect(
      await ads.propertyIdFor({ provider: 'zonaprop', postingId: '54321678' }),
    ).toBeUndefined();
  });

  it('finds listings by their portal id', async () => {
    const { request, sync, listings } = await setup();
    const { listingId } = unwrap(await request.execute(SALE, ADMIN));
    unwrap(await sync.execute({ listingId }, PORTAL_SYNC));

    const found = await listings.findByExternalIds('mercadolibre', ['MLA1', 'MLA999']);
    expect(found.map((l) => l.id)).toEqual([listingId]);
    expect(await listings.findByExternalIds('zonaprop', ['MLA1'])).toEqual([]);
    expect(await listings.findByExternalIds('mercadolibre', [])).toEqual([]);
  });

  it('reads the live listings of a portal in batches, after the given id', async () => {
    const { request, sync, listings } = await setup();
    const { listingId } = unwrap(await request.execute(SALE, ADMIN));
    expect(
      await listings.findLiveOnPortal('mercadolibre', { after: undefined, limit: 10 }),
    ).toEqual([]);
    unwrap(await sync.execute({ listingId }, PORTAL_SYNC));

    const live = await listings.findLiveOnPortal('mercadolibre', { after: undefined, limit: 10 });
    expect(live.map((l) => l.id)).toEqual([listingId]);
    expect(
      await listings.findLiveOnPortal('mercadolibre', { after: live[0]?.id, limit: 10 }),
    ).toEqual([]);
    expect(await listings.findLiveOnPortal('zonaprop', { after: undefined, limit: 10 })).toEqual(
      [],
    );
  });

  it('reconciles a listing the portal expired, with its audit', async () => {
    const { request, sync } = await setup();
    const { listingId } = unwrap(await request.execute(SALE, ADMIN));
    unwrap(await sync.execute({ listingId }, PORTAL_SYNC));
    const reader = new FakePortalListingStateReader();
    reader.remote.set('MLA1', { state: 'closed', reason: 'MercadoLibre venció el aviso.' });
    const uow = createPortalsUnitOfWork(db, { ids, clock, cipher });

    const outcome = unwrap(
      await new ReconcileListings({ uow, reader, clock }).execute(
        { portal: 'mercadolibre' },
        PORTAL_SYNC,
      ),
    );

    expect(outcome).toEqual({ checked: 1, changed: 1, retried: 0, ...NO_UNREAD });
    const [row] = await db.select().from(portalListings).where(eq(portalListings.id, listingId));
    expect(row).toMatchObject({
      status: 'unpublished',
      intent: 'closed',
      lastError: 'MercadoLibre venció el aviso.',
      updatedBy: 'system:portal-sync',
    });
    const audits = await db
      .select()
      .from(auditLog)
      .where(eq(auditLog.entityId, LISTED_PROPERTY_ID));
    expect(audits.map((a) => a.action)).toContain('property.portal_unpublished');
  });

  it('stores a Zonaprop listing of the whole property with its plan, only once', async () => {
    const { request, listings } = await setup();
    await connectZonaprop();
    const zonaprop = {
      propertyId: LISTED_PROPERTY_ID,
      portal: 'zonaprop',
      plan: 'SIMPLE',
    } as const;

    const { listingId } = unwrap(await request.execute(zonaprop, ADMIN));
    unwrap(await request.execute(SALE, ADMIN));

    const [row] = await db.select().from(portalListings).where(eq(portalListings.id, listingId));
    expect(row).toMatchObject({ portal: 'zonaprop', operation: null, plan: 'SIMPLE' });
    const found = await listings.findOne(
      'zonaprop',
      { kind: 'property', id: LISTED_PROPERTY_ID },
      undefined,
    );
    expect(found?.toSnapshot()).toMatchObject({
      id: listingId,
      operation: undefined,
      plan: 'SIMPLE',
    });
    expect(
      await listings.findOne('zonaprop', { kind: 'property', id: LISTED_PROPERTY_ID }, 'sale'),
    ).toBeUndefined();

    const again = await request.execute(zonaprop, ADMIN);
    expect(again.isErr() && again.error.type).toBe('ListingAlreadyExists');
    // La base tampoco deja dos avisos sin operación de la misma propiedad en el mismo portal.
    await expect(
      db.insert(portalListings).values({
        id: ids.next(),
        portal: 'zonaprop',
        propertyId: LISTED_PROPERTY_ID,
        createdAt: new Date(),
        updatedAt: new Date(),
        createdBy: ADMIN.id,
        updatedBy: ADMIN.id,
      }),
    ).rejects.toThrow();
  });

  it('stores the listing of a development, one per portal', async () => {
    const { requestDevelopment, sync, listings } = await setup();
    await connectZonaprop();
    const publish = {
      developmentId: LISTED_DEVELOPMENT_ID,
      portal: 'zonaprop',
      plan: 'DESARROLLOS_HOME',
    } as const;

    const { listingId } = unwrap(await requestDevelopment.execute(publish, ADMIN));
    unwrap(await sync.execute({ listingId }, PORTAL_SYNC));

    const [row] = await db.select().from(portalListings).where(eq(portalListings.id, listingId));
    expect(row).toMatchObject({
      portal: 'zonaprop',
      propertyId: null,
      developmentId: LISTED_DEVELOPMENT_ID,
      operation: null,
      plan: 'DESARROLLOS_HOME',
      status: 'published',
    });
    const owner = { kind: 'development', id: LISTED_DEVELOPMENT_ID } as const;
    expect((await listings.findOne('zonaprop', owner, undefined))?.id).toBe(listingId);
    expect((await listings.findForDevelopment(LISTED_DEVELOPMENT_ID)).map((l) => l.id)).toEqual([
      listingId,
    ]);
    expect(await listings.findForProperty(LISTED_DEVELOPMENT_ID)).toEqual([]);
    const [audit] = await db
      .select()
      .from(auditLog)
      .where(eq(auditLog.action, 'development.portal_publish_requested'));
    expect(audit).toMatchObject({ entityType: 'development', entityId: LISTED_DEVELOPMENT_ID });

    // La base no deja dos avisos del mismo emprendimiento en el mismo portal.
    await expect(
      db.insert(portalListings).values({
        id: ids.next(),
        portal: 'zonaprop',
        developmentId: LISTED_DEVELOPMENT_ID,
        createdAt: new Date(),
        updatedAt: new Date(),
        createdBy: ADMIN.id,
        updatedBy: ADMIN.id,
      }),
    ).rejects.toThrow();
  });
});

describe('DrizzlePortalListingCountsQuery (Postgres)', () => {
  it('counts the linked listings by portal, kind and status', async () => {
    await setup();
    await connectZonaprop();
    const row = (values: Partial<typeof portalListings.$inferInsert>) => ({
      id: ids.next(),
      portal: 'mercadolibre',
      propertyId: LISTED_PROPERTY_ID,
      operation: 'sale',
      status: 'published',
      externalId: `MLA${ids.next().slice(-8)}`,
      createdAt: new Date(),
      updatedAt: new Date(),
      createdBy: ADMIN.id,
      updatedBy: ADMIN.id,
      ...values,
    });
    await db.insert(portalListings).values([
      row({}),
      row({ operation: 'rent', status: 'paused' }),
      // Sin aviso todavía o dado de baja: no está vinculada.
      row({ operation: 'temporary_rent', status: 'pending', externalId: null }),
      row({ portal: 'zonaprop', operation: null, status: 'unpublished' }),
      row({
        portal: 'zonaprop',
        propertyId: null,
        developmentId: LISTED_DEVELOPMENT_ID,
        operation: null,
      }),
    ]);

    const counts = await new DrizzlePortalListingCountsQuery(db).countLinked();

    expect(
      [...counts].sort(
        (a, b) => a.portal.localeCompare(b.portal) || a.status.localeCompare(b.status),
      ),
    ).toEqual([
      { portal: 'mercadolibre', ownerKind: 'property', status: 'paused', count: 1 },
      { portal: 'mercadolibre', ownerKind: 'property', status: 'published', count: 1 },
      { portal: 'zonaprop', ownerKind: 'development', status: 'published', count: 1 },
    ]);
  });
});

describe('MercadoLibreTokens (Postgres)', () => {
  async function connected(expiresAt: string) {
    const uow = createPortalsUnitOfWork(db, { ids, clock, cipher });
    const authorizer = new FakePortalAuthorizer();
    authorizer.grant = {
      ...authorizer.grant,
      credentials: {
        accessToken: 'APP_USR-old',
        refreshToken: 'TG-old',
        expiresAt: new Date(expiresAt),
      },
    };
    unwrap(
      await new ConnectPortalAccount({ uow, authorizer, clock }).execute(
        {
          portal: 'mercadolibre',
          code: 'TG-code',
          state: 's',
          expectedState: 's',
          codeVerifier: 'v'.repeat(43),
        },
        ADMIN,
      ),
    );
  }

  function tokens(responses: (() => Response)[]) {
    const refreshes: string[] = [];
    const fakeFetch: typeof fetch = (_input, init) => {
      const body = typeof init?.body === 'string' ? init.body : '';
      refreshes.push(new URLSearchParams(body).get('refresh_token') ?? '');
      const next = responses.shift();
      if (!next) throw new Error('Unexpected refresh');
      return Promise.resolve(next());
    };
    const authorizer = new MercadoLibreAuthorizer({
      app: { clientId: '1', clientSecret: 's', redirectUri: 'https://panel.test/cb' },
      clock,
      logger: silent,
      fetch: fakeFetch,
    });
    return {
      tokens: new MercadoLibreTokens({ db, cipher, authorizer, clock, logger: silent }),
      refreshes,
    };
  }

  it('uses the stored token while it is valid', async () => {
    await connected('2026-10-06T18:00:00Z');
    const { tokens: provider, refreshes } = tokens([]);
    expect(unwrap(await provider.accessToken('mercadolibre'))).toBe('APP_USR-old');
    expect(refreshes).toEqual([]);
  });

  it('refreshes once and stores the rotated refresh token, even with two jobs at once', async () => {
    await connected('2026-10-06T12:01:00Z');
    const rotated = {
      access_token: 'APP_USR-new',
      expires_in: 21600,
      user_id: 1,
      refresh_token: 'TG-new', // gitleaks:allow
    };
    const { tokens: provider, refreshes } = tokens([() => Response.json(rotated)]);

    const [first, second] = await Promise.all([
      provider.accessToken('mercadolibre'),
      provider.accessToken('mercadolibre'),
    ]);

    expect([unwrap(first), unwrap(second)]).toEqual(['APP_USR-new', 'APP_USR-new']);
    expect(refreshes).toEqual(['TG-old']);
  });

  it('asks to reconnect when MercadoLibre rejects the refresh token', async () => {
    await connected('2026-10-06T12:01:00Z');
    const { tokens: provider } = tokens([
      () => Response.json({ error: 'invalid_grant' }, { status: 400 }),
    ]);
    const result = await provider.accessToken('mercadolibre');
    expect(result.isErr() && result.error.type).toBe('PortalCredentialsMissing');
  });
});
