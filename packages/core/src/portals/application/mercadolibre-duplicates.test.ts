import { describe, expect, it } from 'vitest';

import { Actor } from '../../shared';
import { FixedClock, SequentialIdGenerator, unwrap, unwrapErr } from '../../shared/testing';
import { PortalAccount } from '../domain/portal-account';
import {
  FakeDevelopmentListingSourceReader,
  FakeListingSourceReader,
  FakePortalAccountDirectory,
  FakePortalConnector,
  FakePortalListingCatalog,
  InMemoryPortalsUnitOfWork,
  LISTED_PROPERTY_ID,
  listingSource,
  remoteListing,
} from '../testing';
import { RequestPublication } from './commands/request-publication';
import { SyncListing } from './commands/sync-listing';

// MercadoLibre: no publicar encima de los avisos que Tokko ya tiene online con el código de la
// propiedad (#199). Coincidir el código no alcanza para elegir uno: se muestran y decide el usuario.

const AGENT = Actor.user('agent-1', ['portals:publish']);
const NOW = '2026-12-12T12:00:00.000Z';
const SALE = { propertyId: LISTED_PROPERTY_ID, portal: 'mercadolibre', operation: 'sale' } as const;

const TOKKO_SALE = remoteListing({
  remoteId: 'MLA3786970020',
  code: 'MLA3786970020',
  reference: 'DEP0001',
  title: 'Departamento en venta en Palermo',
  operation: 'sale',
  listingType: 'simple',
  plan: undefined,
  permalink: 'https://departamento.mercadolibre.com.ar/MLA-3786970020-venta-_JM',
});

function setup() {
  const uow = new InMemoryPortalsUnitOfWork();
  const account = PortalAccount.notConnected('mercadolibre');
  unwrap(
    account.connect(
      {
        externalAccountId: '781149187',
        accountName: 'NORDE',
        connectedAt: new Date(NOW),
        connectedBy: 'admin-1',
      },
      [],
      false,
    ),
  );
  unwrap(account.enable());
  uow.accounts.rows.set('mercadolibre', account.toSnapshot());
  const reader = new FakeListingSourceReader();
  reader.sources.set(
    LISTED_PROPERTY_ID,
    listingSource({
      operations: [
        { operation: 'sale', currency: 'USD', priceCents: 12_000_000n, priceOnRequest: false },
        { operation: 'rent', currency: 'ARS', priceCents: 70_000_000n, priceOnRequest: false },
      ],
    }),
  );
  const connector = new FakePortalConnector();
  const catalog = new FakePortalListingCatalog();
  const clock = new FixedClock(NOW);
  return {
    uow,
    connector,
    catalog,
    request: new RequestPublication({
      uow,
      reader,
      connector,
      directory: new FakePortalAccountDirectory(),
      catalog,
      ids: new SequentialIdGenerator(),
      clock,
    }),
    sync: new SyncListing({
      uow,
      reader,
      developments: new FakeDevelopmentListingSourceReader(),
      connector,
      clock,
    }),
  };
}

