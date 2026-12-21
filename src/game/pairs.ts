export type PairStatus = 'active' | 'unavailable';

export interface PairDefinition {
  readonly id: string;
  readonly displayName: string;
  readonly base: string;
  readonly quote: string;
  readonly status: PairStatus;
  readonly unavailableReason?: string;
}

/** The only pair identifiers accepted by the match. Display labels never enter scoring. */
export const PAIR_CATALOG: readonly PairDefinition[] = [
  { id: 'sol-usdc', displayName: 'SOL / USDC', base: 'SOL', quote: 'USDC', status: 'active' },
  { id: 'sol-usdt', displayName: 'SOL / USDT', base: 'SOL', quote: 'USDT', status: 'active' },
  { id: 'btc-usdc', displayName: 'BTC / USDC', base: 'BTC', quote: 'USDC', status: 'active' },
  { id: 'eth-usdc', displayName: 'ETH / USDC', base: 'ETH', quote: 'USDC', status: 'active' },
  { id: 'jup-sol', displayName: 'JUP / SOL', base: 'JUP', quote: 'SOL', status: 'active' },
  { id: 'trump-usdt', displayName: 'TRUMP / USDT', base: 'TRUMP', quote: 'USDT', status: 'active' },
  { id: 'bonk-sol', displayName: 'BONK / SOL', base: 'BONK', quote: 'SOL', status: 'active' },
  { id: 'pyth-usdc', displayName: 'PYTH / USDC', base: 'PYTH', quote: 'USDC', status: 'active' },
  { id: 'ray-sol', displayName: 'RAY / SOL', base: 'RAY', quote: 'SOL', status: 'active' },
  { id: 'sigma-sol', displayName: 'SIGMA / SOL', base: 'SIGMA', quote: 'SOL', status: 'active' },
  { id: 'drift-usdc', displayName: 'DRIFT / USDC', base: 'DRIFT', quote: 'USDC', status: 'active' },
  { id: 'wif-sol', displayName: 'WIF / SOL', base: 'WIF', quote: 'SOL', status: 'active' },
  { id: 'step-usdc', displayName: 'STEP / USDC', base: 'STEP', quote: 'USDC', status: 'unavailable', unavailableReason: 'Pair is delisted from the eligible catalog' },
] as const;

export class PairError extends Error {
  constructor(public readonly code: string, message: string) {
    super(message);
    this.name = 'PairError';
  }
}

export function catalogSnapshot(): PairDefinition[] {
  return PAIR_CATALOG.map(pair => ({ ...pair }));
}

export function validateCanonicalLineup(pairIds: readonly string[]): string[] {
  if (pairIds.length !== 5) throw new PairError('INVALID_LINEUP', 'Choose exactly five trading pairs');
  if (pairIds.some(id => typeof id !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)+$/.test(id))) {
    throw new PairError('INVALID_LINEUP', 'Lineup contains an invalid canonical pair ID');
  }
  if (new Set(pairIds).size !== pairIds.length) throw new PairError('INVALID_LINEUP', 'A lineup cannot contain duplicate pairs');
  const byId = new Map(PAIR_CATALOG.map(pair => [pair.id, pair]));
  for (const id of pairIds) {
    const pair = byId.get(id);
    if (!pair) throw new PairError('UNKNOWN_PAIR', `Pair ${id} is not in the catalog`);
    if (pair.status !== 'active') throw new PairError('PAIR_UNAVAILABLE', `${pair.displayName} is unavailable`);
  }
  return [...pairIds];
}
