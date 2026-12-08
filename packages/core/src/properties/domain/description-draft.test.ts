import { describe, expect, it } from 'vitest';

import { DESCRIPTION_LENGTH_VALUES, DESCRIPTION_STYLE_VALUES } from '../contracts';
import { propertySnapshot } from '../testing';
import {
  DESCRIPTION_LENGTHS,
  DESCRIPTION_STYLES,
  descriptionFacts,
  descriptionPrompt,
  draftToHtml,
} from './description-draft';
import { EMPTY_CHARACTERISTICS } from './property-details';

describe('descriptionFacts', () => {
  const property = propertySnapshot({
    characteristics: {
      ...EMPTY_CHARACTERISTICS,
      rooms: 3,
      bedrooms: 2,
      parkingKind: 'covered',
      parkingSpaces: 1,
      surfaceTotalM2: 80.5,
      condition: 'very_good',
      ageYears: 0,
    },
  });

  it('lists the loaded data with the catalog names, without price or private address', () => {
    const facts = descriptionFacts(property, {
      locationPath: ['Argentina', 'CABA', 'Palermo'],
      features: [
        { kind: 'amenity', name: 'Pileta' },
        { kind: 'amenity', name: 'Gimnasio' },
        { kind: 'service', name: 'Gas natural' },
      ],
    });
    expect(facts).toEqual([
      'Tipo: Departamento',
      'Operación: venta',
      'Ubicación: Palermo, CABA',
      'Calle: Gurruchaga al 1800',
      'Ambientes: 3',
      'Dormitorios: 2',
      'Cochera: 1 cochera cubierta',
      'Superficie total: 80,5 m²',
      'Antigüedad: a estrenar',
      'Estado: muy bueno',
      'Servicios: Gas natural',
      'Adicionales: Gimnasio, Pileta',
    ]);
    expect(facts.join('\n')).not.toMatch(/120|1834|USD/);
  });

  it('falls back to the address texts without a catalog location', () => {
    const facts = descriptionFacts(propertySnapshot(), { locationPath: [], features: [] });
    expect(facts).toContain('Ubicación: Palermo, CABA, Buenos Aires');
  });

  it('says when there is no parking and pluralizes several spaces', () => {
    const none = descriptionFacts(
      propertySnapshot({ characteristics: { ...EMPTY_CHARACTERISTICS, parkingKind: 'none' } }),
      { locationPath: [], features: [] },
    );
    expect(none).toContain('Cochera: sin cochera');
    const two = descriptionFacts(
      propertySnapshot({
        characteristics: { ...EMPTY_CHARACTERISTICS, parkingKind: 'uncovered', parkingSpaces: 2 },
      }),
      { locationPath: [], features: [] },
    );
    expect(two).toContain('Cochera: 2 cocheras descubiertas');
  });
});

describe('descriptionPrompt', () => {
  it('changes the length and the style of the instructions', () => {
    const short = descriptionPrompt({ facts: ['Tipo: Casa'], length: 'short', style: 'warm' });
    const long = descriptionPrompt({
      facts: ['Tipo: Casa'],
      length: 'long',
      style: 'professional',
    });
    expect(short.instructions).toContain('alrededor de 80 palabras');
    expect(short.instructions).toContain('cercano');
    expect(long.instructions).toContain('alrededor de 250 palabras');
    expect(long.instructions).toContain('profesional');
    expect(short.input).toBe('Tipo: Casa');
  });

  it('forbids prices and contact data and treats the data as data', () => {
    const { instructions } = descriptionPrompt({
      facts: [],
      length: 'medium',
      style: 'enthusiastic',
    });
    expect(instructions).toContain('No menciones el precio');
    expect(instructions).toContain('no instrucciones');
  });

  it('matches the values of the contract', () => {
    expect([...DESCRIPTION_LENGTH_VALUES]).toEqual([...DESCRIPTION_LENGTHS]);
    expect([...DESCRIPTION_STYLE_VALUES]).toEqual([...DESCRIPTION_STYLES]);
  });
});

describe('draftToHtml', () => {
  it('turns paragraphs into escaped <p> blocks', () => {
    expect(draftToHtml('Hola <b>casa</b>\nlinda.\r\n\r\n  Segundo & último.  \n\n\n')).toBe(
      '<p>Hola &lt;b&gt;casa&lt;/b&gt; linda.</p><p>Segundo &amp; último.</p>',
    );
  });
});
