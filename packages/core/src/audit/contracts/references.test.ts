import { describe, expect, it } from 'vitest';

import {
  collectHistoryReferenceIds,
  historyReferenceKind,
  historyReferenceLabel,
  MISSING_REFERENCE_LABEL,
} from './references';

describe('historyReferenceKind', () => {
  it('tells what an ID field references, also inside a child row', () => {
    expect(historyReferenceKind('producerUserId')).toBe('user');
    expect(historyReferenceKind('reservationBranchId')).toBe('branch');
    expect(historyReferenceKind('owners.o1.ownerClientIds')).toBe('client');
    expect(historyReferenceKind('appraisalId')).toBe('appraisal');
    expect(historyReferenceKind('price')).toBeUndefined();
    expect(historyReferenceKind('listings.l1.externalId')).toBeUndefined();
  });
});

describe('collectHistoryReferenceIds', () => {
  it('groups the IDs by kind without repeating them, from lists and nested objects', () => {
    const ids = collectHistoryReferenceIds([
      {
        agentId: { before: 'u1', after: 'u2' },
        tagIds: { before: ['t1'], after: ['t1', 't2'] },
        chances: { before: null, after: [{ userId: 'u2', weight: 2 }] },
        name: { before: 'Ana', after: 'Ana Pérez' },
      },
      { branchId: { before: null, after: 'b1' }, locationId: { before: '', after: null } },
    ]);
    expect(Object.fromEntries(ids)).toEqual({
      user: ['u1', 'u2'],
      tag: ['t1', 't2'],
      branch: ['b1'],
    });
  });

  it('finds nothing when no field holds IDs', () => {
    expect(collectHistoryReferenceIds([{ price: { before: 1, after: 2 } }]).size).toBe(0);
  });
});

describe('historyReferenceLabel', () => {
  it('shows the name, or that it no longer exists', () => {
    expect(historyReferenceLabel({ u1: 'Camila' }, 'u1')).toBe('Camila');
    expect(historyReferenceLabel({}, 'u1')).toBe(MISSING_REFERENCE_LABEL);
  });
});
