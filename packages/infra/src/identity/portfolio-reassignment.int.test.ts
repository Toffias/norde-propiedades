import { ReassignAgentPortfolio, type ClientAgents } from '@norde/core/clients';
import { PortfolioReassignment } from '@norde/core/identity';
import { Property, ReassignProducerPortfolio, type Producers } from '@norde/core/properties';
import {
  Actor,
  parseId,
  PORTFOLIO_REASSIGNMENT_BATCH_SIZE,
  type RequesterActors,
  type Result,
} from '@norde/core/shared';
import { FixedClock } from '@norde/core/shared/testing';
import { and, eq, inArray } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { useTestDatabase } from '../../test/database';
import { createClientsUnitOfWork } from '../clients/clients-unit-of-work';
import {
  auditLog,
  clients,
  developments,
  importJobs,
  opportunities,
  properties,
} from '../db/schema';
import { DrizzlePropertyRepository } from '../properties/drizzle-property-repository';
import { createPropertiesUnitOfWork } from '../properties/properties-unit-of-work';
import { UuidV7IdGenerator } from '../shared/uuid-v7-id-generator';

import { DrizzlePortfolioReassignmentRepository } from './drizzle-portfolio-reassignments';

// La reasignación de cartera (#248): la corrida en `import_jobs` y lo que pasa cada módulo.

const db = useTestDatabase();
const ids = new UuidV7IdGenerator();
const clock = new FixedClock('2026-12-01T12:00:00Z');
const NOW = clock.now();

const FROM = '00000000-0000-7000-8000-0000000000a1';
const TO = '00000000-0000-7000-8000-0000000000a2';
const OTHER = '00000000-0000-7000-8000-0000000000a3';
const ADMIN = '00000000-0000-7000-8000-0000000000aa';
const FROM_BRANCH = '00000000-0000-7000-8000-0000000000b1';
const TO_BRANCH = '00000000-0000-7000-8000-0000000000b2';
const REASSIGNMENT = '00000000-0000-7000-8000-0000000000e1';
const INPUT = { reassignmentId: REASSIGNMENT, fromUserId: FROM, toUserId: TO, requestedBy: ADMIN };
const jobs = Actor.system('scheduler', [
  'clients:reassign-portfolio',
  'properties:reassign-portfolio',
]);
const requesters: RequesterActors = {
  actorFor: (userId) =>
    Promise.resolve(userId === ADMIN ? Actor.user(ADMIN, ['users:*']) : undefined),
};

function unwrap<T, E>(result: Result<T, E>): T {
  if (result.isErr()) throw new Error(`Expected Ok: ${JSON.stringify(result.error)}`);
  return result.value;
}

const stamps = { createdAt: NOW, updatedAt: NOW, createdBy: FROM, updatedBy: FROM };

async function aClient(agentId: string, deleted = false): Promise<string> {
  const id = ids.next();
  await db.insert(clients).values({
    id,
    name: 'Ana Pérez',
    kind: 'person',
    clientTypes: [],
    agentId,
    branchId: FROM_BRANCH,
    ...stamps,
    ...(deleted ? { deletedAt: NOW, deletedBy: FROM } : {}),
  });
  return id;
}

async function anOpportunity(clientId: string, status: 'new' | 'won'): Promise<string> {
  const id = ids.next();
  await db.insert(opportunities).values({
    id,
    clientId,
    originChannel: 'whatsapp',
    type: 'sale',
    intent: 'visit',
    status,
    agentId: FROM,
    branchId: FROM_BRANCH,
    ...stamps,
  });
  return id;
}

async function aDevelopment(code: string, deleted = false): Promise<string> {
  const id = ids.next();
  await db.insert(developments).values({
    id,
    code,
    slug: code.toLowerCase(),
    name: 'Torre Norde',
    producerUserId: FROM,
    branchId: FROM_BRANCH,
    ...stamps,
    ...(deleted ? { deletedAt: NOW, deletedBy: FROM } : {}),
  });
  return id;
}

async function aProperty(code: string): Promise<string> {
  const property = unwrap(
    Property.create({
      id: unwrap(parseId<'Property'>(ids.next())),
      code,
      kind: 'apartment',
      operation: { operation: 'sale', currency: 'USD', priceCents: 12_000_000n },
      address: {
        street: 'Gurruchaga',
        streetNumber: '1834',
        floor: undefined,
        unit: undefined,
        neighborhood: 'Palermo',
        city: 'CABA',
        province: 'Buenos Aires',
      },
      publishAddress: undefined,
      portalTitle: undefined,
      coordinates: undefined,
      locationId: undefined,
      producerUserId: FROM,
      branchId: FROM_BRANCH,
      now: NOW,
    }),
  );
  await new DrizzlePropertyRepository(db, ids).save(property, FROM);
  return property.id;
}

