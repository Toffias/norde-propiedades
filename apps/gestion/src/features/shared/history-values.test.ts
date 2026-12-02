import { describe, expect, it } from 'vitest';

import type { HistoryFormat } from './components/audit-history-grid';
import { formatHistoryChangeValue } from './history-values';

const FORMAT: HistoryFormat = {
  actionLabels: {},
  fieldLabel: (field) => field,
  formatValue: (_field, value) => (value === null ? '—' : `crudo ${JSON.stringify(value)}`),
};
const NAMES = { u1: 'Camila Pérez', t1: 'Vip' };

describe('formatHistoryChangeValue', () => {
  it('names the IDs of reference fields, also in child rows and lists', () => {
    expect(formatHistoryChangeValue(FORMAT, 'agentId', 'u1', NAMES)).toBe('Camila Pérez');
    expect(formatHistoryChangeValue(FORMAT, 'owners.o1.producerUserId', 'u1', NAMES)).toBe(
      'Camila Pérez',
    );
    expect(formatHistoryChangeValue(FORMAT, 'tagIds', ['t1', 'gone'], NAMES)).toBe(
      'Vip, (borrado)',
    );
  });

  it('shows that an ID no longer exists', () => {
    expect(formatHistoryChangeValue(FORMAT, 'clientId', 'gone', NAMES)).toBe('(borrado)');
  });

  it('leaves empty values and other fields to the format of the ficha', () => {
    expect(formatHistoryChangeValue(FORMAT, 'agentId', null, NAMES)).toBe('—');
    expect(formatHistoryChangeValue(FORMAT, 'tagIds', [], NAMES)).toBe('crudo []');
    expect(formatHistoryChangeValue(FORMAT, 'name', 'u1', NAMES)).toBe('crudo "u1"');
  });
});
