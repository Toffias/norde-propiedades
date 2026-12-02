import { describe, expect, it } from 'vitest';

import type { Id } from '../../shared/domain/id';

import { PortfolioReassignment } from './portfolio-reassignment';

const ID = '00000000-0000-7000-8000-000000000001' as Id<'PortfolioReassignment'>;
const CAMILA = '00000000-0000-7000-8000-0000000000c1';
const JUAN = '00000000-0000-7000-8000-0000000000a1';
const ASKED = new Date('2026-12-01T12:00:00Z');
const FIRST = new Date('2026-12-01T12:01:00Z');
const SECOND = new Date('2026-12-01T12:02:00Z');

const CLIENTS = { moved: { clients: 12, opportunities: 3 }, skipped: 0, failure: undefined };
const PROPERTIES = { moved: { properties: 5, developments: 1 }, skipped: 1, failure: undefined };

function requested() {
  const result = PortfolioReassignment.request({
    id: ID,
    fromUserId: CAMILA,
    toUserId: JUAN,
    requestedBy: 'admin-1',
    now: ASKED,
  });
  if (result.isErr()) throw new Error('expected a reassignment');
  return result.value;
}

describe('PortfolioReassignment', () => {
  it('is born running and asks each module to move its part', () => {
    const reassignment = requested();

    expect(reassignment.toSnapshot()).toMatchObject({ status: 'running', parts: {} });
    expect(reassignment.pullEvents()).toEqual([
      expect.objectContaining({
        type: 'identity.portfolio_reassignment_requested',
        aggregateId: ID,
        payload: { reassignmentId: ID, fromUserId: CAMILA, toUserId: JUAN, requestedBy: 'admin-1' },
      }),
    ]);
  });

  it('does not reassign a portfolio to the same user', () => {
    const result = PortfolioReassignment.request({
      id: ID,
      fromUserId: CAMILA,
      toUserId: CAMILA,
      requestedBy: 'admin-1',
      now: ASKED,
    });

    expect(result.isErr() && result.error).toEqual({ type: 'SameUser' });
  });

  it('keeps running with one part and finishes with both', () => {
    const reassignment = requested();

    expect(reassignment.recordPart('clients', CLIENTS, FIRST)).toBe(true);
    expect(reassignment.toSnapshot()).toMatchObject({ status: 'running', finishedAt: undefined });

    expect(reassignment.recordPart('properties', PROPERTIES, SECOND)).toBe(true);
    expect(reassignment.toSnapshot()).toMatchObject({
      status: 'done',
      parts: { clients: CLIENTS, properties: PROPERTIES },
      finishedAt: SECOND,
    });
  });

  it('does not count a part twice when the job is retried', () => {
    const reassignment = requested();
    reassignment.recordPart('clients', CLIENTS, FIRST);

    const again = { ...CLIENTS, moved: { clients: 0, opportunities: 0 } };
    expect(reassignment.recordPart('clients', again, SECOND)).toBe(false);
    expect(reassignment.toSnapshot().parts.clients).toEqual(CLIENTS);
  });

  it('fails when a part could not be moved', () => {
    const reassignment = requested();
    reassignment.recordPart('clients', { ...CLIENTS, failure: 'target_unavailable' }, FIRST);
    reassignment.recordPart('properties', PROPERTIES, SECOND);

    expect(reassignment.status).toBe('failed');
  });
});
