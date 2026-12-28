import { describe, expect, it } from 'vitest';

import { unwrap, unwrapErr } from '../../shared/testing';

import {
  PORTAL_CATALOG,
  isPortalId,
  listingTypeOfPlan,
  portalPublishes,
  requestedPlan,
  type PortalId,
} from './portal';
import { PortalAccount, type PortalConnection } from './portal-account';

const AT = new Date('2026-10-05T12:00:00Z');

function connection(externalAccountId: string, accountName = 'NORDEPROP'): PortalConnection {
  return { externalAccountId, accountName, connectedAt: AT, connectedBy: 'user-1' };
}

function connected(portal: PortalId, externalAccountId: string) {
  const account = PortalAccount.notConnected(portal);
  unwrap(account.connect(connection(externalAccountId), [], false));
  return account;
}

describe('portal catalog', () => {
  it('publishes properties through MercadoLibre and developments through its other account', () => {
    expect(portalPublishes('mercadolibre', 'property')).toBe(true);
    expect(portalPublishes('mercadolibre', 'development')).toBe(false);
    expect(portalPublishes('mercadolibre_developments', 'development')).toBe(true);
    expect(portalPublishes('mercadolibre_developments', 'property')).toBe(false);
  });

  it('connects MercadoLibre by OAuth and Zonaprop by its account code', () => {
    expect(PORTAL_CATALOG.mercadolibre.connection).toBe('oauth');
    expect(PORTAL_CATALOG.mercadolibre_developments.connection).toBe('oauth');
    expect(PORTAL_CATALOG.zonaprop.connection).toBe('account_code');
  });

  it('publishes Zonaprop properties in a single listing with a plan, and developments', () => {
    expect(portalPublishes('zonaprop', 'property')).toBe(true);
    expect(portalPublishes('zonaprop', 'development')).toBe(true);
    expect(PORTAL_CATALOG.zonaprop).toMatchObject({ listingScope: 'property', choosesPlan: true });
    expect(PORTAL_CATALOG.mercadolibre).toMatchObject({
      listingScope: 'operation',
      choosesPlan: true,
    });
  });

  it('chooses the MercadoLibre listing type as its plan', () => {
    expect(listingTypeOfPlan('mercadolibre', 'silver')).toBe('simple');
    expect(listingTypeOfPlan('mercadolibre', 'gold')).toBe('featured');
    expect(listingTypeOfPlan('mercadolibre', 'gold_special')).toBe('featured');
    expect(listingTypeOfPlan('mercadolibre', 'gold_premium')).toBe('featured');
    expect(listingTypeOfPlan('mercadolibre', undefined)).toBeUndefined();
    // En Zonaprop el plan no define simple o destacado.
    expect(listingTypeOfPlan('zonaprop', 'HOME')).toBeUndefined();
    expect(requestedPlan('mercadolibre', { plan: undefined, listingType: 'simple' })).toBe(
      'silver',
    );
    expect(requestedPlan('mercadolibre', { plan: undefined, listingType: 'featured' })).toBe(
      undefined,
    );
    expect(requestedPlan('mercadolibre', { plan: 'gold', listingType: 'simple' })).toBe('gold');
    expect(requestedPlan('zonaprop', { plan: undefined, listingType: 'simple' })).toBeUndefined();
    // Reactivar un aviso pausado consume crédito solo en Zonaprop.
    expect(PORTAL_CATALOG.mercadolibre.resumeConsumesCredit).toBe(false);
    expect(PORTAL_CATALOG.zonaprop.resumeConsumesCredit).toBe(true);
  });

  it('recognizes only known portals', () => {
    expect(isPortalId('mercadolibre')).toBe(true);
    expect(isPortalId('zonaprop')).toBe(true);
    expect(isPortalId('argenprop')).toBe(false);
  });
});

