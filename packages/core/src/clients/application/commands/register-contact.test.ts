import { describe, expect, it } from 'vitest';

import { Actor } from '../../../shared';
import { FixedClock, SequentialIdGenerator, unwrap } from '../../../shared/testing';
import type { RegisterContactInput } from '../../contracts';
import {
  AGENT_ID,
  BRANCH_ID,
  InMemoryClientsUnitOfWork,
  InMemoryInquiryPropertyLookup,
  InMemorySavedSearchLocations,
  seedClient,
  stageFixtureId,
  registeredContact,
} from '../../testing';

import { RegisterContact } from './register-contact';

const agent = Actor.system('agent-ia', ['clients:create', 'inquiries:receive']);
const PROPERTY_ID = '00000000-0000-7000-8000-0000000000aa';
const MATADEROS_ID = '00000000-0000-7000-8000-0000000000b1';
const UNKNOWN_LOCATION_ID = '00000000-0000-7000-8000-0000000000b2';

function setup() {
  const uow = new InMemoryClientsUnitOfWork();
  const clock = new FixedClock('2026-03-01T10:00:00Z');
  const properties = new InMemoryInquiryPropertyLookup();
  const locations = new InMemorySavedSearchLocations(new Map([[MATADEROS_ID, 'Mataderos']]));
  const useCase = new RegisterContact({
    uow,
    properties,
    locations,
    ids: new SequentialIdGenerator(),
    clock,
  });
  return { uow, clock, properties, useCase };
}

function whatsappContact(overrides: Partial<RegisterContactInput> = {}): RegisterContactInput {
  return {
    channel: 'whatsapp',
    channelExternalId: '5491166899124',
    phone: '+5491166899124',
    name: 'Ana',
    opportunity: { type: 'rent', intent: 'visit', propertyId: PROPERTY_ID, note: 'Quiere visitar' },
    ...overrides,
  };
}