describe('RequestPublication on MercadoLibre with listings Tokko has online', () => {
  it('stops and lists every listing of that operation another system has online', async () => {
    const { request, catalog, uow, connector } = setup();
    const gold = {
      ...TOKKO_SALE,
      remoteId: 'MLA2211849985',
      code: 'MLA2211849985',
      listingType: 'featured' as const,
      paused: true,
    };
    catalog.listings = [TOKKO_SALE, gold];

    expect(unwrapErr(await request.execute(SALE, AGENT))).toEqual({
      type: 'ListingAlreadyOnPortal',
      listings: [
        {
          remoteId: 'MLA3786970020',
          title: 'Departamento en venta en Palermo',
          operation: 'sale',
          listingType: 'simple',
          plan: undefined,
          permalink: TOKKO_SALE.permalink,
          paused: false,
        },
        {
          remoteId: 'MLA2211849985',
          title: 'Departamento en venta en Palermo',
          operation: 'sale',
          listingType: 'featured',
          plan: undefined,
          permalink: TOKKO_SALE.permalink,
          paused: true,
        },
      ],
    });
    expect(uow.listings.rows.size).toBe(0);
    expect(uow.audit.entries).toHaveLength(0);
    expect(connector.calls).toHaveLength(0);
  });

  it('does not stop a rent publication for a sale listing with the same code', async () => {
    const { request, catalog } = setup();
    catalog.listings = [TOKKO_SALE];

    const { listingId } = unwrap(await request.execute({ ...SALE, operation: 'rent' }, AGENT));
    expect(listingId).toBeDefined();
  });

  it('stops for a listing whose operation the portal does not report', async () => {
    const { request, catalog } = setup();
    catalog.listings = [{ ...TOKKO_SALE, operation: undefined }];

    expect(unwrapErr(await request.execute(SALE, AGENT)).type).toBe('ListingAlreadyOnPortal');
  });

  it('does not take its own linked listing for one of another system', async () => {
    const { request, catalog, uow, connector, sync } = setup();
    const { listingId } = unwrap(await request.execute({ ...SALE, operation: 'rent' }, AGENT));
    unwrap(await sync.execute({ listingId }, Actor.system('portal-sync', ['portals:sync'])));
    const own = uow.listings.rows.get(listingId);
    expect(own?.externalId).toBeDefined();
    catalog.listings = [{ ...TOKKO_SALE, code: own?.externalId, operation: undefined }];

    // El propio frena por "ya publicada" de la operación, no por el de otro sistema.
    expect(unwrapErr(await request.execute({ ...SALE, operation: 'rent' }, AGENT)).type).toBe(
      'ListingAlreadyExists',
    );
    expect(connector.calls.length).toBeGreaterThan(0);
  });

  it('publishes an additional listing when asked to, and records the decision', async () => {
    const { request, catalog, uow } = setup();
    catalog.listings = [TOKKO_SALE];

    const { listingId } = unwrap(await request.execute({ ...SALE, allowDuplicate: true }, AGENT));

    expect(uow.listings.rows.get(listingId)?.status).toBe('pending');
    const [entry] = uow.audit.entries;
    expect(entry?.changes?.[`listings.${listingId}`]).toEqual({
      before: null,
      after: {
        listingId,
        portal: 'mercadolibre',
        operation: 'sale',
        listingType: 'simple',
        externalId: null,
        allowDuplicate: true,
      },
    });
  });

  it('does not record the decision when nothing was skipped', async () => {
    const { request, uow } = setup();
    const { listingId } = unwrap(await request.execute(SALE, AGENT));
    const [entry] = uow.audit.entries;
    expect(entry?.changes?.[`listings.${listingId}`]?.after).not.toHaveProperty('allowDuplicate');
  });

  it('tells a failed read apart from finding nothing', async () => {
    const { request, catalog, uow } = setup();
    catalog.failWith = { type: 'PortalUnavailable' };

    expect(unwrapErr(await request.execute(SALE, AGENT))).toEqual({
      type: 'ListingsCheckUnavailable',
    });
    expect(uow.listings.rows.size).toBe(0);

    const { listingId } = unwrap(await request.execute({ ...SALE, allowDuplicate: true }, AGENT));
    expect(uow.listings.rows.has(listingId)).toBe(true);
  });

  it('asks to reconnect when the account has no credentials', async () => {
    const { request, catalog } = setup();
    catalog.failWith = { type: 'PortalNotConfigured' };
    expect(unwrapErr(await request.execute(SALE, AGENT))).toEqual({
      type: 'PortalNotConfigured',
    });
  });

  it('still requires permission to publish', async () => {
    const { request } = setup();
    expect(unwrapErr(await request.execute(SALE, Actor.user('agent-2', [])))).toEqual({
      type: 'Forbidden',
    });
  });
});
