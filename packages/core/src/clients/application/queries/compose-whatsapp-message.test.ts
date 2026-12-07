import { describe, expect, it } from 'vitest';

import { InMemoryCompanySettingsRepository } from '../../../settings/testing';
import { Actor } from '../../../shared';
import { unwrap, unwrapErr } from '../../../shared/testing';
import {
  AGENT_ID,
  BRANCH_ID,
  InMemoryClientAgents,
  InMemoryClientListings,
  InMemoryClientsUnitOfWork,
  InMemoryPublicListings,
  OTHER_PROPERTY_ID,
  PROPERTY_ID,
  seedClient,
  TEST_OTHER_AGENT,
  TEST_OUTSIDER,
} from '../../testing';

import { ComposeWhatsappMessage } from './compose-whatsapp-message';

const SITE = 'https://norde.com.ar';
const TEST_AGENT = Actor.user(AGENT_ID, ['clients:read', 'properties:read']).withBranch(BRANCH_ID);

async function setup(options: { readonly siteUrl?: string | undefined } = {}) {
  const uow = new InMemoryClientsUnitOfWork();
  const client = await seedClient(uow, { phones: ['+5491166899124', '+5491155554444'] });
  const publicListings = new InMemoryPublicListings();
  const compose = new ComposeWhatsappMessage({
    uow,
    listings: new InMemoryClientListings(),
    publicListings,
    settings: new InMemoryCompanySettingsRepository(),
    agents: new InMemoryClientAgents(),
    siteUrl: 'siteUrl' in options ? options.siteUrl : SITE,
  });
  return { uow, client, publicListings, compose };
}

/** El texto que quedó en el link, ya decodificado. */
function textOf(url: string): string {
  return new URL(url.replace('whatsapp://send', 'https://x/send')).searchParams.get('text') ?? '';
}