describe('DrizzlePortfolioReassignmentRepository', () => {
  it('saves the run as an import job and restores it with its parts', async () => {
    const repository = new DrizzlePortfolioReassignmentRepository(db);
    const reassignment = unwrap(
      PortfolioReassignment.request({
        id: unwrap(parseId<'PortfolioReassignment'>(REASSIGNMENT)),
        fromUserId: FROM,
        toUserId: TO,
        requestedBy: ADMIN,
        now: NOW,
      }),
    );
    await repository.save(reassignment, ADMIN);
    reassignment.recordPart(
      'clients',
      { moved: { clients: 3, opportunities: 1 }, skipped: 0, failure: 'target_unavailable' },
      NOW,
    );
    await repository.save(reassignment, 'system:scheduler');

    const restored = await db.transaction((tx) =>
      new DrizzlePortfolioReassignmentRepository(tx).findById(reassignment.id),
    );
    expect(restored?.toSnapshot()).toEqual(reassignment.toSnapshot());
    const [row] = await db.select().from(importJobs);
    expect(row).toMatchObject({
      kind: 'user_portfolio',
      status: 'running',
      failure: 'target_unavailable',
      createdBy: ADMIN,
      updatedBy: 'system:scheduler',
    });
  });

  it('does not find an import of another kind', async () => {
    await db.insert(importJobs).values({ id: REASSIGNMENT, kind: 'tokko_users', ...stamps });

    const found = await db.transaction((tx) =>
      new DrizzlePortfolioReassignmentRepository(tx).findById(
        unwrap(parseId<'PortfolioReassignment'>(REASSIGNMENT)),
      ),
    );
    expect(found).toBeUndefined();
  });
});

describe('reassigning a user portfolio', () => {
  it('moves the contacts out of the trash and the open opportunities, in batches', async () => {
    const mine: string[] = [];
    for (let i = 0; i <= PORTFOLIO_REASSIGNMENT_BATCH_SIZE; i += 1) mine.push(await aClient(FROM));
    const trashed = await aClient(FROM, true);
    const someoneElse = await aClient(OTHER);
    const [first = ''] = mine;
    const open = await anOpportunity(first, 'new');
    const won = await anOpportunity(first, 'won');
    const agents: ClientAgents = {
      names: () => Promise.resolve(new Map()),
      find: (id) => Promise.resolve(id === TO ? { branchId: TO_BRANCH } : undefined),
    };
    const handler = new ReassignAgentPortfolio({
      uow: createClientsUnitOfWork(db, { ids, clock }),
      agents,
      requesters,
      clock,
    });

    const moved = unwrap(await handler.execute(INPUT, jobs));

    expect(moved).toMatchObject({ clients: mine.length, opportunities: 1, skipped: 0 });
    const rows = await db
      .select({ id: clients.id, agentId: clients.agentId, branchId: clients.branchId })
      .from(clients);
    const byId = new Map(rows.map((row) => [row.id, row]));
    expect(mine.every((id) => byId.get(id)?.agentId === TO)).toBe(true);
    expect(byId.get(first)?.branchId).toBe(TO_BRANCH);
    expect(byId.get(trashed)?.agentId).toBe(FROM);
    expect(byId.get(someoneElse)?.agentId).toBe(OTHER);
    const opportunityAgents = await db
      .select({ id: opportunities.id, agentId: opportunities.agentId })
      .from(opportunities)
      .where(inArray(opportunities.id, [open, won]));
    expect(Object.fromEntries(opportunityAgents.map((row) => [row.id, row.agentId]))).toEqual({
      [open]: TO,
      [won]: FROM,
    });
    const entries = await db
      .select({ actorId: auditLog.actorId, correlationId: auditLog.correlationId })
      .from(auditLog)
      .where(and(eq(auditLog.entityId, first), eq(auditLog.action, 'client.reassigned')));
    expect(entries).toEqual([{ actorId: ADMIN, correlationId: REASSIGNMENT }]);

    expect(unwrap(await handler.execute(INPUT, jobs))).toMatchObject({
      clients: 0,
      opportunities: 0,
    });
  });

  it('moves the properties and developments of the producer out of the trash', async () => {
    const property = await aProperty('DEP0901');
    const development = await aDevelopment('EMP0901');
    const trashed = await aDevelopment('EMP0902', true);
    const producers: Producers = {
      find: (id) => Promise.resolve(id === TO ? { branchId: TO_BRANCH } : undefined),
    };
    const handler = new ReassignProducerPortfolio({
      uow: createPropertiesUnitOfWork(db, { ids, clock }),
      producers,
      requesters,
      clock,
    });

    const moved = unwrap(await handler.execute(INPUT, jobs));

    expect(moved).toMatchObject({ properties: 1, developments: 1 });
    const rows = await db
      .select({ id: developments.id, producer: developments.producerUserId })
      .from(developments);
    expect(Object.fromEntries(rows.map((row) => [row.id, row.producer]))).toEqual({
      [development]: TO,
      [trashed]: FROM,
    });
    const [movedProperty] = await db
      .select({ producer: properties.producerUserId, branchId: properties.branchId })
      .from(properties)
      .where(eq(properties.id, property));
    expect(movedProperty).toEqual({ producer: TO, branchId: TO_BRANCH });
  });
});
