import { describe, expect, it } from 'vitest';

import { calculateFee } from '../../src/services/fee-calculator';

describe('calculateFee', () => {
  it.each([
    ['10.00', '2.00'],
    ['50.00', '2.00'],
    ['66.67', '2.00'],
    ['100.00', '3.00'],
    ['1000.00', '30.00'],
  ])('calculates the fee for USD %s', (amount, expectedFee) => {
    expect(calculateFee(amount).toFixed(2)).toBe(expectedFee);
  });

  it('rounds percentage fees half up to two decimal places', () => {
    expect(calculateFee('100.50').toFixed(2)).toBe('3.02');
  });

  it('applies the minimum fee after rounding', () => {
    // These amounts sit on either side of the point where the rounded fee exceeds USD 2.00.
    expect(calculateFee('66.83').toFixed(2)).toBe('2.00');
    expect(calculateFee('66.84').toFixed(2)).toBe('2.01');
  });

  it.each(['9.99', '1000.01'])('rejects out-of-range amount %s', (amount) => {
    expect(() => calculateFee(amount)).toThrow(RangeError);
  });

  it('rejects amounts with more than two decimal places', () => {
    expect(() => calculateFee('10.001')).toThrow(RangeError);
  });

  it.each(['not-a-number', Number.NaN, Number.POSITIVE_INFINITY])(
    'rejects invalid amount %s',
    (amount) => {
      expect(() => calculateFee(amount)).toThrow(TypeError);
    },
  );
});
