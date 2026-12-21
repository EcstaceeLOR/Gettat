/**
 * Deterministic escrow state machine shared by the server and settlement UI.
 *
 * Amounts are always represented as base-unit decimal strings at the state
 * boundary. This keeps persisted lobby state JSON-safe and prevents any
 * floating-point arithmetic from entering custody or payout decisions.
 */

export type EscrowStatus = 'open' | 'settlement-pending' | 'settled' | 'refund-pending' | 'refunded';
export type TransferStatus = 'pending' | 'confirmed' | 'failed';

export interface EscrowDeposit {
  readonly wallet: string;
  readonly signature: string;
  readonly amountBaseUnits: string;
  readonly depositedAtMs: number;
}

export interface EscrowTransfer {
  readonly wallet: string;
  readonly amountBaseUnits: string;
  readonly status: TransferStatus;
  readonly transactionId: string | null;
  readonly failure: string | null;
}

export interface EscrowState {
  readonly matchId: string;
  readonly authority: string;
  readonly mint: string;
  readonly stakeBaseUnits: string;
  readonly status: EscrowStatus;
  readonly deposits: readonly EscrowDeposit[];
  readonly potBaseUnits: string;
  readonly settlementId: string | null;
  readonly scoreCommitment: string | null;
  readonly payouts: readonly EscrowTransfer[];
  readonly paidBaseUnits: string;
  readonly refundId: string | null;
  readonly refunds: readonly EscrowTransfer[];
  readonly refundedBaseUnits: string;
}

export class EscrowError extends Error {
  constructor(public readonly code: string, message: string) {
    super(message);
    this.name = 'EscrowError';
  }
}

const MAX_U64 = (1n << 64n) - 1n;

function requireText(value: string, kind: string): void {
  if (typeof value !== 'string' || !value || value.trim() !== value) {
    throw new EscrowError('INVALID_ESCROW_INPUT', `${kind} must be a nonempty stable string`);
  }
}

function amount(value: string, kind: string): bigint {
  requireText(value, kind);
  if (!/^\d+$/.test(value)) throw new EscrowError('INVALID_ESCROW_AMOUNT', `${kind} must be an unsigned base-unit integer`);
  const parsed = BigInt(value);
  if (parsed > MAX_U64) throw new EscrowError('ARITHMETIC_OVERFLOW', `${kind} exceeds the SPL token u64 limit`);
  return parsed;
}

function timestamp(value: number): void {
  if (!Number.isSafeInteger(value) || value < 0) throw new EscrowError('INVALID_ESCROW_INPUT', 'Timestamp must be a nonnegative safe integer');
}

function copyState(state: EscrowState): EscrowState {
  return {
    ...state,
    deposits: state.deposits.map(deposit => ({ ...deposit })),
    payouts: state.payouts.map(payout => ({ ...payout })),
    refunds: state.refunds.map(refund => ({ ...refund })),
  };
}

function transferTotal(transfers: readonly EscrowTransfer[]): bigint {
  return transfers.reduce((total, transfer) => total + amount(transfer.amountBaseUnits, 'Transfer amount'), 0n);
}

function exactTransferPlan(
  wallets: readonly string[],
  amounts: readonly string[],
  expectedTotal: bigint,
  kind: 'payout' | 'refund',
): EscrowTransfer[] {
  if (wallets.length < 1 || wallets.length > 11 || wallets.length !== amounts.length) {
    throw new EscrowError('INVALID_TRANSFER_PLAN', `${kind} plan must have matching wallet and amount entries`);
  }
  if (new Set(wallets).size !== wallets.length) throw new EscrowError('DUPLICATE_RECIPIENT', `${kind} recipients must be unique`);
  wallets.forEach(wallet => requireText(wallet, `${kind} wallet`));
  const transfers = amounts.map((value, index) => {
    const parsed = amount(value, `${kind} amount`);
    if (parsed <= 0n) throw new EscrowError('INVALID_TRANSFER_PLAN', `${kind} amounts must be positive`);
    return { wallet: wallets[index]!, amountBaseUnits: parsed.toString(), status: 'pending' as const, transactionId: null, failure: null };
  });
  if (transferTotal(transfers) !== expectedTotal) {
    throw new EscrowError('POT_MISMATCH', `${kind} plan must account for the complete pot`);
  }
  return transfers;
}

function samePlan(left: readonly EscrowTransfer[], right: readonly EscrowTransfer[]): boolean {
  return left.length === right.length && left.every((transfer, index) => {
    const other = right[index];
    return other?.wallet === transfer.wallet && other.amountBaseUnits === transfer.amountBaseUnits;
  });
}

function assertOpen(state: EscrowState): void {
  if (state.status !== 'open') throw new EscrowError('ESCROW_CLOSED', 'Escrow is no longer accepting this operation');
}

