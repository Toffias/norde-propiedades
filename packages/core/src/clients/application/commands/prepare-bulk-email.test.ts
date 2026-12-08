import { describe, expect, it } from 'vitest';

import { InMemoryCompanySettingsRepository } from '../../../settings/testing';
import { Actor } from '../../../shared';
import { FixedClock, SequentialIdGenerator, unwrap, unwrapErr } from '../../../shared/testing';
import {
  AGENT_ID,
  BRANCH_ID,
  FakeSharedListingTokens,
  InMemoryClientAgents,
  InMemoryClientListings,
  InMemoryClientsUnitOfWork,
  InMemoryPropertyProfiles,
  InMemoryPublicListings,
  OTHER_AGENT_ID,
  OTHER_BRANCH_ID,
  OTHER_PROPERTY_ID,
  PROPERTY_ID,
  seedClient,
  seedOpportunity,
  TEST_OUTSIDER,
} from '../../testing';

import { PrepareBulkEmail } from './prepare-bulk-email';

const SITE = 'https://norde.com.ar';
const TEST_AGENT = Actor.user(AGENT_ID, [
  'clients:read',
  'clients:update',
  'properties:read',
]).withBranch(BRANCH_ID);

function setup(options: { readonly siteUrl?: string | undefined } = {}) {
  const uow = new InMemoryClientsUnitOfWork();
  const publicListings = new InMemoryPublicListings();
  const prepare = new PrepareBulkEmail({
    uow,
    listings: new InMemoryClientListings(),
    profiles: new InMemoryPropertyProfiles(),
    publicListings,
    tokens: new FakeSharedListingTokens(),
    settings: new InMemoryCompanySettingsRepository(),
    agents: new InMemoryClientAgents(),
    siteUrl: 'siteUrl' in options ? options.siteUrl : SITE,
    ids: new SequentialIdGenerator(),
    clock: new FixedClock('2026-03-01T12:00:00Z'),
  });
  return { uow, publicListings, prepare };
}

describe('PrepareBulkEmail', () => {
  it('returns the draft for the mail app and records one send per contact', async () => {
    const { uow, prepare } = setup();
    const ana = await seedClient(uow, { name: 'Ana Pérez', emails: ['ana@example.com'] });
    const juan = await seedClient(uow, { name: 'Juan Gómez', emails: ['juan@example.com'] });
    const opportunity = await seedOpportunity(uow, ana);

    const output = unwrap(
      await prepare.execute(
        {
          clientIds: [ana.id, juan.id],
          propertyIds: [PROPERTY_ID, OTHER_PROPERTY_ID],
          subject: 'Opciones de [[nombre_empresa]]',
          message: 'Hola [[primer_nombre_contacto]], soy [[nombre_asesor]].',
        },
        TEST_AGENT,
      ),
    );

    expect(output.bcc).toEqual(['ana@example.com', 'juan@example.com']);
    expect(output.skippedCount).toBe(0);
    expect(output.subject).toBe('Opciones de Norde Propiedades');
    expect(output.body).toContain('Hola , soy Camila.');
    expect(output.body).toContain(
      `Departamento 3 ambientes en Palermo\n${SITE}/propiedades/slug-${PROPERTY_ID}`,
    );
    expect(output.body).toContain(`${SITE}/propiedades/slug-${OTHER_PROPERTY_ID}`);

    const stored = [...uow.sharedListings.rows.values()];
    expect(stored).toMatchObject([
      { clientId: ana.id, opportunityId: opportunity.id, channel: 'email', sentBy: AGENT_ID },
      { clientId: juan.id, opportunityId: undefined, channel: 'email', sentBy: AGENT_ID },
    ]);
    expect(uow.activities.of(juan.id)).toMatchObject([
      { body: { kind: 'listing_sent', channel: 'email' } },
    ]);
    const sent = uow.audit.entries.filter((entry) => entry.action === 'client.listings_sent');
    expect(sent.map((entry) => entry.clientIds)).toEqual([[ana.id], [juan.id]]);
    expect(sent[1]?.changes).toEqual({
      sharedListingId: { before: null, after: stored[1]?.id },
      channel: { before: null, after: 'email' },
      propertyIds: { before: null, after: [PROPERTY_ID, OTHER_PROPERTY_ID] },
    });
    expect(JSON.stringify(uow.audit.entries)).not.toContain('example.com');
  });

  it('skips the contacts without email, in the trash, of others or masked owners', async () => {
    const { uow, prepare } = setup();
    const ana = await seedClient(uow, { emails: ['ana@example.com'] });
    const noEmail = await seedClient(uow);
    const deleted = await seedClient(uow, { emails: ['b@example.com'], deleted: true });
    const others = await seedClient(uow, {
      emails: ['c@example.com'],
      agentId: OTHER_AGENT_ID,
      branchId: OTHER_BRANCH_ID,
    });
    const owner = await seedClient(uow, {
      emails: ['d@example.com'],
      clientTypes: ['owner_seller'],
    });

    const output = unwrap(
      await prepare.execute(
        {
          clientIds: [ana.id, noEmail.id, deleted.id, others.id, owner.id],
          propertyIds: [PROPERTY_ID],
        },
        TEST_AGENT,
      ),
    );

    expect(output.bcc).toEqual(['ana@example.com']);
    expect(output.skippedCount).toBe(4);
    expect([...uow.sharedListings.rows.values()].map((row) => row.clientId)).toEqual([ana.id]);
  });

  it('fails without any contact to write to, and records nothing', async () => {
    const { uow, prepare } = setup();
    const noEmail = await seedClient(uow);

    expect(
      unwrapErr(
        await prepare.execute({ clientIds: [noEmail.id], propertyIds: [PROPERTY_ID] }, TEST_AGENT),
      ),
    ).toEqual({ type: 'NoRecipient', channel: 'email' });
    expect(uow.sharedListings.rows.size).toBe(0);
  });

  it('rejects properties the site does not show', async () => {
    const { uow, publicListings, prepare } = setup();
    const ana = await seedClient(uow, { emails: ['ana@example.com'] });
    publicListings.hidden = [OTHER_PROPERTY_ID];

    expect(
      unwrapErr(
        await prepare.execute(
          { clientIds: [ana.id], propertyIds: [PROPERTY_ID, OTHER_PROPERTY_ID] },
          TEST_AGENT,
        ),
      ),
    ).toEqual({ type: 'ListingNotPublic', codes: ['NOR-002'] });
  });

  it('needs the site URL', async () => {
    const { uow, prepare } = setup({ siteUrl: undefined });
    const ana = await seedClient(uow, { emails: ['ana@example.com'] });

    expect(
      unwrapErr(
        await prepare.execute({ clientIds: [ana.id], propertyIds: [PROPERTY_ID] }, TEST_AGENT),
      ),
    ).toEqual({ type: 'SendingNotConfigured' });
  });

  it('needs clients:update', async () => {
    const { uow, prepare } = setup();
    const ana = await seedClient(uow, { emails: ['ana@example.com'] });

    expect(
      unwrapErr(
        await prepare.execute({ clientIds: [ana.id], propertyIds: [PROPERTY_ID] }, TEST_OUTSIDER),
      ),
    ).toEqual({ type: 'Forbidden' });
  });
});
