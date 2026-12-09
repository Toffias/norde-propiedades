import { describe, expect, it } from 'vitest';

import { Actor } from '../../../shared';
import { FixedClock, SequentialIdGenerator, unwrap, unwrapErr } from '../../../shared/testing';
import {
  AGENT_ID,
  BRANCH_ID,
  InMemoryClientAgents,
  InMemoryClientsUnitOfWork,
  InMemoryInquiryPropertyLookup,
  OTHER_AGENT_ID,
  OTHER_BRANCH_ID,
  PROPERTY_ID,
  seedClient,
} from '../../testing';

import { BulkAssignInquiries } from './bulk-assign-inquiries';
import { DeleteInquiry } from './delete-inquiry';
import { ReceiveInquiry } from './receive-inquiry';

const WEB = Actor.system('web', ['inquiries:receive']);
/** Quien asigna es un agente activo (Camila). */
const MANAGER = Actor.user(AGENT_ID, ['inquiries:manage']);
const READER = Actor.user(OTHER_AGENT_ID, ['inquiries:read']);
const UNKNOWN_ID = '00000000-0000-7000-8000-0000000000ff';

/** Ana coincide por teléfono con un contacto que se siembra; Bruno no coincide con nadie. */
const ANA = {
  channel: 'zonaprop',
  externalId: 'ZP-1',
  name: 'Ana Pérez',
  phone: '+54 9 11 6689-9124',
  email: 'ana@example.com',
  message: 'Hola, ¿sigue disponible?',
  propertyId: PROPERTY_ID,
} as const;
const BRUNO = {
  channel: 'web_form',
  externalId: 'WEB-2',
  name: 'Bruno Díaz',
  phone: '+54 9 11 5555-1234',
  message: '¿Se puede visitar?',
  propertyId: PROPERTY_ID,
} as const;

async function setup(operations: readonly string[] = ['sale']) {
  const uow = new InMemoryClientsUnitOfWork();
  const clock = new FixedClock('2026-03-01T10:00:00Z');
  const ids = new SequentialIdGenerator();
  const properties = new InMemoryInquiryPropertyLookup();
  properties.known.set(PROPERTY_ID, {
    branchId: OTHER_BRANCH_ID,
    propertyType: 'apartment',
    operations,
    neighborhood: 'Palermo',
  });
  const receive = new ReceiveInquiry({ uow, properties, ids, clock });
  const ana = unwrap(await receive.execute(ANA, WEB)).inquiryId;
  const bruno = unwrap(await receive.execute(BRUNO, WEB)).inquiryId;
  uow.events.published.length = 0;
  uow.audit.entries.length = 0;
  return {
    uow,
    ana,
    bruno,
    bulk: new BulkAssignInquiries({ uow, agents: new InMemoryClientAgents(), ids, clock }),
    deleteInquiry: new DeleteInquiry({ uow, clock }),
  };
}

