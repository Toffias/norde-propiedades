import { describe, expect, it } from 'vitest';

import { Actor, PORTFOLIO_REASSIGNMENT_BATCH_SIZE, type RequesterActors } from '../../../shared';
import { FixedClock, unwrap } from '../../../shared/testing';
import {
  BRANCH_ID,
  developmentSnapshot,
  InMemoryProducers,
  InMemoryPropertiesUnitOfWork,
  OTHER_USER_ID,
  PRODUCER_ID,
  propertySnapshot,
} from '../../testing';

import { ReassignProducerPortfolio } from './reassign-producer-portfolio';

const NOW = new Date('2026-12-01T12:00:00Z');
const ADMIN_ID = '00000000-0000-7000-8000-0000000000aa';
const TARGET_ID = '00000000-0000-7000-8000-0000000000a5';
const TARGET_BRANCH_ID = '00000000-0000-7000-8000-0000000000b5';
const REASSIGNMENT_ID = '00000000-0000-7000-8000-0000000000e1';
const ADMIN = Actor.user(ADMIN_ID, ['users:*', 'properties:*']);
const JOBS = Actor.system('scheduler', ['properties:reassign-portfolio']);
const INPUT = {
  reassignmentId: REASSIGNMENT_ID,
  fromUserId: PRODUCER_ID,
  toUserId: TARGET_ID,
  requestedBy: ADMIN_ID,
};

/** Un ID de propiedad de prueba por número. */
const propertyId = (n: number) => `00000000-0000-7000-8000-1${n.toString().padStart(11, '0')}`;

function setup(options: { readonly requesterGone?: boolean } = {}) {
  const uow = new InMemoryPropertiesUnitOfWork();
  const requesters: RequesterActors = {
    actorFor: (userId) =>
      Promise.resolve(userId === ADMIN_ID && options.requesterGone !== true ? ADMIN : undefined),
  };
  const handler = new ReassignProducerPortfolio({
    uow,
    producers: new InMemoryProducers(new Map([[TARGET_ID, { branchId: TARGET_BRANCH_ID }]])),
    requesters,
    clock: new FixedClock(NOW),
  });
  return { uow, handler };
}

describe('ReassignProducerPortfolio', () => {
  it('moves the properties and developments to the new producer and branch, audited as the requester', async () => {
    const { uow, handler } = setup();
    const mine = propertySnapshot({ producerUserId: PRODUCER_ID, branchId: BRANCH_ID });
    const trashed = propertySnapshot({
      id: propertyId(2),
      code: 'DEP0002',
      producerUserId: PRODUCER_ID,
      deletedAt: NOW,
    });
    const theirs = propertySnapshot({
      id: propertyId(3),
      code: 'DEP0003',
      producerUserId: OTHER_USER_ID,
    });
    const development = developmentSnapshot({ producerUserId: PRODUCER_ID, branchId: BRANCH_ID });
    for (const row of [mine, trashed, theirs]) uow.properties.rows.set(row.id, row);
    uow.developments.rows.set(development.id, development);

    const result = await handler.execute(INPUT, JOBS);

    expect(unwrap(result)).toEqual({
      reassignmentId: REASSIGNMENT_ID,
      properties: 1,
      developments: 1,
      skipped: 0,
      failure: undefined,
    });
    expect(uow.properties.rows.get(mine.id)).toMatchObject({
      producerUserId: TARGET_ID,
      branchId: TARGET_BRANCH_ID,
    });
    expect(uow.properties.rows.get(trashed.id)?.producerUserId).toBe(PRODUCER_ID);
    expect(uow.properties.rows.get(theirs.id)?.producerUserId).toBe(OTHER_USER_ID);
    expect(uow.developments.rows.get(development.id)).toMatchObject({
      producerUserId: TARGET_ID,
      branchId: TARGET_BRANCH_ID,
    });
    expect(uow.audit.entries).toEqual([
      expect.objectContaining({
        actorId: ADMIN_ID,
        correlationId: REASSIGNMENT_ID,
        action: 'property.producer_changed',
        entityId: mine.id,
        changes: expect.objectContaining({
          producerUserId: { before: PRODUCER_ID, after: TARGET_ID },
        }) as unknown,
      }),
      expect.objectContaining({
        actorId: ADMIN_ID,
        action: 'development.producer_changed',
        entityId: development.id,
        changes: expect.objectContaining({
          producerUserId: { before: PRODUCER_ID, after: TARGET_ID },
        }) as unknown,
      }),
    ]);
    expect(uow.events.published).toContainEqual(
      expect.objectContaining({
        type: 'properties.producer_portfolio_reassigned',
        aggregateId: REASSIGNMENT_ID,
      }),
    );
  });

  it('goes through every batch and finds nothing the second time', async () => {
    const { uow, handler } = setup();
    for (let n = 1; n <= PORTFOLIO_REASSIGNMENT_BATCH_SIZE + 1; n += 1) {
      const row = propertySnapshot({
        id: propertyId(n),
        code: `DEP${n.toString().padStart(4, '0')}`,
        producerUserId: PRODUCER_ID,
      });
      uow.properties.rows.set(row.id, row);
    }

    const first = await handler.execute(INPUT, JOBS);
    const second = await handler.execute(INPUT, JOBS);

    expect(unwrap(first).properties).toBe(PORTFOLIO_REASSIGNMENT_BATCH_SIZE + 1);
    expect(unwrap(second)).toMatchObject({ properties: 0, developments: 0, skipped: 0 });
  });

  it('moves nothing and reports why when the requester or the target is gone', async () => {
    const gone = setup({ requesterGone: true });
    const { uow, handler } = setup();
    const mine = propertySnapshot({ producerUserId: PRODUCER_ID });
    gone.uow.properties.rows.set(mine.id, mine);
    uow.properties.rows.set(mine.id, mine);

    const noRequester = await gone.handler.execute(INPUT, JOBS);
    const noTarget = await handler.execute({ ...INPUT, toUserId: OTHER_USER_ID }, JOBS);

    expect(unwrap(noRequester)).toMatchObject({ properties: 0, failure: 'requester_unavailable' });
    expect(unwrap(noTarget)).toMatchObject({ properties: 0, failure: 'target_unavailable' });
    expect(uow.properties.rows.get(mine.id)?.producerUserId).toBe(PRODUCER_ID);
    expect(uow.events.published.map((e) => e.type)).toEqual([
      'properties.producer_portfolio_reassigned',
    ]);
  });

  it('only runs as the job, with a valid input', async () => {
    const { handler } = setup();

    const asUser = await handler.execute(INPUT, ADMIN);
    const withoutPermission = await handler.execute(INPUT, Actor.system('scheduler', []));
    const invalid = await handler.execute({ ...INPUT, toUserId: 'juan' }, JOBS);

    expect(asUser.isErr() && asUser.error).toEqual({ type: 'Forbidden' });
    expect(withoutPermission.isErr() && withoutPermission.error).toEqual({ type: 'Forbidden' });
    expect(invalid.isErr() && invalid.error).toEqual({ type: 'InvalidInput' });
  });
});