describe('RegisterContact', () => {
  it('registers a new client with an opportunity, events and audit', async () => {
    const { uow, useCase } = setup();

    const result = await useCase.execute(whatsappContact(), agent);

    expect(result.isOk() && result.value).toMatchObject({
      clientCreated: true,
      opportunityCreated: true,
    });
    expect(uow.clients.rows.size).toBe(1);
    const [opportunity] = [...uow.opportunities.rows.values()];
    expect(opportunity).toMatchObject({
      type: 'rent',
      intent: 'visit',
      status: 'new',
      originChannel: 'whatsapp',
      propertyId: PROPERTY_ID,
    });
    expect(uow.events.published.map((e) => e.type)).toEqual([
      'clients.client_registered',
      'clients.opportunity_created',
      'clients.inquiry_received',
    ]);
    expect(uow.audit.entries.map((e) => e.action)).toEqual([
      'client.registered',
      'opportunity.opened',
      'inquiry.received',
    ]);
    const [clientEntry, opportunityEntry] = uow.audit.entries;
    const clientId = registeredContact(result).clientId;
    expect(clientEntry).toEqual({
      kind: 'created',
      actorId: 'system:agent-ia',
      source: 'agent',
      action: 'client.registered',
      entityType: 'client',
      entityId: clientId,
      clientIds: [clientId],
      changes: {
        kind: { before: null, after: 'person' },
        name: { before: null, after: 'Ana' },
        phones: { before: null, after: [{ kind: 'mobile', number: '+5491166899124' }] },
      },
    });
    expect(opportunityEntry).toMatchObject({
      kind: 'created',
      clientIds: [clientId],
      changes: {
        clientId: { before: null, after: clientId },
        type: { before: null, after: 'rent' },
        status: { before: null, after: 'new' },
        propertyId: { before: null, after: PROPERTY_ID },
      },
    });
  });

  it('opens the opportunity in its editable stage and records it in the history', async () => {
    const { uow, useCase } = setup();

    await useCase.execute(whatsappContact(), agent);

    const [opportunity] = [...uow.opportunities.rows.values()];
    expect(opportunity).toMatchObject({ status: 'new', stageId: stageFixtureId(0) });
    expect(uow.opportunities.statusChanges).toEqual([
      expect.objectContaining({
        fromStatus: undefined,
        toStageId: stageFixtureId(0),
        toStatus: 'new',
        changedBy: 'system:agent-ia',
      }),
    ]);
  });

  it('uses the stage of the "on create" rule and inherits the agent of the client', async () => {
    const { uow, useCase } = setup();
    const contacted = stageFixtureId(1);
    uow.opportunitySettings.rules = { ...uow.opportunitySettings.rules, onCreate: contacted };
    await seedClient(uow, { agentId: 'agent-7', branchId: 'branch-7' });

    await useCase.execute(whatsappContact(), agent);

    const [opportunity] = [...uow.opportunities.rows.values()];
    expect(opportunity).toMatchObject({
      status: 'contacted',
      stageId: contacted,
      agentId: 'agent-7',
      branchId: 'branch-7',
    });
  });

  it('deduplicates by phone, even when written without the mobile 9', async () => {
    const { uow, useCase } = setup();
    await useCase.execute(whatsappContact(), agent);

    const result = await useCase.execute(
      {
        channel: 'web_form',
        channelExternalId: 'form-1',
        phone: '11 6689-9124',
        email: 'ana@mail.com',
        opportunity: { type: 'sale', intent: 'contact' },
      },
      agent,
    );

    expect(registeredContact(result).clientCreated).toBe(false);
    expect(uow.clients.rows.size).toBe(1);
    const [client] = [...uow.clients.rows.values()];
    expect(client?.channels.map((c) => c.channel)).toEqual(['whatsapp', 'web_form']);
    expect(client?.emails[0]?.email.value).toBe('ana@mail.com');
    expect(uow.opportunities.rows.size).toBe(2);
  });

  it('deduplicates by email when there is no phone match', async () => {
    const { uow, useCase } = setup();
    await useCase.execute(
      {
        channel: 'zonaprop',
        channelExternalId: 'lead-1',
        email: 'Ana@Mail.com',
        opportunity: { type: 'rent', intent: 'info' },
      },
      agent,
    );

    await useCase.execute(whatsappContact({ email: 'ana@mail.com' }), agent);

    expect(uow.clients.rows.size).toBe(1);
    expect([...uow.clients.rows.values()][0]?.phones[0]?.phone.e164).toBe('+5491166899124');
  });

  it('does not take the email of another client when the phone matches', async () => {
    const { uow, useCase } = setup();
    await useCase.execute(whatsappContact(), agent);
    await useCase.execute(
      {
        channel: 'zonaprop',
        channelExternalId: 'lead-1',
        email: 'bruno@mail.com',
        opportunity: { type: 'rent', intent: 'info' },
      },
      agent,
    );

    const result = await useCase.execute(
      {
        channel: 'web_form',
        channelExternalId: 'form-1',
        phone: '+5491166899124',
        email: 'bruno@mail.com',
        opportunity: { type: 'sale', intent: 'contact' },
      },
      agent,
    );

    expect(registeredContact(result).clientCreated).toBe(false);
    const withEmail = [...uow.clients.rows.values()].filter((c) =>
      c.emails.some((e) => e.email.value === 'bruno@mail.com'),
    );
    expect(withEmail).toHaveLength(1);
    const ana = [...uow.clients.rows.values()].find((c) => c.name === 'Ana');
    expect(ana?.channels.map((c) => c.channel)).toEqual(['whatsapp', 'web_form']);
    expect(ana?.emails).toEqual([]);
  });

  it('adds the request to the open opportunity about the same property', async () => {
    const { uow, useCase } = setup();
    await useCase.execute(
      whatsappContact({ opportunity: { type: 'rent', intent: 'info', propertyId: PROPERTY_ID } }),
      agent,
    );

    const result = await useCase.execute(whatsappContact(), agent);

    expect(registeredContact(result).opportunityCreated).toBe(false);
    expect(uow.opportunities.rows.size).toBe(1);
    expect([...uow.opportunities.rows.values()][0]?.intent).toBe('visit');
    expect(uow.events.published.at(-1)?.type).toBe('clients.opportunity_request_added');
    expect(uow.audit.entries.at(-1)).toMatchObject({
      kind: 'action',
      action: 'opportunity.request_added',
      changes: { intent: { before: 'info', after: 'visit' } },
    });
    expect(uow.audit.entries.at(-2)).toMatchObject({
      kind: 'action',
      action: 'client.contact_recorded',
    });
    expect(uow.audit.entries.at(-2)).not.toHaveProperty('changes');
  });

  it('opens the opportunity as "Aplica a otra inmobiliaria" when there is no matching stock', async () => {
    const { uow, useCase } = setup();

    await useCase.execute(
      whatsappContact({
        opportunity: {
          type: 'rent',
          intent: 'contact',
          noMatchingStock: true,
          search: { operation: 'rent', location: 'Tigre', maxPriceCents: 50_000_000n },
        },
      }),
      agent,
    );

    const [opportunity] = [...uow.opportunities.rows.values()];
    expect(opportunity?.status).toBe('referred_to_partner');
    expect(opportunity?.search).toMatchObject({ location: 'Tigre' });
  });

  it('moves an open new opportunity to "Aplica a otra inmobiliaria"', async () => {
    const { uow, useCase } = setup();
    const general = { type: 'rent', intent: 'info' } as const;
    await useCase.execute(whatsappContact({ opportunity: general }), agent);

    await useCase.execute(
      whatsappContact({ opportunity: { ...general, noMatchingStock: true } }),
      agent,
    );

    expect([...uow.opportunities.rows.values()][0]?.status).toBe('referred_to_partner');
  });

  it.each([
    [{ phone: '123' }, 'InvalidPhone'],
    [{ phone: undefined, email: 'no-es-un-mail' }, 'InvalidEmail'],
    [{ phone: undefined }, 'MissingContactInfo'],
    [{ channelExternalId: '' }, 'InvalidInput'],
  ] as const)('rejects %o with %s and writes nothing', async (overrides, type) => {
    const { uow, useCase } = setup();

    const result = await useCase.execute(whatsappContact(overrides), agent);

    expect(result.isErr() && result.error.type).toBe(type);
    expect(uow.clients.rows.size).toBe(0);
    expect(uow.opportunities.rows.size).toBe(0);
    expect(uow.events.published).toEqual([]);
  });

  it('requires clients:create', async () => {
    const { uow, useCase } = setup();

    const result = await useCase.execute(whatsappContact(), Actor.system('web', []));

    expect(result.isErr() && result.error).toEqual({ type: 'Forbidden' });
    expect(uow.clients.rows.size).toBe(0);
  });

  it('requires inquiries:receive, to leave the inquiry in the inbox', async () => {
    const { uow, useCase } = setup();

    const result = await useCase.execute(
      whatsappContact(),
      Actor.system('agent-ia', ['clients:create']),
    );

    expect(result.isErr() && result.error).toEqual({ type: 'Forbidden' });
    expect(uow.clients.rows.size).toBe(0);
  });
});

