import { describe, expect, it } from 'vitest';

import { Actor } from '../../../shared';
import { FixedClock, SequentialIdGenerator, unwrap, unwrapErr } from '../../../shared/testing';
import {
  AGENT_ID,
  closeReasonFixtureId,
  DEFAULT_TOKKO_STATES,
  InMemoryClientAgents,
  InMemoryClientsUnitOfWork,
  seedClient,
  seedOpportunity,
  stageFixtureId,
  StubOpportunityPipelineQuery,
} from '../../testing';
import { FlagOverdueOpportunities } from '../handlers/flag-overdue-opportunities';
import { RunOpportunityBulkOperation } from '../handlers/run-opportunity-bulk-operation';
import type { OpportunityDeadlineQuery } from '../ports/opportunity-deadline-query';
import type { OpportunityRequesters } from '../ports/opportunity-requesters';

import { CloseOpportunity } from './close-opportunity';
import { RetireOpportunityStage } from './retire-opportunity-stage';
import { UpdateOpportunityStage } from './update-opportunity-stage';
import { UpdateOpportunityTokkoStates } from './update-opportunity-tokko-states';

// El circuito de oportunidades de Norde (#272): plazos, mapeador de estados y vencimientos.

const NEW = stageFixtureId(0);
const CONTACTED = stageFixtureId(1);
const NEGOTIATING = stageFixtureId(3);
const WON = stageFixtureId(4);
const LOST = stageFixtureId(5);
const INTERESTED = stageFixtureId(7);

const ADMIN = Actor.user('00000000-0000-7000-8000-0000000000a1', ['settings:*', 'opportunities:*']);
const AGENT = Actor.user(AGENT_ID, ['opportunities:read', 'opportunities:update']);
const JOBS = Actor.system('scheduler', ['opportunities:run-bulk', 'opportunities:flag-overdue']);

function setup(now = '2026-12-01T12:00:00Z') {
  const uow = new InMemoryClientsUnitOfWork();
  const clock = new FixedClock(now);
  const ids = new SequentialIdGenerator();
  const pipeline = new StubOpportunityPipelineQuery();
  return { uow, clock, ids, pipeline };
}

describe('UpdateOpportunityStage with a deadline', () => {
  it('saves the deadline in hours and audits the change', async () => {
    const { uow, clock } = setup();
    const useCase = new UpdateOpportunityStage({ uow, clock });

    unwrap(
      await useCase.execute(
        { stageId: NEW, name: 'Nuevo', color: '#3b82f6', responseHours: '24' },
        ADMIN,
      ),
    );

    expect(uow.stages.rows.get(NEW)?.responseHours).toBe(24);
    expect(uow.audit.entries.at(-1)).toMatchObject({
      action: 'opportunity_stage.updated',
      changes: { responseHours: { before: null, after: 24 } },
    });
  });

  it('rejects a deadline that is not a whole number of hours within a month', async () => {
    const { uow, clock } = setup();
    const useCase = new UpdateOpportunityStage({ uow, clock });
    const input = { stageId: NEW, name: 'Nuevo', color: '#3b82f6' };

    expect(
      unwrapErr(await useCase.execute({ ...input, responseHours: '1.5' }, ADMIN)),
    ).toMatchObject({ type: 'InvalidInput' });
    expect(
      unwrapErr(await useCase.execute({ ...input, responseHours: '721' }, ADMIN)),
    ).toMatchObject({ type: 'InvalidInput' });
    unwrap(await useCase.execute({ ...input, responseHours: '' }, ADMIN));
    expect(uow.stages.rows.get(NEW)?.responseHours).toBeUndefined();
  });
});

