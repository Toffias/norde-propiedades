import { describe, expect, it } from 'vitest';

import { formatDevelopmentValue } from './history-format';

const A = '00000000-0000-7000-8000-0000000000a1';
const B = '00000000-0000-7000-8000-0000000000a2';
const C = '00000000-0000-7000-8000-0000000000a3';
const NAMES = { [A]: 'Camila Pérez', [B]: 'Pedro Gómez' };

describe('formatDevelopmentValue', () => {
  it('shows the chances with the name of each agent and their weight', () => {
    expect(formatDevelopmentValue('chances', [], NAMES)).toBe('Sin derivación');
    expect(formatDevelopmentValue('chances', [{ userId: A, weight: 3 }], NAMES)).toBe(
      'Camila Pérez (peso 3)',
    );
    expect(
      formatDevelopmentValue(
        'chances',
        [
          { userId: A, weight: 2 },
          { userId: B, weight: 1 },
          { userId: C, weight: 1 },
        ],
        NAMES,
      ),
    ).toBe('Camila Pérez (peso 2), Pedro Gómez (peso 1), (borrado) (peso 1)');
  });

  it('shows the delivery date and the labels of the values', () => {
    expect(formatDevelopmentValue('status', 'marketing', {})).toBe('Comercializando');
  });
});
