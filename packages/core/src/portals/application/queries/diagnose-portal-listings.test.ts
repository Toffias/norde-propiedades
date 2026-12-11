import { describe, expect, it } from 'vitest';

import { Actor, err, ok, type Result } from '../../../shared';
import { unwrap, unwrapErr } from '../../../shared/testing';
import { InMemoryPortalAccountRepository } from '../../testing';
import type { PortalUnavailableError } from '../ports/portal-authorizer';
import type { PortalCredentialsMissingError } from '../ports/portal-connector';
import type {
  PortalListingDiagnosis,
  PortalListingDiagnosticsReader,
} from '../ports/portal-listing-diagnostics';
import { DiagnosePortalListings } from './diagnose-portal-listings';

const ADMIN = Actor.user('admin-1', ['portals:manage']);
const PUBLISHER = Actor.user('agent-1', ['portals:publish', 'portals:read']);

const DIAGNOSIS: PortalListingDiagnosis = {
  items: [
    {
      externalId: 'MLA2354398509',
      found: true,
      item: { status: 'closed', sub_status: ['pack_quota_assigned'] },
      lastModeration: undefined,
      moderationRead: 'none' as const,
      probes: {},
    },
  ],
  packages: [{ id: 1, status: 'active' }],
  account: { status: { site_status: 'active' } },
  accountProbes: { applications: { status: 200, body: [] } },
};

class FakeDiagnosticsReader implements PortalListingDiagnosticsReader {
  readonly calls: Parameters<PortalListingDiagnosticsReader['diagnose']>[0][] = [];
  answer: Result<PortalListingDiagnosis, PortalUnavailableError | PortalCredentialsMissingError> =
    ok(DIAGNOSIS);

  diagnose(input: Parameters<PortalListingDiagnosticsReader['diagnose']>[0]) {
    this.calls.push(input);
    return Promise.resolve(this.answer);
  }
}

function setup(connected = true) {
  const accounts = new InMemoryPortalAccountRepository();
  if (connected) {
    accounts.rows.set('mercadolibre', {
      portal: 'mercadolibre',
      isEnabled: true,
      connection: {
        externalAccountId: '3773207548',
        accountName: 'NORDE',
        connectedAt: new Date('2026-12-01T12:00:00.000Z'),
        connectedBy: 'admin-1',
      },
    });
  }
  const reader = new FakeDiagnosticsReader();
  return { reader, diagnose: new DiagnosePortalListings({ accounts, reader }) };
}

describe('DiagnosePortalListings', () => {
  it('reads the listings and packages of the connected account, once per id', async () => {
    const { reader, diagnose } = setup();

    const view = unwrap(
      await diagnose.execute(
        { portal: 'mercadolibre', externalIds: ['MLA2354398509', ' MLA2354398509 '] },
        ADMIN,
      ),
    );

    expect(view).toEqual(DIAGNOSIS);
    expect(reader.calls).toEqual([
      {
        portal: 'mercadolibre',
        externalAccountId: '3773207548',
        externalIds: ['MLA2354398509'],
      },
    ]);
  });

  it('is only for whoever manages the portal accounts', async () => {
    const { reader, diagnose } = setup();

    const error = unwrapErr(
      await diagnose.execute({ portal: 'mercadolibre', externalIds: ['MLA1234567'] }, PUBLISHER),
    );

    expect(error).toEqual({ type: 'Forbidden' });
    expect(reader.calls).toHaveLength(0);
  });

  it('rejects ids that are not MercadoLibre items and more than five at once', async () => {
    const { diagnose } = setup();

    for (const externalIds of [['12345'], [], Array.from({ length: 6 }, () => 'MLA1234567')]) {
      const error = unwrapErr(
        await diagnose.execute({ portal: 'mercadolibre', externalIds }, ADMIN),
      );
      expect(error.type).toBe('ValidationFailed');
    }
  });

  it('needs a connected account', async () => {
    const { diagnose } = setup(false);

    const error = unwrapErr(
      await diagnose.execute({ portal: 'mercadolibre', externalIds: ['MLA1234567'] }, ADMIN),
    );

    expect(error).toEqual({ type: 'PortalNotConnected' });
  });

  it('only requests the extra probes for a single listing', async () => {
    const { reader, diagnose } = setup();
    const options = { includeSecondaryPictures: true, includeReferenceMatches: true };
    unwrap(
      await diagnose.execute(
        { portal: 'mercadolibre', externalIds: ['MLA2354398509'], ...options },
        ADMIN,
      ),
    );
    expect(reader.calls[0]).toMatchObject(options);

    const invalid = await diagnose.execute(
      { portal: 'mercadolibre', externalIds: ['MLA2354398509', 'MLA12345678'], ...options },
      ADMIN,
    );
    expect(unwrapErr(invalid).type).toBe('ValidationFailed');
    expect(reader.calls).toHaveLength(1);
  });

  it('passes on MercadoLibre not answering or asking to reconnect', async () => {
    const { reader, diagnose } = setup();
    reader.answer = err({ type: 'PortalCredentialsMissing' });

    const error = unwrapErr(
      await diagnose.execute({ portal: 'mercadolibre', externalIds: ['MLA1234567'] }, ADMIN),
    );

    expect(error).toEqual({ type: 'PortalCredentialsMissing' });
  });
});
