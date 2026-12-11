import { describe, expect, it } from 'vitest';

import { Phone } from './phone';

describe('Phone.argentineParts', () => {
  it('splits the area code by the numbering plan, inside and outside the AMBA', () => {
    expect(Phone.argentineParts('+5491166000000')).toEqual({
      mobile: true,
      areaCode: '11',
      number: '66000000',
    });
    expect(Phone.argentineParts('+541143210000')).toEqual({
      mobile: false,
      areaCode: '11',
      number: '43210000',
    });
    expect(Phone.argentineParts('+5493515551234')).toEqual({
      mobile: true,
      areaCode: '351',
      number: '5551234',
    });
    expect(Phone.argentineParts('+5492320123456')).toEqual({
      mobile: true,
      areaCode: '2320',
      number: '123456',
    });
  });

  it('has no parts for an invalid number or one of another country', () => {
    expect(Phone.argentineParts('+54911660000')).toBeUndefined();
    expect(Phone.argentineParts('+59899123456')).toBeUndefined();
  });
});