describe('ComposeWhatsappMessage', () => {
  it('opens the desktop app with the message and the variables filled in', async () => {
    const { client, compose } = await setup();

    const output = unwrap(
      await compose.execute(
        {
          clientId: client.id,
          message: 'Hola [[primer_nombre_contacto]], soy [[nombre_asesor]].',
          app: 'desktop',
        },
        TEST_AGENT,
      ),
    );

    expect(output.url.startsWith('whatsapp://send?phone=5491166899124&text=')).toBe(true);
    expect(textOf(output.url)).toBe('Hola Ana, soy Camila.');
  });

  it('opens WhatsApp Web to the chosen phone', async () => {
    const { client, compose } = await setup();

    const output = unwrap(
      await compose.execute(
        { clientId: client.id, phone: '+54 9 11 5555-4444', message: 'Hola', app: 'web' },
        TEST_AGENT,
      ),
    );

    expect(output.url).toBe('https://web.whatsapp.com/send?phone=5491155554444&text=Hola');
  });

  it('adds a link to the public page of each property, below the message', async () => {
    const { client, compose } = await setup();

    const output = unwrap(
      await compose.execute(
        {
          clientId: client.id,
          message: 'Te paso estas:',
          propertyIds: [PROPERTY_ID, OTHER_PROPERTY_ID],
          app: 'desktop',
        },
        TEST_AGENT,
      ),
    );

    expect(textOf(output.url)).toBe(
      [
        'Te paso estas:',
        `Departamento 3 ambientes en Palermo\n${SITE}/propiedades/slug-${PROPERTY_ID}`,
        `Departamento 3 ambientes en Palermo\n${SITE}/propiedades/slug-${OTHER_PROPERTY_ID}`,
      ].join('\n\n'),
    );
  });

  it('sends only the links when there is no message', async () => {
    const { client, compose } = await setup();

    const output = unwrap(
      await compose.execute(
        { clientId: client.id, message: '  ', propertyIds: [PROPERTY_ID], app: 'web' },
        TEST_AGENT,
      ),
    );

    expect(textOf(output.url)).toBe(
      `Departamento 3 ambientes en Palermo\n${SITE}/propiedades/slug-${PROPERTY_ID}`,
    );
  });

  it('rejects an empty message without properties', async () => {
    const { client, compose } = await setup();

    const error = unwrapErr(
      await compose.execute({ clientId: client.id, message: '', app: 'desktop' }, TEST_AGENT),
    );

    expect(error.type).toBe('EmptyWhatsappMessage');
  });

  it('rejects a property the site does not show', async () => {
    const { client, publicListings, compose } = await setup();
    publicListings.hidden = [OTHER_PROPERTY_ID];

    const error = unwrapErr(
      await compose.execute(
        {
          clientId: client.id,
          message: 'Hola',
          propertyIds: [PROPERTY_ID, OTHER_PROPERTY_ID],
          app: 'desktop',
        },
        TEST_AGENT,
      ),
    );

    expect(error).toEqual({ type: 'ListingNotPublic', codes: ['NOR-002'] });
  });

  it('rejects a property the actor cannot see', async () => {
    const { client, compose } = await setup();
    const noProperties = Actor.user(AGENT_ID, ['clients:read']).withBranch(BRANCH_ID);

    const error = unwrapErr(
      await compose.execute(
        { clientId: client.id, message: 'Hola', propertyIds: [PROPERTY_ID], app: 'desktop' },
        noProperties,
      ),
    );

    expect(error.type).toBe('ListingNotFound');
  });

  it('cannot add properties without the public site URL', async () => {
    const { client, compose } = await setup({ siteUrl: undefined });

    const error = unwrapErr(
      await compose.execute(
        { clientId: client.id, message: 'Hola', propertyIds: [PROPERTY_ID], app: 'desktop' },
        TEST_AGENT,
      ),
    );

    expect(error.type).toBe('SendingNotConfigured');
  });

  it('rejects a phone that is not the contact’s', async () => {
    const { client, compose } = await setup();

    const error = unwrapErr(
      await compose.execute(
        { clientId: client.id, phone: '+5491100000000', message: 'Hola', app: 'desktop' },
        TEST_AGENT,
      ),
    );

    expect(error).toEqual({ type: 'NoRecipient', channel: 'whatsapp' });
  });

  it('rejects a contact without phones', async () => {
    const { uow, compose } = await setup();
    const noPhone = await seedClient(uow, { phones: [], emails: ['ana@example.com'] });

    const error = unwrapErr(
      await compose.execute({ clientId: noPhone.id, message: 'Hola', app: 'desktop' }, TEST_AGENT),
    );

    expect(error.type).toBe('NoRecipient');
  });

  it('rejects a contact in the trash', async () => {
    const { uow, compose } = await setup();
    const deleted = await seedClient(uow, { deleted: true });

    const error = unwrapErr(
      await compose.execute({ clientId: deleted.id, message: 'Hola', app: 'desktop' }, TEST_AGENT),
    );

    expect(error.type).toBe('ClientInTrash');
  });

  it('returns ClientNotFound for an unknown contact', async () => {
    const { compose } = await setup();

    const error = unwrapErr(
      await compose.execute(
        { clientId: '00000000-0000-7000-8000-0000000000ff', message: 'Hola', app: 'desktop' },
        TEST_AGENT,
      ),
    );

    expect(error.type).toBe('ClientNotFound');
  });

  it('forbids an actor who cannot read contacts', async () => {
    const { client, compose } = await setup();

    const error = unwrapErr(
      await compose.execute(
        { clientId: client.id, message: 'Hola', app: 'desktop' },
        TEST_OUTSIDER,
      ),
    );

    expect(error.type).toBe('Forbidden');
  });

  it('forbids writing to another agent’s contact without read-all', async () => {
    const { client, compose } = await setup();

    const error = unwrapErr(
      await compose.execute(
        { clientId: client.id, message: 'Hola', app: 'desktop' },
        TEST_OTHER_AGENT,
      ),
    );

    expect(error.type).toBe('Forbidden');
  });

  it('forbids writing to an owner without permission to see owners’ contact data', async () => {
    const { uow, compose } = await setup();
    const owner = await seedClient(uow, { clientTypes: ['owner_seller'] });

    const denied = unwrapErr(
      await compose.execute({ clientId: owner.id, message: 'Hola', app: 'desktop' }, TEST_AGENT),
    );
    const allowed = await compose.execute(
      { clientId: owner.id, message: 'Hola', app: 'desktop' },
      Actor.user(AGENT_ID, ['clients:read', 'clients:read-owners']).withBranch(BRANCH_ID),
    );

    expect(denied.type).toBe('Forbidden');
    expect(allowed.isOk()).toBe(true);
  });

  it('rejects an invalid input', async () => {
    const { client, compose } = await setup();

    const error = unwrapErr(
      await compose.execute(
        // @ts-expect-error: una app que no existe, como podría llegar desde el cliente.
        { clientId: client.id, message: 'Hola', app: 'telegram' },
        TEST_AGENT,
      ),
    );

    expect(error.type).toBe('InvalidInput');
  });
});
