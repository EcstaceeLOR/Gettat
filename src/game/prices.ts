import { validateCanonicalLineup } from './pairs.js';

export interface PriceRecord {
  readonly pairId: string;
  /** Decimal quote-per-base price, serialized to avoid floating point drift. */
  readonly price: string;
  readonly source: string;
  readonly observedAtMs: number;
  readonly precision: number;
}

export interface PriceSnapshot {
  readonly capturedAtMs: number;
  readonly source: string;
  readonly records: Readonly<Record<string, PriceRecord>>;
}

export interface PriceOracle {
  snapshot(pairIds: readonly string[], capturedAtMs: number): Promise<PriceSnapshot>;
}

export interface PayoutWeight {
  readonly wallet: string;
  readonly growthNumerator: string;
  readonly growthDenominator: string;
  readonly shareNumerator: string;
  readonly shareDenominator: string;
  readonly payoutBaseUnits: string;
}

export class PriceError extends Error {
  constructor(public readonly code: string, message: string) {
    super(message);
    this.name = 'PriceError';
  }
}

export type Rational = { n: bigint; d: bigint };
type Fraction = Rational;

function gcd(a: bigint, b: bigint): bigint {
  let left = a < 0n ? -a : a;
  let right = b < 0n ? -b : b;
  while (right) [left, right] = [right, left % right];
  return left || 1n;
}

function reduce(value: Fraction): Fraction {
  if (value.d <= 0n) throw new PriceError('INVALID_PRICE', 'Fraction denominator must be positive');
  const divisor = gcd(value.n, value.d);
  return { n: value.n / divisor, d: value.d / divisor };
}

function add(left: Fraction, right: Fraction): Fraction {
  return reduce({ n: left.n * right.d + right.n * left.d, d: left.d * right.d });
}

function divide(left: Fraction, right: Fraction): Fraction {
  if (right.n <= 0n) throw new PriceError('INVALID_PRICE', 'Price must be greater than zero');
  return reduce({ n: left.n * right.d, d: left.d * right.n });
}

function decimal(value: string, precision: number): Fraction {
  if (!Number.isSafeInteger(precision) || precision < 0 || precision > 18) throw new PriceError('INVALID_PRICE', 'Invalid price precision');
  const [whole = '', fraction = ''] = value.trim().split('.');
  if (!/^\d+$/.test(whole) || !/^\d*$/.test(fraction) || fraction.length > precision) {
    throw new PriceError('INVALID_PRICE', `Invalid price value: ${value}`);
  }
  const scale = 10n ** BigInt(precision);
  return reduce({ n: BigInt(whole) * scale + BigInt((fraction + '0'.repeat(precision)).slice(0, precision) || '0'), d: scale });
}

function recordPrice(record: PriceRecord): Fraction {
  if (!Number.isSafeInteger(record.observedAtMs) || record.observedAtMs < 0) throw new PriceError('INVALID_PRICE', 'Invalid price timestamp');
  const value = decimal(record.price, record.precision);
  if (value.n <= 0n) throw new PriceError('INVALID_PRICE', 'Price must be greater than zero');
  return value;
}

function requiredRecord(snapshot: PriceSnapshot, pairId: string): PriceRecord {
  const record = snapshot.records[pairId];
  if (!record) throw new PriceError('MISSING_PRICE', `Missing price record for ${pairId}`);
  return record;
}

export function ensureFresh(snapshot: PriceSnapshot, nowMs: number, maxAgeMs: number): void {
  if (!Number.isSafeInteger(nowMs) || !Number.isSafeInteger(maxAgeMs) || maxAgeMs < 0) {
    throw new PriceError('INVALID_PRICE', 'Invalid price freshness parameters');
  }
  for (const record of Object.values(snapshot.records)) {
    if (nowMs < record.observedAtMs || nowMs - record.observedAtMs > maxAgeMs) {
      throw new PriceError('STALE_PRICE', `Price record for ${record.pairId} is stale`);
    }
    recordPrice(record);
  }
}

export function growthForLineup(pairIds: readonly string[], start: PriceSnapshot, end: PriceSnapshot): Fraction {
  const lineup = validateCanonicalLineup(pairIds);
  let total: Fraction = { n: 0n, d: 1n };
  for (const pairId of lineup) {
    total = add(total, divide(recordPrice(requiredRecord(end, pairId)), recordPrice(requiredRecord(start, pairId))));
  }
  return reduce({ n: total.n, d: total.d * BigInt(lineup.length) });
}

export function calculatePayoutWeights(
  teamMembers: readonly string[],
  lineups: Readonly<Record<string, readonly string[]>>,
  start: PriceSnapshot,
  end: PriceSnapshot,
  potBaseUnits: bigint,
): PayoutWeight[] {
  if (!Number.isSafeInteger(teamMembers.length) || teamMembers.length < 2 || teamMembers.length > 4 || new Set(teamMembers).size !== teamMembers.length) {
    throw new PriceError('INVALID_TEAM', 'Expected two to four unique winning wallets');
  }
  if (potBaseUnits < 0n) throw new PriceError('INVALID_POT', 'Prize pot cannot be negative');
  const growths = teamMembers.map(wallet => {
    const lineup = lineups[wallet];
    if (!lineup) throw new PriceError('MISSING_LINEUP', `Missing lineup for ${wallet}`);
    return { wallet, growth: growthForLineup(lineup, start, end) };
  });
  let totalGrowth: Fraction = { n: 0n, d: 1n };
  for (const item of growths) totalGrowth = add(totalGrowth, item.growth);
  const raw = growths.map(item => {
    const numerator = potBaseUnits * item.growth.n * totalGrowth.d;
    const denominator = item.growth.d * totalGrowth.n;
    return { ...item, numerator, denominator, payout: numerator / denominator, remainder: numerator % denominator };
  });
  let dust = potBaseUnits - raw.reduce((sum, item) => sum + item.payout, 0n);
  const order = [...raw].sort((left, right) => {
    const comparison = right.remainder * left.denominator - left.remainder * right.denominator;
    if (comparison < 0n) return -1;
    if (comparison > 0n) return 1;
    return left.wallet < right.wallet ? -1 : left.wallet > right.wallet ? 1 : 0;
  });
  let index = 0;
  while (dust > 0n) {
    order[index % order.length]!.payout++;
    dust--;
    index++;
  }
  return raw.map(item => ({
    wallet: item.wallet,
    growthNumerator: item.growth.n.toString(),
    growthDenominator: item.growth.d.toString(),
    shareNumerator: item.numerator.toString(),
    shareDenominator: item.denominator.toString(),
    payoutBaseUnits: item.payout.toString(),
  }));
}
