import { describe, expect, it } from 'vitest';

import { isCreditEligible } from './credit-eligibility';

describe('isCreditEligible', () => {
  it('is eligible when the property is marked', () => {
    expect(isCreditEligible({ creditEligible: true, title: 'PH en Floresta' })).toBe(true);
  });

  it('is eligible when the title publishes it, with or without accents', () => {
    const titles = [
      'VENTA • PH • DOS AMBIENTES • PARQUE AVELLANEDA • APTO CRÉDITO',
      'Departamento apta credito en Liniers',
      'Casa apta para crédito hipotecario',
      'PH apto cred. con patio',
    ];
    for (const title of titles) {
      expect(isCreditEligible({ creditEligible: false, title })).toBe(true);
    }
  });

  it('is not eligible when the title denies it', () => {
    for (const title of [
      'PH 2 ambientes NO APTO CRÉDITO',
      'Depto en Liniers, no es apto credito',
    ]) {
      expect(isCreditEligible({ creditEligible: false, title })).toBe(false);
    }
  });

  it('is eligible when marked even if the title denies it', () => {
    expect(isCreditEligible({ creditEligible: true, title: 'PH NO APTO CRÉDITO' })).toBe(true);
  });

  it('is not eligible when neither the data nor the title says so', () => {
    expect(
      isCreditEligible({ creditEligible: false, title: 'PH de 2 ambientes con crédito de luz' }),
    ).toBe(false);
  });
});