export function createEscrow(matchId: string, authority: string, mint: string, stakeBaseUnits: string): EscrowState {
  requireText(matchId, 'Match ID');
  requireText(authority, 'Escrow authority');
  requireText(mint, 'Token mint');
  const stake = amount(stakeBaseUnits, 'Stake amount');
  if (stake <= 0n) throw new EscrowError('INVALID_ESCROW_AMOUNT', 'Stake amount must be positive');
  return {
    matchId, authority, mint, stakeBaseUnits: stake.toString(), status: 'open', deposits: [],
    potBaseUnits: '0', settlementId: null, scoreCommitment: null, payouts: [], paidBaseUnits: '0',
    refundId: null, refunds: [], refundedBaseUnits: '0',
  };
}

export function recordDeposit(state: EscrowState, wallet: string, signature: string, amountBaseUnits: string, depositedAtMs: number): EscrowState {
  assertOpen(state);
  requireText(wallet, 'Depositor wallet');
  requireText(signature, 'Deposit signature');
  timestamp(depositedAtMs);
  const depositAmount = amount(amountBaseUnits, 'Deposit amount');
  const stake = amount(state.stakeBaseUnits, 'Stake amount');
  if (depositAmount !== stake) throw new EscrowError('STAKE_AMOUNT_MISMATCH', 'Deposit must equal the configured stake');
  if (state.deposits.some(deposit => deposit.wallet === wallet)) throw new EscrowError('DUPLICATE_DEPOSIT', 'Wallet already deposited into this match');
  if (state.deposits.some(deposit => deposit.signature === signature)) throw new EscrowError('DEPOSIT_REPLAY', 'Deposit signature was already used');
  const pot = amount(state.potBaseUnits, 'Pot amount');
  if (pot > MAX_U64 - depositAmount) throw new EscrowError('ARITHMETIC_OVERFLOW', 'Prize pot exceeds the SPL token u64 limit');
  return { ...copyState(state), deposits: [...state.deposits, { wallet, signature, amountBaseUnits: depositAmount.toString(), depositedAtMs }], potBaseUnits: (pot + depositAmount).toString() };
}

export function commitSettlement(
  state: EscrowState,
  caller: string,
  settlementId: string,
  scoreCommitment: string,
  winnerWallets: readonly string[],
  payoutAmountsBaseUnits: readonly string[],
): EscrowState {
  requireText(caller, 'Settlement caller');
  if (caller !== state.authority) throw new EscrowError('UNAUTHORIZED_SETTLEMENT', 'Only the escrow authority can commit settlement');
  requireText(settlementId, 'Settlement ID');
  requireText(scoreCommitment, 'Score commitment');
  if (winnerWallets.length < 2 || winnerWallets.length > 4) throw new EscrowError('INVALID_TRANSFER_PLAN', 'A winning team must contain two to four wallets');
  const pot = amount(state.potBaseUnits, 'Pot amount');
  const plan = exactTransferPlan(winnerWallets, payoutAmountsBaseUnits, pot, 'payout');
  const deposited = new Set(state.deposits.map(deposit => deposit.wallet));
  if (plan.some(payout => !deposited.has(payout.wallet))) throw new EscrowError('UNKNOWN_WINNER', 'Every winner must have a confirmed deposit');
  if (state.status === 'settlement-pending' || state.status === 'settled') {
    if (state.settlementId !== settlementId || state.scoreCommitment !== scoreCommitment || !samePlan(state.payouts, plan)) {
      throw new EscrowError('SETTLEMENT_CONFLICT', 'A different settlement is already recorded');
    }
    return copyState(state);
  }
  if (state.status !== 'open') throw new EscrowError('ESCROW_CLOSED', 'Cannot settle a refunded escrow');
  return { ...copyState(state), status: 'settlement-pending', settlementId, scoreCommitment, payouts: plan };
}

function transfer(state: EscrowState, kind: 'payout' | 'refund', wallet: string, transactionId: string, failure: string | null): EscrowState {
  requireText(wallet, `${kind} wallet`);
  requireText(transactionId, `${kind} transaction`);
  const collection = kind === 'payout' ? state.payouts : state.refunds;
  const index = collection.findIndex(item => item.wallet === wallet);
  if (index < 0) throw new EscrowError('UNKNOWN_RECIPIENT', `Wallet is not in the ${kind} plan`);
  const current = collection[index]!;
  if (current.status === 'confirmed') {
    if (current.transactionId !== transactionId) throw new EscrowError('TRANSFER_CONFLICT', `${kind} already has a different transaction`);
    return copyState(state);
  }
  const nextTransfer: EscrowTransfer = failure === null
    ? { ...current, status: 'confirmed', transactionId, failure: null }
    : { ...current, status: 'failed', transactionId, failure };
  const nextCollection = collection.map((item, itemIndex) => itemIndex === index ? nextTransfer : item);
  const confirmedTotal = transferTotal(nextCollection.filter(item => item.status === 'confirmed'));
  const nextStatus = nextCollection.every(item => item.status === 'confirmed')
    ? (kind === 'payout' ? 'settled' : 'refunded')
    : state.status;
  return kind === 'payout'
    ? { ...copyState(state), payouts: nextCollection, paidBaseUnits: confirmedTotal.toString(), status: nextStatus }
    : { ...copyState(state), refunds: nextCollection, refundedBaseUnits: confirmedTotal.toString(), status: nextStatus };
}