describe('RetireOpportunityStage', () => {
  it('retires the stage and queues moving its opportunities, also the closed ones', async () => {
    const ctx = setup();
    const client = await seedClient(ctx.uow);
    const negotiating = await seedOpportunity(ctx.uow, client, { stageIndex: 3 });
    const won = await seedOpportunity(ctx.uow, client, { stageIndex: 3 });
    const close = new CloseOpportunity({ uow: ctx.uow, ids: ctx.ids, clock: ctx.clock });
    unwrap(
      await close.execute({ opportunityId: won.id, closeReasonId: closeReasonFixtureId(0) }, ADMIN),
    );
    // "Ganada" con una cerrada: se retira hacia Interesado.
    ctx.pipeline.matching = [won.id];
    const retire = new RetireOpportunityStage(ctx);

    expect(
      unwrap(await retire.execute({ stageId: WON, replacementId: INTERESTED }, ADMIN)),
    ).toEqual({ moving: 1 });

    expect(ctx.uow.stages.rows.get(WON)).toMatchObject({
      isActive: false,
      replacedById: INTERESTED,
    });
    const [operation] = ctx.uow.bulkOperations.rows.values();
    expect(operation).toMatchObject({
      action: { kind: 'remap', stageId: INTERESTED },
      selection: { kind: 'filter', filter: { stageId: WON } },
      status: 'pending',
      requestedBy: ADMIN.id,
    });
    expect(ctx.pipeline.bulkCriteria.at(-1)).toMatchObject({ stageId: WON });
    expect(ctx.uow.audit.entries.slice(-2).map((e) => e.action)).toEqual([
      'opportunity.bulk_requested',
      'opportunity_stage.retired',
    ]);
    expect(ctx.uow.audit.entries.at(-1)).toMatchObject({
      entityId: WON,
      changes: {
        isActive: { before: true, after: false },
        replacedById: { before: null, after: INTERESTED },
      },
    });

    // El job las pasa como quien lo pidió: la ganada se reabre en Interesado, sin motivo.
    if (!operation) throw new Error('expected a job');
    const requesters: OpportunityRequesters = {
      actorFor: (userId) => Promise.resolve(userId === ADMIN.id ? ADMIN : undefined),
    };
    const run = new RunOpportunityBulkOperation({
      ...ctx,
      agents: new InMemoryClientAgents(),
      requesters,
    });
    expect(unwrap(await run.execute({ operationId: operation.id }, JOBS))).toEqual({
      status: 'done',
    });
    expect(ctx.uow.opportunities.rows.get(won.id)).toMatchObject({
      status: 'interested',
      stageId: INTERESTED,
      closeReasonId: undefined,
      closedAt: undefined,
    });
    expect(ctx.uow.opportunities.rows.get(negotiating.id)?.stageId).toBe(NEGOTIATING);
    expect(ctx.uow.audit.entries.at(-1)).toMatchObject({
      action: 'opportunity.remapped',
      entityId: won.id,
      changes: { status: { before: 'won', after: 'interested' } },
    });
  });

  it('retires a stage without opportunities without queuing anything', async () => {
    const ctx = setup();
    const retire = new RetireOpportunityStage(ctx);

    expect(
      unwrap(await retire.execute({ stageId: NEGOTIATING, replacementId: CONTACTED }, ADMIN)),
    ).toEqual({ moving: 0 });
    expect(ctx.uow.bulkOperations.rows.size).toBe(0);
    expect(ctx.uow.stages.rows.get(NEGOTIATING)).toMatchObject({
      isActive: false,
      replacedById: CONTACTED,
    });
  });

  it('rejects a closed replacement, the last stage of the circuit, unknown stages and others', async () => {
    const ctx = setup();
    const retire = new RetireOpportunityStage(ctx);

    expect(
      unwrapErr(await retire.execute({ stageId: NEGOTIATING, replacementId: LOST }, ADMIN)),
    ).toEqual({ type: 'InvalidReplacementStage' });
    expect(
      unwrapErr(await retire.execute({ stageId: CONTACTED, replacementId: INTERESTED }, ADMIN)),
    ).toEqual({ type: 'LastActiveStage', category: 'contacted' });
    expect(
      unwrapErr(
        await retire.execute(
          { stageId: '00000000-0000-7000-8000-0000000000ff', replacementId: CONTACTED },
          ADMIN,
        ),
      ),
    ).toEqual({ type: 'StageNotFound' });
    expect(
      unwrapErr(await retire.execute({ stageId: NEGOTIATING, replacementId: CONTACTED }, AGENT)),
    ).toEqual({ type: 'Forbidden' });
    expect(ctx.uow.audit.entries).toHaveLength(0);
  });
});

