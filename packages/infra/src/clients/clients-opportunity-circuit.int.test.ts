import { readFileSync } from 'node:fs';
import path from 'node:path';

import { FlagOverdueOpportunities, RegisterContact } from '@norde/core/clients';
import { registeredContact } from '@norde/core/clients/testing';
import { Actor, parseId } from '@norde/core/shared';
import { FixedClock } from '@norde/core/shared/testing';
import { asc, eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { SEEDED_STAGES, useTestDatabase } from '../../test/database';
import {
  auditLog,
  clients,
  opportunities,
  opportunitySettings,
  opportunityStages,
  outbox,
} from '../db/schema';
import { UuidV7IdGenerator } from '../shared/uuid-v7-id-generator';

import { createClientsUnitOfWork } from './clients-unit-of-work';
import {
  DrizzleOpportunitySettingsRepository,
  DrizzleOpportunityStageRepository,
} from './drizzle-opportunity-config-repositories';
import { DrizzleOpportunityDeadlineQuery } from './drizzle-opportunity-deadline-query';

// El circuito de oportunidades (#272): plazos de los estados, mapeador y vencimientos.

const noProperties = { facts: () => Promise.resolve(undefined) };
const noLocations = { labels: () => Promise.resolve(new Map<string, never>()) };

const db = useTestDatabase();
const clock = new FixedClock('2026-12-01T12:00:00Z');
const ids = new UuidV7IdGenerator();
const uow = createClientsUnitOfWork(db, { ids, clock });
const agent = Actor.system('agent-ia', ['clients:create', 'inquiries:receive']);
const AGENT_ID = '01920000-0000-7000-8000-0000000000c1';
const HOUR = 60 * 60 * 1000;
const hoursAgo = (hours: number) => new Date(clock.now().getTime() - hours * HOUR);

async function registerContact(phone: string) {
  return registeredContact(
    await new RegisterContact({
      uow,
      properties: noProperties,
      locations: noLocations,
      ids,
      clock,
    }).execute(
      {
        channel: 'whatsapp',
        channelExternalId: phone.slice(1),
        phone,
        name: 'Ana',
        opportunity: { type: 'rent', intent: 'visit' },
      },
      agent,
    ),
  );
}

/** Una oportunidad en "Pendiente contactar", asignada y en el estado desde hace `hours` horas. */
async function pendingFor(
  hours: number,
  phone: string,
  patch: Partial<typeof opportunities.$inferInsert> = {},
) {
  const { opportunityId, clientId } = await registerContact(phone);
  await db
    .update(opportunities)
    .set({
      agentId: AGENT_ID,
      assignedAt: hoursAgo(hours),
      statusChangedAt: hoursAgo(hours),
      ...patch,
    })
    .where(eq(opportunities.id, opportunityId));
  return { opportunityId, clientId };
}

async function setDeadline(stageId: string, hours: number | null) {
  await db
    .update(opportunityStages)
    .set({ responseHours: hours })
    .where(eq(opportunityStages.id, stageId));
}

describe('opportunity circuit persistence', () => {
  it('stores the deadline and the replacement of a stage, and the Tokko mapper', async () => {
    const stages = new DrizzleOpportunityStageRepository(db);
    const settings = new DrizzleOpportunitySettingsRepository(db);
    const won = await stages.findById(parseStageId(SEEDED_STAGES.won));
    const interested = await stages.findById(parseStageId(SEEDED_STAGES.interested));
    if (!won || !interested) throw new Error('seeded stages');
    interested.update({ name: 'Interesado', color: '#10b981', responseHours: 24 }, clock.now());
    won.retire(interested.ref(), { activeInCategory: 1, usedByRule: false }, clock.now());
    await stages.save(interested, 'admin');
    await stages.save(won, 'admin');

    expect((await stages.findById(interested.id))?.responseHours).toBe(24);
    expect(await stages.findById(won.id)).toMatchObject({
      isActive: false,
      replacedById: interested.id,
    });

    expect(await settings.getTokkoStates()).toEqual([
      { name: 'Pendiente contactar', stageId: SEEDED_STAGES.new },
      { name: 'Tomar acción', stageId: SEEDED_STAGES.contacted },
      { name: 'Cerrado', stageId: undefined },
    ]);
    await settings.saveTokkoStates(
      [
        { name: 'Con interés', stageId: interested.id },
        { name: 'Cerrado', stageId: undefined },
      ],
      'admin',
      clock.now(),
    );
    expect(await settings.getTokkoStates()).toEqual([
      { name: 'Con interés', stageId: interested.id },
      { name: 'Cerrado', stageId: undefined },
    ]);
  });
});

describe('DrizzleOpportunityDeadlineQuery', () => {
  it('brings the assigned open ones past the deadline of their stage, not yet marked', async () => {
    await setDeadline(SEEDED_STAGES.new, 24);
    const late = await pendingFor(25, '+5491100000001');
    await pendingFor(23, '+5491100000002');
    await pendingFor(30, '+5491100000003', { overdueAt: hoursAgo(1) });
    await pendingFor(30, '+5491100000004', { agentId: null });
    // Reasignada hace poco: el plazo corre desde la asignación.
    await pendingFor(30, '+5491100000005', { assignedAt: hoursAgo(2) });
    await pendingFor(30, '+5491100000006', { status: 'lost', stageId: SEEDED_STAGES.lost });
    const trashed = await pendingFor(30, '+5491100000007');
    await db
      .update(clients)
      .set({ deletedAt: clock.now() })
      .where(eq(clients.id, trashed.clientId));

    const query = new DrizzleOpportunityDeadlineQuery(db);
    expect(await query.overdueIds(clock.now(), 10)).toEqual([late.opportunityId]);

    // Sin plazo en el estado, nada vence.
    await setDeadline(SEEDED_STAGES.new, null);
    expect(await query.overdueIds(clock.now(), 10)).toEqual([]);
  });

  it('marks them with the job: overdue_at, the event for the bell and the audit', async () => {
    await setDeadline(SEEDED_STAGES.new, 24);
    const late = await pendingFor(25, '+5491100000011');
    const flag = new FlagOverdueOpportunities({
      uow,
      deadlines: new DrizzleOpportunityDeadlineQuery(db),
      clock,
    });

    const result = await flag.execute(Actor.system('scheduler', ['opportunities:flag-overdue']));
    expect(result.isOk() && result.value).toEqual({ flagged: 1 });

    const [row] = await db
      .select()
      .from(opportunities)
      .where(eq(opportunities.id, late.opportunityId));
    expect(row?.overdueAt).toEqual(clock.now());
    const events = await db
      .select()
      .from(outbox)
      .where(eq(outbox.eventType, 'clients.opportunity_overdue'));
    expect(events).toHaveLength(1);
    const entries = await db
      .select()
      .from(auditLog)
      .where(eq(auditLog.action, 'opportunity.overdue'));
    expect(entries).toMatchObject([{ entityId: late.opportunityId, clientIds: [late.clientId] }]);
  });
});

describe('migration 0071', () => {
  function dataStatements(): string[] {
    const migration = readFileSync(
      path.join(import.meta.dirname, '../db/migrations/0071_opportunity_circuit.sql'),
      'utf8',
    );
    // Las columnas ya están: se corren solo los datos.
    return migration
      .split('--> statement-breakpoint')
      .filter((statement) => !/^\s*(ALTER TABLE|CREATE INDEX)/.test(statement));
  }

  it('renames the factory stages, adds Interesado in the circuit order, deadlines and the mapper', async () => {
    // Como estaban antes: los nombres de fábrica, sin Interesado ni mapeador.
    await db.delete(opportunityStages).where(eq(opportunityStages.id, SEEDED_STAGES.interested));
    for (const [id, name] of [
      [SEEDED_STAGES.new, 'Nuevo'],
      [SEEDED_STAGES.visiting, 'Visitando'],
      [SEEDED_STAGES.lost, 'Perdida'],
      [SEEDED_STAGES.contacted, 'Contactado'],
    ] as const) {
      await db.update(opportunityStages).set({ name }).where(eq(opportunityStages.id, id));
    }
    await db.update(opportunitySettings).set({ tokkoStates: [] });
    const old = await pendingFor(30, '+5491100000021', { assignedAt: null });

    for (let pass = 0; pass < 2; pass++) {
      for (const statement of dataStatements()) await db.execute(sql.raw(statement));
    }

    const stages = await db
      .select({
        id: opportunityStages.id,
        name: opportunityStages.name,
        responseHours: opportunityStages.responseHours,
      })
      .from(opportunityStages)
      .orderBy(asc(opportunityStages.position));
    expect(stages.slice(0, 5)).toEqual([
      { id: SEEDED_STAGES.new, name: 'Pendiente contactar', responseHours: 24 },
      { id: SEEDED_STAGES.contacted, name: 'Contactado', responseHours: 48 },
      { id: SEEDED_STAGES.interested, name: 'Interesado', responseHours: 24 },
      { id: SEEDED_STAGES.visiting, name: 'Visita agendada', responseHours: null },
      { id: SEEDED_STAGES.lost, name: 'No interesado', responseHours: null },
    ]);
    expect(stages).toHaveLength(Object.keys(SEEDED_STAGES).length);

    const [row] = await db
      .select()
      .from(opportunities)
      .where(eq(opportunities.id, old.opportunityId));
    expect(row?.assignedAt).toEqual(row?.statusChangedAt);
    // Ya vencida al migrar: queda marcada, sin avisar.
    expect(row?.overdueAt).not.toBeNull();

    const [settings] = await db.select().from(opportunitySettings);
    expect(settings?.tokkoStates).toEqual([
      { name: 'Pendiente contactar', stageId: SEEDED_STAGES.new },
      { name: 'Tomar acción', stageId: SEEDED_STAGES.contacted },
      { name: 'Cerrado', stageId: null },
    ]);
  });
});

function parseStageId(raw: string) {
  const id = parseId<'OpportunityStage'>(raw);
  if (id.isErr()) throw new Error('invalid id');
  return id.value;
}
