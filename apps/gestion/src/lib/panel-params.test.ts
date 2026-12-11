import { describe, expect, it } from 'vitest';

import { panelFormKey } from './panel-params';

const ID = '0193f0a0-0000-7000-8000-000000000001';

describe('panelFormKey', () => {
  it('changes when the data loaded for the panel changes, so the form mounts again', () => {
    // Antes de guardar (lo que el panel recuerda) y lo que devuelve el servidor después.
    const before = { id: ID, name: 'Centro', email: undefined, phone: undefined };
    const saved = { id: ID, name: 'Centro', email: 'centro@example.com', phone: '+541146871674' };

    expect(panelFormKey(ID, saved)).not.toBe(panelFormKey(ID, before));
  });

  it('stays the same for the same data, so a refresh does not discard what is being typed', () => {
    const data = { id: ID, name: 'Centro', email: 'centro@example.com' };

    expect(panelFormKey(ID, { ...data })).toBe(panelFormKey(ID, data));
  });

  it('changes with the entity', () => {
    const other = '0193f0a0-0000-7000-8000-000000000002';

    expect(panelFormKey(other, { name: 'Centro' })).not.toBe(panelFormKey(ID, { name: 'Centro' }));
  });
});
