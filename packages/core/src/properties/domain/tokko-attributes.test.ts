import { describe, expect, it } from 'vitest';

import {
  tokkoCondition,
  tokkoCreditEligible,
  tokkoDisposition,
  tokkoOrientation,
  tokkoTag,
} from './tokko-attributes';

describe('tokkoTag', () => {
  it.each([
    ['Agua Corriente', 'service-agua-corriente'],
    ['Agua Potable', 'service-agua-potable'],
    ['Pileta cubierta', 'amenity-pileta-cubierta'],
    ['Lavavajillas', 'amenity-lavavajillas'],
    ['Cloaca', 'service-cloacas'],
    ['Balcón', 'room-balcon'],
    ['Living comedor', 'room-living-comedor'],
    ['Dependencia', 'room-dependencia-de-servicio'],
    ['Quincho', 'room-quincho'],
    ['Aire Acondicionado individual', 'amenity-aire-acondicionado'],
    ['Apto mascotas', 'amenity-apto-mascotas'],
    ['  PILETA ', 'amenity-pileta'],
    ['Pileta Comunitaria', 'amenity-pileta'],
    ['Balcón terraza', 'room-balcon'],
    ['calefacción por aire', 'amenity-calefaccion-por-aire'],
  ])('maps the tag "%s" to the catalog item %s', (name, featureKey) => {
    expect(tokkoTag(name)).toEqual({ kind: 'feature', featureKey });
  });

  it.each([
    ['Apto profesional', 'professionalUse'],
    ['Escritura inmediata', 'immediateDeed'],
    ['Apto crédito', 'creditEligible'],
    ['Amoblado', 'isFurnished'],
    ['Acepta permuta', 'acceptsSwap'],
  ])('maps the tag "%s" to the yes/no attribute %s', (name, flag) => {
    expect(tokkoTag(name)).toEqual({ kind: 'flag', flag });
  });

  it('does not guess tags without an equivalent', () => {
    expect(tokkoTag('Comedor diario')).toBeUndefined();
    expect(tokkoTag('Categoría')).toBeUndefined();
  });
});

describe('Tokko property attributes', () => {
  it('reads the orientation', () => {
    expect(tokkoOrientation('Norte')).toBe('north');
    expect(tokkoOrientation('Sudeste')).toBe('southeast');
    expect(tokkoOrientation('Sureste')).toBe('southeast');
    expect(tokkoOrientation('---')).toBeUndefined();
    expect(tokkoOrientation(undefined)).toBeUndefined();
  });

  it('reads the disposition', () => {
    expect(tokkoDisposition('Frente')).toBe('front');
    expect(tokkoDisposition('Contrafrente')).toBe('back');
    expect(tokkoDisposition('Interno')).toBe('internal');
    expect(tokkoDisposition('')).toBeUndefined();
  });

  it('reads the condition', () => {
    expect(tokkoCondition('A estrenar')).toBe('brand_new');
    expect(tokkoCondition('Excelente')).toBe('excellent');
    expect(tokkoCondition('Muy bueno')).toBe('very_good');
    expect(tokkoCondition('Regular')).toBe('fair');
    expect(tokkoCondition('A reciclar')).toBe('to_renovate');
    expect(tokkoCondition('---')).toBeUndefined();
  });

  it('is credit eligible only when Tokko says so', () => {
    expect(tokkoCreditEligible('Apto crédito')).toBe(true);
    expect(tokkoCreditEligible('No elegible')).toBe(false);
    expect(tokkoCreditEligible('No especificado')).toBe(false);
    expect(tokkoCreditEligible(undefined)).toBe(false);
  });
});