describe('UpdateOpportunityTokkoStates', () => {
  it('saves the mapper and audits it; the same mapper again changes nothing', async () => {
    const { uow, clock } = setup();
    const useCase = new UpdateOpportunityTokkoStates({ uow, clock });
    const states = [
      { name: 'Pendiente contactar', stageId: NEW },
      { name: ' Tomar  acción ', stageId: CONTACTED },
      { name: 'Con interés', stageId: INTERESTED },
      { name: 'Cerrado' },
    ];

    unwrap(await useCase.execute({ states }, ADMIN));

    expect(uow.opportunitySettings.tokkoStates).toEqual([
      { name: 'Pendiente contactar', stageId: NEW },
      { name: 'Tomar acción', stageId: CONTACTED },
      { name: 'Con interés', stageId: INTERESTED },
      { name: 'Cerrado', stageId: undefined },
    ]);
    expect(uow.audit.entries).toHaveLength(1);
    expect(uow.audit.entries[0]).toMatchObject({
      action: 'opportunity_settings.tokko_states_updated',
      entityType: 'opportunity_settings',
    });

    unwrap(await useCase.execute({ states }, ADMIN));
    expect(uow.audit.entries).toHaveLength(1);
  });

  it('rejects closed stages, repeated names and a missing permission', async () => {
    const { uow, clock } = setup();
    const useCase = new UpdateOpportunityTokkoStates({ uow, clock });

    expect(
      unwrapErr(await useCase.execute({ states: [{ name: 'Ganada', stageId: WON }] }, ADMIN)),
    ).toEqual({ type: 'InvalidTokkoStates', reason: 'invalid_stage' });
    expect(
      unwrapErr(await useCase.execute({ states: [{ name: 'A' }, { name: 'a' }] }, ADMIN)),
    ).toEqual({ type: 'InvalidTokkoStates', reason: 'duplicate_name' });
    expect(unwrapErr(await useCase.execute({ states: [] }, AGENT))).toEqual({
      type: 'Forbidden',
    });
    expect(uow.opportunitySettings.tokkoStates).toEqual(DEFAULT_TOKKO_STATES);
  });
});

/** Lo que traería la consulta: las del estado con plazo, en orden (el dominio decide si vencen). */
class StubDeadlines implements OpportunityDeadlineQuery {
  calls = 0;
  constructor(private readonly ids: readonly string[]) {}
  overdueIds(_now: Date, limit: number) {
    this.calls += 1;
    return Promise.resolve(this.calls === 1 ? this.ids.slice(0, limit) : []);
  }
}

describe('FlagOverdueOpportunities', () => {
  it('marks the ones past the deadline of their stage, announcing it and auditing it', async () => {
    // Las del seed se asignan el 2026-02-01 10:00: con 24 h, vencen el 2 a las 10.
    const ctx = setup('2026-02-02T10:00:00Z');
    const pending = await ctx.uow.stages.findById(NEW);
    pending?.update({ name: 'Nuevo', color: '#3b82f6', responseHours: 24 }, ctx.clock.now());
    if (pending) await ctx.uow.stages.save(pending);
    const client = await seedClient(ctx.uow);
    const late = await seedOpportunity(ctx.uow, client);
    const noDeadline = await seedOpportunity(ctx.uow, client, { stageIndex: 1 });
    const flag = new FlagOverdueOpportunities({
      uow: ctx.uow,
      deadlines: new StubDeadlines([late.id, noDeadline.id]),
      clock: ctx.clock,
    });

    expect(unwrap(await flag.execute(JOBS))).toEqual({ flagged: 1 });

    expect(ctx.uow.opportunities.rows.get(late.id)?.overdueAt).toEqual(ctx.clock.now());
    expect(ctx.uow.opportunities.rows.get(noDeadline.id)?.overdueAt).toBeUndefined();
    expect(ctx.uow.events.published).toMatchObject([
      {
        type: 'clients.opportunity_overdue',
        payload: { opportunityId: late.id, agentId: AGENT_ID, stageId: NEW },
      },
    ]);
    expect(ctx.uow.audit.entries).toEqual([
      expect.objectContaining({
        action: 'opportunity.overdue',
        entityId: late.id,
        clientIds: [client.id],
        actorId: 'system:scheduler',
      }),
    ]);
  });

  it('only runs for the system actor with its permission', async () => {
    const ctx = setup();
    const flag = new FlagOverdueOpportunities({
      uow: ctx.uow,
      deadlines: new StubDeadlines([]),
      clock: ctx.clock,
    });

    expect(unwrapErr(await flag.execute(ADMIN))).toEqual({ type: 'Forbidden' });
    expect(unwrapErr(await flag.execute(Actor.system('scheduler', [])))).toEqual({
      type: 'Forbidden',
    });
  });
});