describe('RegisterContact leaves the inquiry in the inbox (#45)', () => {
  it('leaves a pending inquiry linked to the new opportunity, without an agent', async () => {
    const { uow, properties, useCase } = setup();
    properties.known.set(PROPERTY_ID, {
      branchId: BRANCH_ID,
      propertyType: 'house',
      operations: ['rent'],
      neighborhood: 'Mataderos',
    });

    const { opportunityId } = registeredContact(
      await useCase.execute(
        whatsappContact({
          opportunity: {
            type: 'rent',
            intent: 'visit',
            propertyId: PROPERTY_ID,
            note: 'Quiere visitar. Tarjeta 4509 9535 6623 3704',
          },
        }),
        agent,
      ),
    );

    const [inquiry] = [...uow.inquiries.rows.values()];
    expect(uow.inquiries.rows.size).toBe(1);
    expect(inquiry).toMatchObject({
      channel: 'whatsapp',
      externalId: opportunityId,
      status: 'pending',
      clientId: undefined,
      opportunityId,
      propertyId: PROPERTY_ID,
      branchId: BRANCH_ID,
      autoTags: ['channel:whatsapp', 'operation:rent', 'type:house', 'neighborhood:Mataderos'],
      sender: { name: 'Ana', phoneE164: '+5491166899124' },
    });
    expect(inquiry?.message).not.toContain('4509 9535 6623 3704');
  });

  it('does not add another inquiry when the request goes to the same open opportunity', async () => {
    const { uow, useCase } = setup();

    unwrap(await useCase.execute(whatsappContact(), agent));
    uow.events.published.length = 0;
    unwrap(await useCase.execute(whatsappContact({ name: 'Ana Pérez' }), agent));

    expect(uow.inquiries.rows.size).toBe(1);
    expect(uow.events.published.map((e) => e.type)).not.toContain('clients.inquiry_received');
  });

  it('leaves it assigned to the agent of the opportunity, when it has one', async () => {
    const { uow, useCase } = setup();
    const client = await seedClient(uow, {
      phones: ['+541166899124'],
      agentId: AGENT_ID,
      branchId: BRANCH_ID,
    });

    const { opportunityId } = registeredContact(await useCase.execute(whatsappContact(), agent));

    const [inquiry] = [...uow.inquiries.rows.values()];
    expect(inquiry).toMatchObject({
      status: 'assigned',
      clientId: client.id,
      opportunityId,
      assignedAgentId: AGENT_ID,
      assignedBy: 'system:agent-ia',
    });
    expect(uow.audit.entries.find((e) => e.action === 'inquiry.assigned')).toMatchObject({
      clientIds: [client.id],
      changes: {
        status: { before: 'pending', after: 'assigned' },
        assignedAgentId: { before: null, after: AGENT_ID },
      },
    });
  });

  it('restores a client in the trash that writes again, instead of duplicating it', async () => {
    const { uow, useCase } = setup();
    const trashed = await seedClient(uow, { phones: ['+541166899124'], deleted: true });

    const result = await useCase.execute(whatsappContact(), agent);

    expect(result.isOk() && result.value).toMatchObject({
      clientId: trashed.id,
      clientCreated: false,
    });
    expect(uow.clients.rows.get(trashed.id)?.deletedAt).toBeUndefined();
    expect(uow.audit.entries.map((e) => e.action)).toEqual([
      'client.restored',
      'client.contact_recorded',
      'opportunity.opened',
      'inquiry.received',
      'inquiry.assigned',
    ]);
  });
});

