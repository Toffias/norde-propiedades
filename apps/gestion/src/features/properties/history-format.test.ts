import { describe, expect, it } from 'vitest';

import { formatAppraisalValue } from '../appraisals/history-format';
import { formatDevelopmentValue } from '../developments/history-format';
import { formatHistoryValue, historyFieldLabel } from './history-format';

describe('formatHistoryValue', () => {
  it('names the currency of the amounts that keep it in its own field', () => {
    expect(formatHistoryValue('amountCurrency', 'USD')).toBe('Dólares (US$)');
    expect(formatHistoryValue('commissionCurrency', 'ARS')).toBe('Pesos ($)');
  });

  it('says what happened instead of showing the ID of things without a name', () => {
    expect(formatHistoryValue('reservationId', '01a1e129-e6f1-77aa-9cd5-14797b84d2e6')).toBe(
      'registrada',
    );
    expect(formatHistoryValue('documentId', '01a0f9b9-cf9e-70a3-b8f3-75f2a66c23bc')).toBe(
      'generado',
    );
  });

  it('names a portal publication instead of its ID', () => {
    const field = 'listings.01a1a26b-11d6-76cf-9b51-01c0db1bea2b';
    expect(historyFieldLabel(field)).toBe('Publicación');
    expect(historyFieldLabel(`${field}.status`)).toBe('Publicación: estado');
    expect(historyFieldLabel(`${field}.intent`)).toBe('Publicación: pedido');
    expect(formatHistoryValue(`${field}.intent`, 'closed')).toBe('Dar de baja');
    expect(formatHistoryValue(`${field}.status`, 'published')).toBe('Publicada');
    expect(
      formatHistoryValue(field, {
        listingId: '01a1a26b-11d6-76cf-9b51-01c0db1bea2b',
        portal: 'zonaprop',
        operation: 'sale',
        listingType: 'simple',
        externalId: null,
      }),
    ).toBe('Zonaprop · Venta');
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
