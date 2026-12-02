import { describe, expect, it } from 'vitest';

import { Actor, PORTFOLIO_REASSIGNMENT_BATCH_SIZE, type RequesterActors } from '../../../shared';
import { FixedClock, unwrap } from '../../../shared/testing';
import {
  AGENT_ID,
  BRANCH_ID,
  InMemoryClientAgents,
  InMemoryClientsUnitOfWork,
  OTHER_AGENT_ID,
  OTHER_BRANCH_ID,
  seedClient,
  seedOpportunity,
} from '../../testing';

import { ReassignAgentPortfolio } from './reassign-agent-portfolio';

const NOW = new Date('2026-12-01T12:00:00Z');
const ADMIN_ID = '00000000-0000-7000-8000-0000000000aa';
const REASSIGNMENT_ID = '00000000-0000-7000-8000-0000000000e1';
const ADMIN = Actor.user(ADMIN_ID, ['users:*', 'clients:*']);
const JOBS = Actor.system('scheduler', ['clients:reassign-portfolio']);
const INPUT = {
  reassignmentId: REASSIGNMENT_ID,
  fromUserId: AGENT_ID,
  toUserId: OTHER_AGENT_ID,
  requestedBy: ADMIN_ID,
};
/** El índice de "Ganada" en los estados de fábrica. */
const WON_STAGE = 4;

function setup(options: { readonly requesterGone?: boolean } = {}) {
  const requester = options.requesterGone === true ? undefined : ADMIN;
  const uow = new InMemoryClientsUnitOfWork();
  const requesters: RequesterActors = {
    actorFor: (userId) => Promise.resolve(userId === ADMIN_ID ? requester : undefined),
  };
  const handler = new ReassignAgentPortfolio({
    uow,
    agents: new InMemoryClientAgents(),
    requesters,
    clock: new FixedClock(NOW),
  });
  return { uow, handler };
}