describe('RegisterContact from the site chat, with contact data nobody verified (#221)', () => {
  const SESSION = 'web-session-1';

  function webChatContact(overrides: Partial<RegisterContactInput> = {}): RegisterContactInput {
    return {
      channel: 'web_chat',
      channelExternalId: SESSION,
      phone: '+5491166899124',
      name: 'Otro nombre',
      email: 'nuevo@ejemplo.com',
      opportunity: { type: 'rent', intent: 'visit', note: 'Quiere visitar' },
      ...overrides,
    };
  }

  it('does not touch a client of another conversation: only a pending inquiry is left', async () => {
    const { uow, useCase } = setup();
    const client = await seedClient(uow, { name: 'Cliente real', deleted: true });
    const before = uow.clients.rows.get(client.id);
    uow.audit.entries.splice(0);
    uow.events.published.splice(0);

    const result = await useCase.execute(webChatContact(), agent);

    const output = unwrap(result);
    expect(output.status).toBe('pending_review');
    expect(uow.clients.rows.get(client.id)).toEqual(before);
    expect(uow.opportunities.rows.size).toBe(0);
    const [inquiry] = [...uow.inquiries.rows.values()];
    expect(inquiry).toMatchObject({
      status: 'pending',
      channel: 'web_chat',
      opportunityId: undefined,
      clientId: undefined,
    });
    expect(output.status === 'pending_review' && output.inquiryId).toBe(inquiry?.id);
    expect(uow.audit.entries.map((e) => e.action)).toEqual(['inquiry.received']);
    expect(uow.events.published.map((e) => e.type)).toEqual(['clients.inquiry_received']);
  });

  it('registers normally the client that this same conversation created', async () => {
    const { uow, useCase } = setup();
    registeredContact(await useCase.execute(webChatContact({ email: undefined }), agent));

    const again = registeredContact(
      await useCase.execute(
        webChatContact({ opportunity: { type: 'sale', intent: 'contact' } }),
        agent,
      ),
    );

    expect(again.clientCreated).toBe(false);
    expect(uow.clients.rows.size).toBe(1);
    expect(uow.opportunities.rows.size).toBe(2);
  });

  it('does not create a second client from the same conversation', async () => {
    const { uow, useCase } = setup();
    registeredContact(await useCase.execute(webChatContact({ email: undefined }), agent));

    const second = unwrap(
      await useCase.execute(
        webChatContact({ phone: '+5491140001234', email: 'otra@ejemplo.com' }),
        agent,
      ),
    );

    expect(second.status).toBe('pending_review');
    expect(uow.clients.rows.size).toBe(1);
  });

  it('keeps registering WhatsApp contacts against the existing client', async () => {
    const { uow, useCase } = setup();
    await seedClient(uow);

    const result = registeredContact(await useCase.execute(whatsappContact(), agent));

    expect(result.clientCreated).toBe(false);
  });

  describe('search of the contact', () => {
    const lookingFor = (
      search: NonNullable<RegisterContactInput['opportunity']['search']>,
      searchLocationIds: string[] = [],
    ) =>
      whatsappContact({
        opportunity: {
          type: 'sale',
          intent: 'contact',
          search,
          searchLocationIds,
          note: 'Busca un 2 ambientes',
        },
      });
    const savedSearches = (uow: InMemoryClientsUnitOfWork) => [...uow.savedSearches.rows.values()];

    it('saves what the client is looking for, tied to the opportunity, and audits it', async () => {
      const { uow, useCase } = setup();

      const result = registeredContact(
        await useCase.execute(
          lookingFor(
            {
              operation: 'sale',
              propertyType: 'apartment',
              location: 'Mataderos',
              currency: 'USD',
              maxPriceCents: 12_000_000n,
              minRooms: 2,
              maxRooms: 2,
            },
            [MATADEROS_ID],
          ),
          agent,
        ),
      );

      const [search] = savedSearches(uow);
      expect(search).toMatchObject({
        clientId: result.clientId,
        opportunityId: result.opportunityId,
        name: undefined,
        operation: 'sale',
        propertyTypes: ['apartment'],
        currency: 'USD',
        minPriceCents: undefined,
        maxPriceCents: 12_000_000n,
        locationIds: [MATADEROS_ID],
        minRooms: 2,
        autoSend: false,
        frequency: 'weekly',
      });
      const entry = uow.audit.entries.find((e) => e.action === 'client.saved_search_created');
      expect(entry).toMatchObject({
        kind: 'created',
        actorId: 'system:agent-ia',
        entityType: 'client',
        entityId: result.clientId,
        clientIds: [result.clientId],
        changes: {
          savedSearchId: { before: null, after: search?.id },
          opportunityId: { before: null, after: result.opportunityId },
          operation: { before: null, after: 'sale' },
          propertyTypes: { before: null, after: ['apartment'] },
          locationIds: { before: null, after: [MATADEROS_ID] },
          minRooms: { before: null, after: 2 },
          autoSend: { before: null, after: false },
        },
      });
    });

    it('keeps the zone in the name when it is not in the catalog', async () => {
      const { uow, useCase } = setup();

      await useCase.execute(
        lookingFor({ operation: 'sale', location: 'Villa Ensueño', minRooms: 2 }, [
          UNKNOWN_LOCATION_ID,
        ]),
        agent,
      );

      expect(savedSearches(uow)[0]).toMatchObject({
        name: 'Zona a confirmar: Villa Ensueño',
        locationIds: [],
        minRooms: 2,
      });
    });

    it('takes the operation from the opportunity and drops values outside the catalog', async () => {
      const { uow, useCase } = setup();

      await useCase.execute(
        whatsappContact({
          opportunity: {
            type: 'rent',
            intent: 'info',
            search: { propertyType: 'castle', currency: 'EUR', maxPriceCents: 1n, minRooms: 3 },
          },
        }),
        agent,
      );

      expect(savedSearches(uow)[0]).toMatchObject({
        operation: 'rent',
        propertyTypes: [],
        currency: undefined,
        maxPriceCents: undefined,
        minRooms: 3,
      });
    });

    it('does not save a search without preferences, for an appraisal or without a search', async () => {
      const { uow, useCase } = setup();

      await useCase.execute(lookingFor({ operation: 'sale' }), agent);
      await useCase.execute(
        whatsappContact({
          opportunity: { type: 'appraisal', intent: 'contact', search: { location: 'Mataderos' } },
        }),
        agent,
      );
      await useCase.execute(whatsappContact(), agent);

      expect(savedSearches(uow)).toEqual([]);
      expect(uow.audit.entries.map((e) => e.action)).not.toContain('client.saved_search_created');
    });

    it('updates the search of the opportunity instead of adding another one', async () => {
      const { uow, useCase } = setup();
      await useCase.execute(lookingFor({ operation: 'sale', location: 'Mataderos' }), agent);

      await useCase.execute(
        lookingFor({ operation: 'sale', location: 'Mataderos', minRooms: 3 }, [MATADEROS_ID]),
        agent,
      );

      const searches = savedSearches(uow);
      expect(searches).toHaveLength(1);
      expect(searches[0]).toMatchObject({
        name: undefined,
        locationIds: [MATADEROS_ID],
        minRooms: 3,
      });
      const entry = uow.audit.entries.find((e) => e.action === 'client.saved_search_updated');
      expect(entry?.changes).toEqual({
        name: { before: 'Zona a confirmar: Mataderos', after: null },
        locationIds: { before: null, after: [MATADEROS_ID] },
        minRooms: { before: null, after: 3 },
      });
    });

    it('keeps what the advisor decided and skips the history when nothing changed', async () => {
      const { uow, useCase } = setup();
      const search = { operation: 'sale', location: 'Mataderos', minRooms: 2 };
      await useCase.execute(lookingFor(search, [MATADEROS_ID]), agent);
      const [saved] = savedSearches(uow);
      if (!saved) throw new Error('Expected a saved search');
      uow.savedSearches.rows.set(saved.id, {
        ...saved,
        name: 'Ana: 2 amb en Mataderos',
        autoSend: true,
        frequency: 'daily',
      });
      const entries = uow.audit.entries.length;

      await useCase.execute(lookingFor(search, [MATADEROS_ID]), agent);
      expect(uow.audit.entries.slice(entries).map((e) => e.action)).not.toContain(
        'client.saved_search_updated',
      );

      await useCase.execute(lookingFor({ ...search, minRooms: 3 }, [MATADEROS_ID]), agent);
      expect(savedSearches(uow)[0]).toMatchObject({
        name: 'Ana: 2 amb en Mataderos',
        autoSend: true,
        frequency: 'daily',
        minRooms: 3,
      });
    });

    it('does not save the search of an unverified web chat contact', async () => {
      const { uow, useCase } = setup();
      await seedClient(uow);

      const output = unwrap(
        await useCase.execute(
          webChatContact({
            opportunity: {
              type: 'sale',
              intent: 'contact',
              search: { operation: 'sale', location: 'Mataderos', minRooms: 2 },
              searchLocationIds: [MATADEROS_ID],
            },
          }),
          agent,
        ),
      );

      expect(output.status).toBe('pending_review');
      expect(savedSearches(uow)).toEqual([]);
    });
  });
});
