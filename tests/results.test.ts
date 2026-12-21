import test from 'node:test';
import assert from 'node:assert/strict';
import { createEscrow, recordDeposit, commitSettlement, recordPayoutFailure, commitRefund } from '../src/game/escrow.js';
import { buildWinnerPayoutReview, payoutTotal, settlementDisplayState } from '../src/game/results.js';
import type { PriceSnapshot } from '../src/game/prices.js';

const start: PriceSnapshot = {
  capturedAtMs: 1_000,
  source: 'demo-price-oracle',
  records: Object.fromEntries(['sol-usdc', 'btc-usdc', 'eth-usdc', 'jup-sol', 'bonk-sol'].map(pairId => [pairId, {
    pairId, price: '100.000000', source: 'demo-price-oracle', observedAtMs: 1_000, precision: 6,
  }])),
};

const end: PriceSnapshot = {
  capturedAtMs: 2_000,
  source: 'demo-price-oracle',
  records: Object.fromEntries(['sol-usdc', 'btc-usdc', 'eth-usdc', 'jup-sol', 'bonk-sol'].map((pairId, index) => [pairId, {
    pairId, price: `${100 + index * 10}.000000`, source: 'demo-price-oracle', observedAtMs: 2_000, precision: 6,
  }])),
};

function fundedEscrow() {
  let state = createEscrow('match-results', 'authority', 'usdc-devnet', '1000000');
  state = recordDeposit(state, 'alice', 'sig-alice', '1000000', 1_000);
  state = recordDeposit(state, 'bob', 'sig-bob', '1000000', 1_001);
  return state;
}

test('results review exposes growth, percentages, and conserves the pot', () => {
  const payouts = buildWinnerPayoutReview(
    ['alice', 'bob'],
    {
      alice: ['sol-usdc', 'btc-usdc', 'eth-usdc', 'jup-sol', 'bonk-sol'],
      bob: ['sol-usdc', 'btc-usdc', 'eth-usdc', 'jup-sol', 'bonk-sol'],
    },
    start,
    end,
    2_000_000n,
  );
  assert.equal(payouts.length, 2);
  assert.equal(payoutTotal(payouts), 2_000_000n);
  assert.equal(payouts[0]?.sharePercent, 50);
  assert.ok((payouts[0]?.growthFactor ?? 0) > 1);
});

test('settlement display keeps pending, failed, refunded, and settled distinct', () => {
  const committed = commitSettlement(fundedEscrow(), 'authority', 'settlement-1', 'score-1', ['alice', 'bob'], ['1000000', '1000000']);
  assert.equal(settlementDisplayState(committed), 'pending');
  const failed = recordPayoutFailure(committed, 'alice', 'tx-failed', 'devnet simulation failure');
  assert.equal(settlementDisplayState(failed), 'failed');
  const refunded = commitRefund(fundedEscrow(), 'authority', 'refund-1');
  assert.equal(settlementDisplayState(refunded), 'pending');
  let settled = committed;
  settled = { ...settled, status: 'settled' };
  assert.equal(settlementDisplayState(settled), 'settled');
  let refundedDone = refunded;
  refundedDone = { ...refundedDone, status: 'refunded' };
  assert.equal(settlementDisplayState(refundedDone), 'refunded');
});

