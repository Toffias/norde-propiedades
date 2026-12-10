import { describe, expect, it } from 'vitest';

import { MAX_DIAGNOSTIC_TEXT_LENGTH, redactDiagnosticText } from './system-health';

describe('redactDiagnosticText', () => {
  it('masks emails and phone numbers', () => {
    expect(
      redactDiagnosticText('No se pudo avisar a ana.perez+web@mail.com al +54 9 11 4096-1746'),
    ).toBe('No se pudo avisar a [email] al [número]');
  });

  it('masks a DNI', () => {
    expect(redactDiagnosticText('Documento 30123456 duplicado')).toBe(
      'Documento [número] duplicado',
    );
  });

  it('keeps ISO dates, short numbers and identifiers', () => {
    const text =
      'Job 019b1e2a-7c3d-7f00-9abc-def012345678 falló el 2026-12-10T12:30:00Z con status 500';

    expect(redactDiagnosticText(text)).toBe(text);
  });

  it('cuts long texts', () => {
    const redacted = redactDiagnosticText('x'.repeat(MAX_DIAGNOSTIC_TEXT_LENGTH + 50));

    expect(redacted).toHaveLength(MAX_DIAGNOSTIC_TEXT_LENGTH + 1);
    expect(redacted.endsWith('…')).toBe(true);
  });
});