describe('ReassignAgentPortfolio', () => {
  it('moves the contacts and open opportunities to the new agent and branch, audited as the requester', async () => {
    const { uow, handler } = setup();
    const mine = await seedClient(uow, { agentId: AGENT_ID, branchId: BRANCH_ID });
    const trashed = await seedClient(uow, {
      agentId: AGENT_ID,
      branchId: BRANCH_ID,
      deleted: true,
    });
    const someoneElse = await seedClient(uow, { agentId: OTHER_AGENT_ID });
    const open = await seedOpportunity(uow, mine, { agentId: AGENT_ID, branchId: BRANCH_ID });
    const won = await seedOpportunity(uow, mine, {
      agentId: AGENT_ID,
      branchId: BRANCH_ID,
      stageIndex: WON_STAGE,
    });
    uow.audit.entries.splice(0);
    uow.events.published.splice(0);

    const result = await handler.execute(INPUT, JOBS);

    expect(unwrap(result)).toEqual({
      reassignmentId: REASSIGNMENT_ID,
      clients: 1,
      opportunities: 1,
      skipped: 0,
      failure: undefined,
    });
    expect(uow.clients.rows.get(mine.id)).toMatchObject({
      agentId: OTHER_AGENT_ID,
      branchId: OTHER_BRANCH_ID,
    });
    // Lo de la papelera y las oportunidades cerradas quedan como estaban.
    expect(uow.clients.rows.get(trashed.id)?.agentId).toBe(AGENT_ID);
    expect(uow.clients.rows.get(someoneElse.id)?.agentId).toBe(OTHER_AGENT_ID);
    expect(uow.opportunities.rows.get(open.id)).toMatchObject({
      agentId: OTHER_AGENT_ID,
      branchId: OTHER_BRANCH_ID,
    });
    expect(uow.opportunities.rows.get(won.id)?.agentId).toBe(AGENT_ID);

    expect(uow.audit.entries).toEqual([
      expect.objectContaining({
        actorId: ADMIN_ID,
        correlationId: REASSIGNMENT_ID,
        action: 'client.reassigned',
        entityId: mine.id,
        clientIds: [mine.id],
        changes: expect.objectContaining({
          agentId: { before: AGENT_ID, after: OTHER_AGENT_ID },
        }) as unknown,
      }),
      expect.objectContaining({
        actorId: ADMIN_ID,
        action: 'opportunity.reassigned',
        entityId: open.id,
        clientIds: [mine.id],
      }),
    ]);
  });

  it('marks the reassignments so they do not notify one by one, and reports the part', async () => {
    const { uow, handler } = setup();
    const mine = await seedClient(uow, { agentId: AGENT_ID, branchId: BRANCH_ID });
    await seedOpportunity(uow, mine, { agentId: AGENT_ID, branchId: BRANCH_ID });
    uow.events.published.splice(0);

    await handler.execute(INPUT, JOBS);

    const byType = (type: string) => uow.events.published.filter((e) => e.type === type);
    expect(byType('clients.client_reassigned')).toEqual([
      expect.objectContaining({
        payload: expect.objectContaining({
          assignedBy: ADMIN_ID,
          portfolioReassignmentId: REASSIGNMENT_ID,
        }) as unknown,
      }),
    ]);
    expect(byType('clients.opportunity_reassigned')).toEqual([
      expect.objectContaining({
        payload: expect.objectContaining({ portfolioReassignmentId: REASSIGNMENT_ID }) as unknown,
      }),
    ]);
    expect(byType('clients.agent_portfolio_reassigned')).toEqual([
      expect.objectContaining({
        aggregateId: REASSIGNMENT_ID,
        payload: expect.objectContaining({ clients: 1, opportunities: 1 }) as unknown,
      }),
    ]);
  });

  it('goes through every batch and finds nothing the second time', async () => {
    const { uow, handler } = setup();
    for (let i = 0; i <= PORTFOLIO_REASSIGNMENT_BATCH_SIZE; i += 1) {
      await seedClient(uow, { agentId: AGENT_ID, branchId: BRANCH_ID });
    }

    const first = await handler.execute(INPUT, JOBS);
    const second = await handler.execute(INPUT, JOBS);

    expect(unwrap(first).clients).toBe(PORTFOLIO_REASSIGNMENT_BATCH_SIZE + 1);
    expect(unwrap(second)).toMatchObject({ clients: 0, opportunities: 0, skipped: 0 });
  });

  it('moves nothing and reports why when the requester or the target is gone', async () => {
    const gone = setup({ requesterGone: true });
    const mine = await seedClient(gone.uow, { agentId: AGENT_ID, branchId: BRANCH_ID });
    const { uow, handler } = setup();
    const theirs = await seedClient(uow, { agentId: AGENT_ID, branchId: BRANCH_ID });

    const noRequester = await gone.handler.execute(INPUT, JOBS);
    const noTarget = await handler.execute(
      { ...INPUT, toUserId: '00000000-0000-7000-8000-0000000000c9' },
      JOBS,
    );

    expect(unwrap(noRequester)).toMatchObject({ clients: 0, failure: 'requester_unavailable' });
    expect(unwrap(noTarget)).toMatchObject({ clients: 0, failure: 'target_unavailable' });
    expect(gone.uow.clients.rows.get(mine.id)?.agentId).toBe(AGENT_ID);
    expect(uow.clients.rows.get(theirs.id)?.agentId).toBe(AGENT_ID);
    // Igual avisa que terminó: si no, la corrida quedaría en curso para siempre.
    expect(gone.uow.events.published.map((e) => e.type)).toContain(
      'clients.agent_portfolio_reassigned',
    );
  });

  it('only runs as the job, with a valid input', async () => {
    const { handler } = setup();

    const asUser = await handler.execute(INPUT, ADMIN);
    const withoutPermission = await handler.execute(INPUT, Actor.system('scheduler', []));
    const invalid = await handler.execute({ ...INPUT, fromUserId: 'camila' }, JOBS);

    expect(asUser.isErr() && asUser.error).toEqual({ type: 'Forbidden' });
    expect(withoutPermission.isErr() && withoutPermission.error).toEqual({ type: 'Forbidden' });
    expect(invalid.isErr() && invalid.error).toEqual({ type: 'InvalidInput' });
  });
});
