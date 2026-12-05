import { describe, expect, it } from 'vitest';

import { caretAfterFormat, formatAmountInput, parseAmountInput } from './amount-format';

describe('parseAmountInput', () => {
  it('drops the thousands separators', () => {
    expect(parseAmountInput('200.000')).toBe('200000');
    expect(parseAmountInput('1.500.000')).toBe('1500000');
  });

  it('keeps up to two decimals after the comma', () => {
    expect(parseAmountInput('1.500,5')).toBe('1500,5');
    expect(parseAmountInput('1500,567')).toBe('1500,56');
    expect(parseAmountInput('1500,')).toBe('1500,');
  });

  it('ignores letters, symbols and a second comma', () => {
    expect(parseAmountInput('$ 12a3,4,5')).toBe('123,45');
  });

  it('removes leading zeros but keeps a zero before the comma', () => {
    expect(parseAmountInput('007')).toBe('7');
    expect(parseAmountInput(',5')).toBe('0,5');
    expect(parseAmountInput('')).toBe('');
  });
});

describe('formatAmountInput', () => {
  it('groups thousands with dots', () => {
    expect(formatAmountInput('200000')).toBe('200.000');
    expect(formatAmountInput('1500000')).toBe('1.500.000');
    expect(formatAmountInput('999')).toBe('999');
  });

  it('shows the decimals with a comma, whatever the stored separator', () => {
    expect(formatAmountInput('1500,5')).toBe('1.500,5');
    expect(formatAmountInput('1500.50')).toBe('1.500,50');
  });

  it('keeps an empty value empty', () => {
    expect(formatAmountInput('')).toBe('');
  });
});

describe('caretAfterFormat', () => {
  it('keeps the caret after the same digits when a dot is added', () => {
    // "2000|" → "2.000|"
    expect(caretAfterFormat('2000', 4, '2.000')).toBe(5);
    // "20|.000" with a digit typed in the middle: "205|.000" → "205.000"
    expect(caretAfterFormat('205.000', 3, '205.000')).toBe(3);
  });

  it('puts the caret at the start when no digit is before it', () => {
    expect(caretAfterFormat('1.000', 0, '1.000')).toBe(0);
  });
});