describe('PortalAccount', () => {
  it('starts disconnected and disabled', () => {
    const account = PortalAccount.notConnected('mercadolibre');
    expect(account.isConnected).toBe(false);
    expect(account.toSnapshot()).toEqual({
      portal: 'mercadolibre',
      isEnabled: false,
      connection: undefined,
    });
  });

  it('connects an account and keeps its data', () => {
    const account = PortalAccount.notConnected('mercadolibre');
    unwrap(account.connect(connection('123'), [], false));
    expect(account.toSnapshot().connection).toEqual(connection('123'));
  });

  it('replaces the previous account when it reconnects', () => {
    const account = connected('mercadolibre', '123');
    unwrap(account.connect(connection('456', 'OTRA'), [], false));
    expect(account.toSnapshot().connection?.externalAccountId).toBe('456');
  });

  it('rejects the account already connected to the other MercadoLibre account', () => {
    const properties = connected('mercadolibre', '123');
    const developments = PortalAccount.notConnected('mercadolibre_developments');

    expect(unwrapErr(developments.connect(connection('123'), [properties], false))).toEqual({
      type: 'PortalAccountInUse',
      portal: 'mercadolibre',
    });
    expect(developments.isConnected).toBe(false);
  });

  it('allows the same external ID on accounts of different providers', () => {
    const mercadolibre = connected('mercadolibre', '123');
    const zonaprop = PortalAccount.notConnected('zonaprop');

    unwrap(zonaprop.connect(connection('123'), [mercadolibre], false));
    expect(zonaprop.isConnected).toBe(true);
  });

  it('ignores itself when it reconnects the same account', () => {
    const account = connected('mercadolibre', '123');
    unwrap(account.connect(connection('123'), [account], false));
    expect(account.isConnected).toBe(true);
  });

  it('does not connect another portal account while the listings of the previous one are live', () => {
    const account = connected('mercadolibre', '123');
    expect(unwrapErr(account.connect(connection('456'), [], true))).toEqual({
      type: 'PortalAccountChanged',
    });
    expect(account.toSnapshot().connection?.externalAccountId).toBe('123');
    unwrap(account.connect(connection('123'), [], true));
  });

  it('remembers the disconnected account while its listings are live', () => {
    const account = connected('mercadolibre', '123');
    unwrap(account.disconnect());
    expect(account.toSnapshot().formerExternalAccountId).toBe('123');

    expect(unwrapErr(account.connect(connection('456'), [], true)).type).toBe(
      'PortalAccountChanged',
    );
    unwrap(account.connect(connection('456'), [], false));
    expect(account.toSnapshot().formerExternalAccountId).toBeUndefined();
  });

  it('asks to reconnect once the portal rejects the credentials, until it reconnects', () => {
    const account = connected('mercadolibre', '123');
    expect(account.rejectCredentials(AT)).toBe(true);
    expect(account.rejectCredentials(AT)).toBe(false);
    expect(account.needsReconnect).toBe(true);

    unwrap(account.connect(connection('123'), [], true));
    expect(account.needsReconnect).toBe(false);
    expect(PortalAccount.notConnected('zonaprop').rejectCredentials(AT)).toBe(false);
  });

  it('enables only a connected account', () => {
    const account = PortalAccount.notConnected('mercadolibre');
    expect(unwrapErr(account.enable())).toEqual({ type: 'PortalNotConnected' });

    unwrap(account.connect(connection('123'), [], false));
    unwrap(account.enable());
    expect(account.toSnapshot().isEnabled).toBe(true);

    account.disable();
    expect(account.toSnapshot().isEnabled).toBe(false);
  });

  it('does not publish while disconnected, but remembers it was enabled', () => {
    const account = connected('mercadolibre', '123');
    unwrap(account.enable());

    unwrap(account.disconnect());

    expect(account.canPublish).toBe(false);
    expect(account.toSnapshot()).toEqual({
      portal: 'mercadolibre',
      isEnabled: true,
      connection: undefined,
      formerExternalAccountId: '123',
    });
  });

  it('comes back enabled when it reconnects the same portal account', () => {
    const account = connected('mercadolibre', '123');
    unwrap(account.enable());
    unwrap(account.disconnect());

    unwrap(account.connect(connection('123'), [], true));

    expect(account.canPublish).toBe(true);
  });

  it('starts disabled when it connects another portal account', () => {
    const account = connected('mercadolibre', '123');
    unwrap(account.enable());
    unwrap(account.disconnect());

    unwrap(account.connect(connection('456'), [], false));

    expect(account.canPublish).toBe(false);
  });

  it('cannot disconnect an account that is not connected', () => {
    expect(unwrapErr(PortalAccount.notConnected('mercadolibre').disconnect())).toEqual({
      type: 'PortalNotConnected',
    });
  });
});

describe('PortalAccount leads cursor', () => {
  const NOW = new Date('2026-10-16T12:00:00.000Z');
  const DAY = 24 * 60 * 60 * 1000;
  const days = (n: number) => new Date(NOW.getTime() - n * DAY);

  it('reads the last two days, or from the last complete pull up to two weeks back', () => {
    const account = PortalAccount.notConnected('zonaprop');
    expect(account.leadsSince(NOW)).toEqual(days(2));
    account.recordLeadsPulled(new Date(NOW.getTime() - 60_000));
    expect(account.leadsSince(NOW)).toEqual(days(2));
    account.recordLeadsPulled(days(5));
    expect(account.leadsSince(NOW)).toEqual(days(5));
    account.recordLeadsPulled(days(30));
    expect(account.leadsSince(NOW)).toEqual(days(14));
  });

  it('starts over when another portal account is connected', () => {
    const account = PortalAccount.notConnected('zonaprop');
    const connection = {
      externalAccountId: '1',
      accountName: 'Norde',
      connectedAt: NOW,
      connectedBy: 'admin-1',
    };
    unwrap(account.connect(connection, [], false));
    account.recordLeadsPulled(days(5));
    unwrap(account.connect(connection, [], false));
    expect(account.toSnapshot().leadsPulledAt).toEqual(days(5));
    unwrap(account.connect({ ...connection, externalAccountId: '2' }, [], false));
    expect(account.toSnapshot().leadsPulledAt).toBeUndefined();
  });
});