export function recordPayout(state: EscrowState, wallet: string, transactionId: string): EscrowState {
  if (state.status !== 'settlement-pending' && state.status !== 'settled') throw new EscrowError('INVALID_SETTLEMENT_STATE', 'Payouts require a committed settlement');
  return transfer(state, 'payout', wallet, transactionId, null);
}

export function recordPayoutFailure(state: EscrowState, wallet: string, transactionId: string, reason: string): EscrowState {
  if (state.status !== 'settlement-pending') throw new EscrowError('INVALID_SETTLEMENT_STATE', 'Only pending payouts can fail');
  requireText(reason, 'Payout failure');
  return transfer(state, 'payout', wallet, transactionId, reason);
}

export function retryPayout(state: EscrowState, wallet: string): EscrowState {
  if (state.status !== 'settlement-pending') throw new EscrowError('INVALID_SETTLEMENT_STATE', 'Only pending settlements can retry a payout');
  const index = state.payouts.findIndex(item => item.wallet === wallet);
  if (index < 0) throw new EscrowError('UNKNOWN_RECIPIENT', 'Wallet is not in the payout plan');
  const payout = state.payouts[index]!;
  if (payout.status !== 'failed') throw new EscrowError('TRANSFER_NOT_FAILED', 'Only failed payouts can be retried');
  return { ...copyState(state), payouts: state.payouts.map((item, itemIndex) => itemIndex === index ? { ...item, status: 'pending', transactionId: null, failure: null } : item) };
}

export function commitRefund(state: EscrowState, caller: string, refundId: string): EscrowState {
  requireText(caller, 'Refund caller');
  if (caller !== state.authority) throw new EscrowError('UNAUTHORIZED_REFUND', 'Only the escrow authority can commit a refund');
  requireText(refundId, 'Refund ID');
  if (state.status === 'refund-pending' || state.status === 'refunded') {
    if (state.refundId !== refundId) throw new EscrowError('REFUND_CONFLICT', 'A different refund is already recorded');
    return copyState(state);
  }
  if (state.status !== 'open') throw new EscrowError('ESCROW_CLOSED', 'Only an open escrow can be cancelled');
  const refunds = state.deposits.map(deposit => ({ wallet: deposit.wallet, amountBaseUnits: deposit.amountBaseUnits, status: 'pending' as const, transactionId: null, failure: null }));
  return { ...copyState(state), status: refunds.length ? 'refund-pending' : 'refunded', refundId, refunds };
}

export function recordRefund(state: EscrowState, wallet: string, transactionId: string): EscrowState {
  if (state.status !== 'refund-pending' && state.status !== 'refunded') throw new EscrowError('INVALID_REFUND_STATE', 'Refunds require a committed cancellation');
  return transfer(state, 'refund', wallet, transactionId, null);
}

export function recordRefundFailure(state: EscrowState, wallet: string, transactionId: string, reason: string): EscrowState {
  if (state.status !== 'refund-pending') throw new EscrowError('INVALID_REFUND_STATE', 'Only pending refunds can fail');
  requireText(reason, 'Refund failure');
  return transfer(state, 'refund', wallet, transactionId, reason);
}

export function retryRefund(state: EscrowState, wallet: string): EscrowState {
  if (state.status !== 'refund-pending') throw new EscrowError('INVALID_REFUND_STATE', 'Only pending refunds can be retried');
  const index = state.refunds.findIndex(item => item.wallet === wallet);
  if (index < 0) throw new EscrowError('UNKNOWN_RECIPIENT', 'Wallet is not in the refund plan');
  const refund = state.refunds[index]!;
  if (refund.status !== 'failed') throw new EscrowError('TRANSFER_NOT_FAILED', 'Only failed refunds can be retried');
  return { ...copyState(state), refunds: state.refunds.map((item, itemIndex) => itemIndex === index ? { ...item, status: 'pending', transactionId: null, failure: null } : item) };
}

export function assertPotConservation(state: EscrowState): void {
  const pot = amount(state.potBaseUnits, 'Pot amount');
  const deposits = state.deposits.reduce((total, deposit) => total + amount(deposit.amountBaseUnits, 'Deposit amount'), 0n);
  if (deposits !== pot) throw new EscrowError('POT_MISMATCH', 'Recorded deposits do not equal the pot');
  const outgoing = state.status === 'settlement-pending' || state.status === 'settled'
    ? transferTotal(state.payouts)
    : state.status === 'refund-pending' || state.status === 'refunded' ? transferTotal(state.refunds) : 0n;
  if (outgoing > pot) throw new EscrowError('POT_OVERDRAWN', 'Recorded outgoing transfers exceed the pot');
  const confirmed = state.status === 'settlement-pending' || state.status === 'settled'
    ? amount(state.paidBaseUnits, 'Paid amount')
    : amount(state.refundedBaseUnits, 'Refunded amount');
  if (confirmed !== transferTotal((state.status === 'settlement-pending' || state.status === 'settled' ? state.payouts : state.refunds).filter(item => item.status === 'confirmed'))) {
    throw new EscrowError('POT_MISMATCH', 'Recorded transfer total does not match confirmed receipts');
  }
}
