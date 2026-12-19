import { describe, expect, it } from 'vitest';

import { twoFactorChangeEmail, twoFactorCodeEmail } from './two-factor-emails';

describe('twoFactorCodeEmail', () => {
  it('sends the code with how long it lasts', () => {
    const email = twoFactorCodeEmail({ name: 'Camila', code: '482913', validMinutes: 10 });

    expect(email.subject).toBe('Tu código de verificación: 482913');
    expect(email.text).toContain('Tu código para el panel de Norde es 482913.');
    expect(email.text).toContain('Vence en 10 minutos y sirve una sola vez.');
  });
});

describe('twoFactorChangeEmail', () => {
  const at = new Date('2026-12-19T13:30:00Z');

  it('tells which method was turned on and when, in Buenos Aires time', () => {
    const email = twoFactorChangeEmail({ name: 'Camila', change: 'enabled', method: 'email', at });

    expect(email.subject).toBe('Activaste la verificación en dos pasos');
    expect(email.text).toContain('con un código por email');
    expect(email.text).toContain('10:30');
    expect(email.text).toContain('cerramos tus otras sesiones');
  });

  it('warns when it was turned off or the backup codes changed', () => {
    expect(
      twoFactorChangeEmail({ name: 'Camila', change: 'disabled', method: undefined, at }).subject,
    ).toBe('Desactivaste la verificación en dos pasos');
    expect(
      twoFactorChangeEmail({
        name: 'Camila',
        change: 'backup-codes-regenerated',
        method: 'app',
        at,
      }).text,
    ).toContain('los anteriores ya no sirven');
  });
});
