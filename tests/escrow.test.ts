import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assertPotConservation,
  commitRefund,
  commitSettlement,
  createEscrow,
  recordDeposit,
  recordPayout,
  recordPayoutFailure,
  recordRefund,
  recordRefundFailure,
  retryPayout,
  retryRefund,
} from '../src/game/escrow.js';

function funded(): ReturnType<typeof createEscrow> {
  let state = createEscrow('match-1', 'authority', 'usdc-mint', '100');
  state = recordDeposit(state, 'alice', 'sig-a', '100', 1);
  state = recordDeposit(state, 'bob', 'sig-b', '100', 2);
  state = recordDeposit(state, 'cara', 'sig-c', '100', 3);
  return state;
}

test('escrow accepts one exact deposit per wallet and rejects replay or mismatch', () => {
  let state = createEscrow('match-1', 'authority', 'usdc-mint', '100');
  state = recordDeposit(state, 'alice', 'sig-a', '100', 1);
  assert.equal(state.potBaseUnits, '100');
  assert.throws(() => recordDeposit(state, 'alice', 'sig-b', '100', 2), { code: 'DUPLICATE_DEPOSIT' });
  assert.throws(() => recordDeposit(state, 'bob', 'sig-a', '100', 2), { code: 'DEPOSIT_REPLAY' });
  assert.throws(() => recordDeposit(state, 'bob', 'sig-b', '99', 2), { code: 'STAKE_AMOUNT_MISMATCH' });
});

test('escrow rejects u64 overflow before custody changes', () => {
  const max = ((1n << 64n) - 1n).toString();
  let state = createEscrow('match-overflow', 'authority', 'usdc-mint', max);
  state = recordDeposit(state, 'alice', 'sig-a', max, 1);
  assert.throws(() => recordDeposit(state, 'bob', 'sig-b', max, 2), { code: 'ARITHMETIC_OVERFLOW' });
  assert.equal(state.potBaseUnits, max);
});

test('settlement is authorized by a committed final score, conserves the pot and is idempotent', () => {
  const plan = ['100', '100', '100'];
  let state = commitSettlement(funded(), 'authority', 'settlement-1', 'score-hash-1', ['alice', 'bob', 'cara'], plan);
  assert.equal(state.status, 'settlement-pending');
  assertPotConservation(state);
  state = recordPayout(state, 'alice', 'tx-a');
  state = recordPayout(state, 'bob', 'tx-b');
  state = recordPayout(state, 'cara', 'tx-c');
  assert.equal(state.status, 'settled');
  assert.equal(state.paidBaseUnits, '300');
  assertPotConservation(state);
  const replay = commitSettlement(state, 'authority', 'settlement-1', 'score-hash-1', ['alice', 'bob', 'cara'], plan);
  assert.deepEqual(replay, state);
  assert.throws(() => commitSettlement(state, 'authority', 'settlement-2', 'score-hash-2', ['alice', 'bob', 'cara'], plan), { code: 'SETTLEMENT_CONFLICT' });
});

test('unauthorized, duplicate and overdrawn settlement plans fail closed', () => {
  const state = funded();
  assert.throws(() => commitSettlement(state, 'intruder', 'settlement-1', 'score-hash-1', ['alice', 'bob'], ['150', '150']), { code: 'UNAUTHORIZED_SETTLEMENT' });
  assert.throws(() => commitSettlement(state, 'authority', 'settlement-1', 'score-hash-1', ['alice', 'alice'], ['150', '150']), { code: 'DUPLICATE_RECIPIENT' });
  assert.throws(() => commitSettlement(state, 'authority', 'settlement-1', 'score-hash-1', ['alice', 'unknown'], ['150', '150']), { code: 'UNKNOWN_WINNER' });
  assert.throws(() => commitSettlement(state, 'authority', 'settlement-1', 'score-hash-1', ['alice', 'bob'], ['200', '200']), { code: 'POT_MISMATCH' });
});

test('failed payout can be retried without changing the recorded amount', () => {
  let state = commitSettlement(funded(), 'authority', 'settlement-1', 'score-hash-1', ['alice', 'bob', 'cara'], ['100', '100', '100']);
  state = recordPayoutFailure(state, 'alice', 'failed-tx', 'RPC timeout');
  assert.equal(state.payouts[0]?.status, 'failed');
  state = retryPayout(state, 'alice');
  state = recordPayout(state, 'alice', 'retry-tx');
  assert.equal(state.paidBaseUnits, '100');
  assertPotConservation(state);
});

test('cancellation creates an idempotent refund plan and supports partial failure recovery', () => {
  let state = commitRefund(funded(), 'authority', 'refund-1');
  assert.equal(state.status, 'refund-pending');
  state = recordRefundFailure(state, 'alice', 'failed-refund', 'wallet temporarily unavailable');
  state = retryRefund(state, 'alice');
  state = recordRefund(state, 'alice', 'refund-a');
  state = recordRefund(state, 'bob', 'refund-b');
  state = recordRefund(state, 'cara', 'refund-c');
  assert.equal(state.status, 'refunded');
  assert.equal(state.refundedBaseUnits, '300');
  assertPotConservation(state);
  assert.deepEqual(commitRefund(state, 'authority', 'refund-1'), state);
  assert.throws(() => commitRefund(state, 'authority', 'refund-2'), { code: 'REFUND_CONFLICT' });
});

test('a live escrow cannot withdraw or settle after cancellation begins', () => {
  const state = commitRefund(funded(), 'authority', 'refund-1');
  assert.throws(() => recordPayout(state, 'alice', 'tx'), { code: 'INVALID_SETTLEMENT_STATE' });
  assert.throws(() => recordDeposit(state, 'dave', 'sig-d', '100', 4), { code: 'ESCROW_CLOSED' });
});
