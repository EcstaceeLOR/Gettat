import { calculatePayoutWeights, type PayoutWeight, type PriceSnapshot } from './prices.js';
import type { EscrowState } from './escrow.js';

/** The four settlement states shown in the player-facing proof surface. */
export type SettlementDisplayState = 'pending' | 'failed' | 'refunded' | 'settled';

export interface WinnerPayoutReview extends PayoutWeight {
  /** Decimal growth factor, intended for display only. */
  readonly growthFactor: number;
  /** Share of the pot as a percentage, intended for display only. */
  readonly sharePercent: number;
}

/**
 * Convert custody state into language a player can understand. A failed
 * transfer takes precedence while a settlement/refund is still in progress;
 * this keeps the UI from accidentally presenting a partial payout as final.
 */
export function settlementDisplayState(escrow: EscrowState): SettlementDisplayState {
  if (escrow.status === 'settled') return 'settled';
  if (escrow.status === 'refunded') return 'refunded';
  const transfers = escrow.status === 'refund-pending' ? escrow.refunds : escrow.payouts;
  if (transfers.some(transfer => transfer.status === 'failed')) return 'failed';
  return 'pending';
}

export function buildWinnerPayoutReview(
  teamMembers: readonly string[],
  lineups: Readonly<Record<string, readonly string[]>>,
  start: PriceSnapshot,
  end: PriceSnapshot,
  potBaseUnits: bigint,
): WinnerPayoutReview[] {
  const weights = calculatePayoutWeights(teamMembers, lineups, start, end, potBaseUnits);
  return weights.map(weight => ({
    ...weight,
    growthFactor: Number(weight.growthNumerator) / Number(weight.growthDenominator),
    sharePercent: potBaseUnits === 0n
      ? 0
      : Number(weight.shareNumerator) / Number(weight.shareDenominator) / Number(potBaseUnits) * 100,
  }));
}

export function payoutTotal(payouts: readonly PayoutWeight[]): bigint {
  return payouts.reduce((total, payout) => total + BigInt(payout.payoutBaseUnits), 0n);
}

