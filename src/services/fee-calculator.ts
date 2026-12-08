import Decimal from 'decimal.js';

export const MIN_TRANSFER_AMOUNT = new Decimal('10.00');
export const MAX_TRANSFER_AMOUNT = new Decimal('1000.00');

const FEE_RATE = new Decimal('0.03');
const MINIMUM_FEE = new Decimal('2.00');
const CURRENCY_DECIMAL_PLACES = 2;

export function calculateFee(amount: Decimal.Value): Decimal {
  let transferAmount: Decimal;

  // Decimal keeps the money calculation exact instead of relying on floating-point maths.
  try {
    transferAmount = new Decimal(amount);
  } catch {
    throw new TypeError('Transfer amount must be a valid number.');
  }

  if (!transferAmount.isFinite()) {
    throw new TypeError('Transfer amount must be a valid number.');
  }

  if (transferAmount.decimalPlaces() > CURRENCY_DECIMAL_PLACES) {
    throw new RangeError('Transfer amount cannot have more than two decimal places.');
  }

  if (
    transferAmount.lessThan(MIN_TRANSFER_AMOUNT) ||
    transferAmount.greaterThan(MAX_TRANSFER_AMOUNT)
  ) {
    throw new RangeError('Transfer amount must be between USD 10.00 and USD 1,000.00.');
  }

  const percentageFee = transferAmount
    .times(FEE_RATE)
    .toDecimalPlaces(CURRENCY_DECIMAL_PLACES, Decimal.ROUND_HALF_UP);

  // Small transfers still carry the USD 2.00 minimum fee.
  return Decimal.max(percentageFee, MINIMUM_FEE);
}
