import type { PortalAccountDirectory, PortalCredit } from '@norde/core/portals';
import { ok } from '@norde/core/shared';
import { unwrap, unwrapErr } from '@norde/core/shared/testing';
import { describe, expect, it } from 'vitest';

import { PortalAccountDirectoriesByProvider } from './portal-account-directories';

const credit = (plan: string): PortalCredit => ({
  plan,
  available: 1,
  unlimited: false,
  contracted: 1,
  publishes: 'property',
});

describe('PortalAccountDirectoriesByProvider', () => {
  const zonaprop: PortalAccountDirectory = {
    find: () => Promise.resolve(ok({ externalAccountId: '17310373', accountName: 'Norde' })),
    credits: () => Promise.resolve(ok([credit('SIMPLE')])),
  };
  const directory = new PortalAccountDirectoriesByProvider({
    zonaprop,
    mercadolibre: { credits: () => Promise.resolve(ok([credit('silver')])) },
  });
  const account = { externalAccountId: '1' };

  it('reads the credits from the provider of the portal', async () => {
    expect(unwrap(await directory.credits({ ...account, portal: 'zonaprop' }))[0]?.plan).toBe(
      'SIMPLE',
    );
    expect(unwrap(await directory.credits({ ...account, portal: 'mercadolibre' }))[0]?.plan).toBe(
      'silver',
    );
  });

  it('finds accounts by their code only in Zonaprop', async () => {
    expect(unwrap(await directory.find({ portal: 'zonaprop', accountCode: '17310373' }))).toEqual({
      externalAccountId: '17310373',
      accountName: 'Norde',
    });
    expect(unwrapErr(await directory.find({ portal: 'mercadolibre', accountCode: 'x' }))).toEqual({
      type: 'PortalAccountNotFound',
    });
  });
});
