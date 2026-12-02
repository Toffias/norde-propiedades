import { describe, expect, it } from 'vitest';

import { Actor, parseId } from '../../../shared';
import { FixedClock, unwrap } from '../../../shared/testing';
import { PortfolioReassignment } from '../../domain/portfolio-reassignment';
import { ADMIN_USER_ID, InMemoryIdentityUnitOfWork, TEST_ADMIN, TEST_NOW } from '../../testing';
import { RecordPortfolioReassignmentPart } from './record-portfolio-reassignment-part';

const REASSIGNMENT_ID = '00000000-0000-7000-8000-0000000000e1';
const JOBS = Actor.system('scheduler', ['users:record-portfolio-reassignment']);
const LATER = new Date(TEST_NOW.getTime() + 60_000);

function setup() {
  const uow = new InMemoryIdentityUnitOfWork();
  const reassignment = unwrap(
    PortfolioReassignment.request({
      id: unwrap(parseId<'PortfolioReassignment'>(REASSIGNMENT_ID)),
      fromUserId: '00000000-0000-7000-8000-000000000001',
      toUserId: '00000000-0000-7000-8000-000000000002',
      requestedBy: ADMIN_USER_ID,
      now: TEST_NOW,
    }),
  );
  uow.portfolioReassignments.rows.set(reassignment.id, reassignment.toSnapshot());
  const record = new RecordPortfolioReassignmentPart({ uow, clock: new FixedClock(LATER) });
  return { uow, record };
}

const clientsPart = {
  reassignmentId: REASSIGNMENT_ID,
  part: 'clients' as const,
  moved: { clients: 4, opportunities: 2 },
  skipped: 0,
};
const propertiesPart = {
  reassignmentId: REASSIGNMENT_ID,
  part: 'properties' as const,
  moved: { properties: 3, developments: 0 },
  skipped: 1,
};

describe('RecordPortfolioReassignmentPart', () => {
  it('finishes the reassignment when both modules are done', async () => {
    const { uow, record } = setup();

    const first = await record.execute(clientsPart, JOBS);
    const second = await record.execute(propertiesPart, JOBS);

    expect(unwrap(first)).toEqual({ status: 'running' });
    expect(unwrap(second)).toEqual({ status: 'done' });
    expect(uow.portfolioReassignments.rows.get(REASSIGNMENT_ID)).toMatchObject({
      status: 'done',
      finishedAt: LATER,
      parts: {
        clients: { moved: { clients: 4, opportunities: 2 }, skipped: 0, failure: undefined },
        properties: { moved: { properties: 3, developments: 0 }, skipped: 1, failure: undefined },
      },
    });
  });

  it('marks it failed when a module could not move its part', async () => {
    const { record } = setup();

    await record.execute({ ...clientsPart, failure: 'target_unavailable' }, JOBS);
    const result = await record.execute(propertiesPart, JOBS);

    expect(unwrap(result)).toEqual({ status: 'failed' });
  });

  it('counts a retried part once', async () => {
    const { uow, record } = setup();

    await record.execute(clientsPart, JOBS);
    await record.execute({ ...clientsPart, moved: { clients: 0, opportunities: 0 } }, JOBS);

    expect(uow.portfolioReassignments.rows.get(REASSIGNMENT_ID)?.parts.clients?.moved).toEqual({
      clients: 4,
      opportunities: 2,
    });
  });

  it('fails for an unknown reassignment or an invalid input', async () => {
    const { record } = setup();

    const missing = await record.execute(
      { ...clientsPart, reassignmentId: '00000000-0000-7000-8000-00000000ffff' },
      JOBS,
    );
    const invalid = await record.execute({ ...clientsPart, skipped: -1 }, JOBS);

    expect(missing.isErr() && missing.error).toEqual({ type: 'PortfolioReassignmentNotFound' });
    expect(invalid.isErr() && invalid.error).toEqual({ type: 'InvalidInput' });
  });

  it('only runs as the job, not as a user with users:*', async () => {
    const { record } = setup();

    const result = await record.execute(clientsPart, TEST_ADMIN);

    expect(result.isErr() && result.error).toEqual({ type: 'Forbidden' });
  });
});