describe('BulkAssignInquiries', () => {
  it('assigns each one to its matching contact, or to a new one', async () => {
    const { uow, ana, bruno, bulk } = await setup();
    const client = await seedClient(uow, { agentId: OTHER_AGENT_ID, branchId: OTHER_BRANCH_ID });

    const output = unwrap(await bulk.execute({ inquiryIds: [ana, bruno] }, MANAGER));

    expect(output).toEqual({ assigned: 2, clientsCreated: 1, skipped: [] });
    // Ana va al contacto que comparte su teléfono, con su agente.
    expect(uow.inquiries.rows.get(ana)).toMatchObject({
      status: 'assigned',
      clientId: client.id,
      assignedAgentId: OTHER_AGENT_ID,
    });
    // Bruno no coincide con nadie: contacto nuevo, a cargo de quien asigna.
    const brunoRow = uow.inquiries.rows.get(bruno);
    expect(brunoRow).toMatchObject({ status: 'assigned', assignedAgentId: AGENT_ID });
    expect(brunoRow?.clientId).not.toBe(client.id);
    expect(uow.clients.rows.size).toBe(2);
    expect(uow.opportunities.rows.size).toBe(2);
  });

  it('prefers an active contact over one in the trash', async () => {
    const { uow, ana, bulk } = await setup();
    await seedClient(uow, { name: 'Ana vieja', deleted: true });
    const active = await seedClient(uow, { name: 'Ana' });

    unwrap(await bulk.execute({ inquiryIds: [ana] }, MANAGER));

    expect(uow.inquiries.rows.get(ana)?.clientId).toBe(active.id);
  });

  it('puts every opportunity in charge of the chosen agent, with the chosen type', async () => {
    const { uow, ana, bruno, bulk } = await setup();
    await seedClient(uow, { agentId: AGENT_ID, branchId: BRANCH_ID });

    unwrap(
      await bulk.execute(
        { inquiryIds: [ana, bruno], agentId: OTHER_AGENT_ID, type: 'rent' },
        MANAGER,
      ),
    );

    const opportunities = [...uow.opportunities.rows.values()];
    expect(opportunities).toHaveLength(2);
    for (const opportunity of opportunities) {
      expect(opportunity).toMatchObject({
        agentId: OTHER_AGENT_ID,
        branchId: OTHER_BRANCH_ID,
        type: 'rent',
      });
    }
    expect(uow.inquiries.rows.get(ana)?.assignedAgentId).toBe(OTHER_AGENT_ID);
    expect(uow.inquiries.rows.get(bruno)?.assignedAgentId).toBe(OTHER_AGENT_ID);
  });

  it('audits each assignment', async () => {
    const { uow, ana, bruno, bulk } = await setup();

    unwrap(await bulk.execute({ inquiryIds: [ana, bruno] }, MANAGER));

    const assigned = uow.audit.entries.filter((e) => e.action === 'inquiry.assigned');
    expect(assigned.map((e) => e.entityId).sort()).toEqual([ana, bruno].sort());
    expect(assigned[0]?.changes).toMatchObject({
      status: { before: 'pending', after: 'assigned' },
    });
    expect(assigned.every((e) => e.actorId === AGENT_ID)).toBe(true);
  });

  it('skips the ones it cannot assign and assigns the rest', async () => {
    const { uow, ana, bruno, bulk, deleteInquiry } = await setup();
    unwrap(await bulk.execute({ inquiryIds: [ana] }, MANAGER));
    const trashed = bruno;
    unwrap(await deleteInquiry.execute({ inquiryId: trashed }, MANAGER));
    const before = uow.opportunities.rows.size;

    const output = unwrap(await bulk.execute({ inquiryIds: [ana, trashed, UNKNOWN_ID] }, MANAGER));

    expect(output).toEqual({
      assigned: 0,
      clientsCreated: 0,
      skipped: [
        { inquiryId: ana, reason: 'already_assigned' },
        { inquiryId: trashed, reason: 'in_trash' },
        { inquiryId: UNKNOWN_ID, reason: 'not_found' },
      ],
    });
    expect(uow.opportunities.rows.size).toBe(before);
  });

  it('assigns a repeated id only once', async () => {
    const { ana, bulk } = await setup();

    const output = unwrap(await bulk.execute({ inquiryIds: [ana, ana] }, MANAGER));

    expect(output).toEqual({ assigned: 1, clientsCreated: 1, skipped: [] });
  });

  it('reports an unknown agent before assigning anything', async () => {
    const { uow, ana, bulk } = await setup();

    expect(
      unwrapErr(await bulk.execute({ inquiryIds: [ana], agentId: UNKNOWN_ID }, MANAGER)),
    ).toEqual({ type: 'AgentNotFound' });
    expect(uow.inquiries.rows.get(ana)?.status).toBe('pending');
  });

  it('rejects an empty or too long selection', async () => {
    const { ana, bulk } = await setup();

    expect(unwrapErr(await bulk.execute({ inquiryIds: [] }, MANAGER)).type).toBe('InvalidInput');
    expect(
      unwrapErr(await bulk.execute({ inquiryIds: Array.from({ length: 101 }, () => ana) }, MANAGER))
        .type,
    ).toBe('InvalidInput');
  });

  it('needs "Administrar consultas"', async () => {
    const { uow, ana, bulk } = await setup();

    expect(unwrapErr(await bulk.execute({ inquiryIds: [ana] }, READER))).toEqual({
      type: 'Forbidden',
    });
    expect(uow.inquiries.rows.get(ana)?.status).toBe('pending');
    expect(uow.audit.entries).toEqual([]);
  });
});
