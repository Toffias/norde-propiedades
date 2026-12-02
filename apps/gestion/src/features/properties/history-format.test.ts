import { describe, expect, it } from 'vitest';

import { formatAppraisalValue } from '../appraisals/history-format';
import { formatDevelopmentValue } from '../developments/history-format';
import { formatHistoryValue } from './history-format';

describe('formatHistoryValue', () => {
  it('names the currency of the amounts that keep it in its own field', () => {
    expect(formatHistoryValue('amountCurrency', 'USD')).toBe('Dólares (US$)');
    expect(formatHistoryValue('commissionCurrency', 'ARS')).toBe('Pesos ($)');
  });

  it('shows the size and the kind of an attachment', () => {
    expect(formatHistoryValue('attachments.a1.sizeBytes', 2_516_582)).toBe('2,4 MB');
    expect(formatHistoryValue('attachments.a1.mimeType', 'application/pdf')).toBe('PDF');
    expect(formatHistoryValue('attachments.a1.mimeType', 'image/jpeg')).toBe('Imagen');
    expect(
      formatHistoryValue(
        'attachments.a1.mimeType',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      ),
    ).toBe('Word');
    expect(formatHistoryValue('attachments.a1.mimeType', 'application/zip')).toBe('Archivo');
  });

  it('shows rich text as plain text, cut', () => {
    expect(
      formatHistoryValue('description', '<p>Luminoso &amp; amplio.</p><ul><li>Patio</li></ul>'),
    ).toBe('Luminoso & amplio. Patio');
    const long = `<p>${'a'.repeat(200)}</p>`;
    expect(formatHistoryValue('description', long)).toBe(`${'a'.repeat(120)}…`);
    expect(formatHistoryValue('description', '<p></p>')).toBe('—');
  });

  it('applies the same rules in the developments and appraisals history', () => {
    expect(
      formatDevelopmentValue('financingDetails', '<p>Anticipo y <b>36</b> cuotas</p>', {}),
    ).toBe('Anticipo y 36 cuotas');
    expect(formatAppraisalValue('observations', 'Muy buena luz')).toBe('Muy buena luz');
  });
});
