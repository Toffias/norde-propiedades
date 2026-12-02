import { describe, expect, it } from 'vitest';

import { Actor, Email } from '../../../shared';
import { FixedClock, SequentialIdGenerator, unwrap } from '../../../shared/testing';
import {
  ADMIN_USER_ID,
  InMemoryIdentityUnitOfWork,
  seedUser,
  TEST_ADMIN,
  TEST_AGENT,
  TEST_NOW,
  testUserId,
  userSnapshot,
} from '../../testing';
import { ReassignUserPortfolio } from './reassign-user-portfolio';

const CAMILA = userSnapshot();
const JUAN = userSnapshot({
  id: testUserId('00000000-0000-7000-8000-000000000002'),
  name: 'Juan Gómez',
  email: unwrap(Email.create('juan@norde.com.ar')),
});
const LUCIA = userSnapshot({
  id: testUserId('00000000-0000-7000-8000-000000000003'),
  name: 'Lucía Díaz',
  email: unwrap(Email.create('lucia@norde.com.ar')),
  status: 'suspended',
});

function setup() {
  const uow = new InMemoryIdentityUnitOfWork();
  for (const user of [CAMILA, JUAN, LUCIA]) seedUser(uow, user);
  const reassign = new ReassignUserPortfolio({
    uow,
    ids: new SequentialIdGenerator(),
    clock: new FixedClock(TEST_NOW),
  });
  return { uow, reassign };
}

describe('ReassignUserPortfolio', () => {
  it('saves a running reassignment, asks the modules to move it and audits it', async () => {
    const { uow, reassign } = setup();

    const result = await reassign.execute({ fromUserId: CAMILA.id, toUserId: JUAN.id }, TEST_ADMIN);

    expect(result.isOk()).toBe(true);
    const { reassignmentId } = unwrap(result);
    expect(uow.portfolioReassignments.rows.get(reassignmentId)).toMatchObject({
      fromUserId: CAMILA.id,
      toUserId: JUAN.id,
      status: 'running',
      requestedBy: ADMIN_USER_ID,
    });
    expect(uow.events.published).toEqual([
      expect.objectContaining({
        type: 'identity.portfolio_reassignment_requested',
        payload: {
          reassignmentId,
          fromUserId: CAMILA.id,
          toUserId: JUAN.id,
          requestedBy: ADMIN_USER_ID,
        },
      }),
    ]);
    expect(uow.audit.entries).toEqual([
      expect.objectContaining({
        kind: 'action',
        action: 'user.portfolio_reassigned',
        entityType: 'user',
        entityId: CAMILA.id,
        changes: { portfolioTo: { before: null, after: JUAN.id } },
      }),
    ]);
  });

  it('also reassigns the portfolio of a suspended user', async () => {
    const { reassign } = setup();

    const result = await reassign.execute({ fromUserId: LUCIA.id, toUserId: JUAN.id }, TEST_ADMIN);

    expect(result.isOk()).toBe(true);
  });

  it('only hands it to an active user', async () => {
    const { uow, reassign } = setup();

    const suspended = await reassign.execute(
      { fromUserId: CAMILA.id, toUserId: LUCIA.id },
      TEST_ADMIN,
    );
    const missing = await reassign.execute(
      { fromUserId: CAMILA.id, toUserId: '00000000-0000-7000-8000-00000000ffff' },
      TEST_ADMIN,
    );

    expect(suspended.isErr() && suspended.error).toEqual({ type: 'TargetUserNotActive' });
    expect(missing.isErr() && missing.error).toEqual({ type: 'TargetUserNotActive' });
    expect(uow.events.published).toEqual([]);
    expect(uow.audit.entries).toEqual([]);
  });

  it('fails for a missing user, the same user or an invalid input', async () => {
    const { reassign } = setup();

    const missing = await reassign.execute(
      { fromUserId: '00000000-0000-7000-8000-00000000ffff', toUserId: JUAN.id },
      TEST_ADMIN,
    );
    const same = await reassign.execute({ fromUserId: JUAN.id, toUserId: JUAN.id }, TEST_ADMIN);
    const invalid = await reassign.execute({ fromUserId: 'camila', toUserId: JUAN.id }, TEST_ADMIN);

    expect(missing.isErr() && missing.error).toEqual({ type: 'UserNotFound' });
    expect(same.isErr() && same.error).toEqual({ type: 'SameUser' });
    expect(invalid.isErr() && invalid.error.type).toBe('InvalidInput');
  });

  it('needs users:reassign-portfolio', async () => {
    const { reassign } = setup();
    const editor = Actor.user(ADMIN_USER_ID, ['users:read', 'users:update', 'users:suspend']);

    const forAgent = await reassign.execute(
      { fromUserId: CAMILA.id, toUserId: JUAN.id },
      TEST_AGENT,
    );
    const forEditor = await reassign.execute({ fromUserId: CAMILA.id, toUserId: JUAN.id }, editor);

    expect(forAgent.isErr() && forAgent.error).toEqual({ type: 'Forbidden' });
    expect(forEditor.isErr() && forEditor.error).toEqual({ type: 'Forbidden' });
  });

  it('does not touch a user with more permissions than the actor (#221)', async () => {
    const { uow, reassign } = setup();
    const delegate = Actor.user(ADMIN_USER_ID, ['users:reassign-portfolio']);

    const result = await reassign.execute({ fromUserId: CAMILA.id, toUserId: JUAN.id }, delegate);

    expect(result.isErr() && result.error.type).toBe('UserHasMorePermissions');
    expect(uow.portfolioReassignments.rows.size).toBe(0);
  });
});
