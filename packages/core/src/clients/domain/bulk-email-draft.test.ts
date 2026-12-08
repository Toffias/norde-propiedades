import { describe, expect, it } from 'vitest';

import { bulkEmailDraft } from './bulk-email-draft';

const LINKS = [
  { title: 'Depto 3 amb en Palermo', url: 'https://norde.test/propiedades/nor-1' },
  { title: 'PH en Colegiales', url: 'https://norde.test/propiedades/nor-2' },
];

describe('bulkEmailDraft', () => {
  it('writes the message, one block per property and the signature', () => {
    const draft = bulkEmailDraft({
      message: 'Te paso estas opciones.',
      subject: undefined,
      companyName: 'Norde',
      advisorName: 'Camila',
      links: LINKS,
    });

    expect(draft.subject).toBe('Norde: 2 propiedades para vos');
    expect(draft.body).toBe(
      [
        'Te paso estas opciones.',
        'Depto 3 amb en Palermo\nhttps://norde.test/propiedades/nor-1',
        'PH en Colegiales\nhttps://norde.test/propiedades/nor-2',
        'Camila\nNorde',
      ].join('\n\n'),
    );
  });

  it('uses the default message, the chosen subject and the company as signature', () => {
    const draft = bulkEmailDraft({
      message: '  ',
      subject: 'Novedades',
      companyName: 'Norde',
      advisorName: undefined,
      links: LINKS.slice(0, 1),
    });

    expect(draft.subject).toBe('Novedades');
    expect(draft.body.startsWith('¡Hola! Te comparto unas propiedades')).toBe(true);
    expect(draft.body.endsWith('\n\nNorde')).toBe(true);
  });

  it('names a single property in the default subject', () => {
    const draft = bulkEmailDraft({
      message: undefined,
      subject: undefined,
      companyName: 'Norde',
      advisorName: 'Norde',
      links: LINKS.slice(0, 1),
    });

    expect(draft.subject).toBe('Norde: una propiedad para vos');
    expect(draft.body.endsWith('\n\nNorde')).toBe(true);
    expect(draft.body.endsWith('Norde\nNorde')).toBe(false);
  });
});
