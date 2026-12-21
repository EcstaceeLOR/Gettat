import assert from 'node:assert/strict';
import test from 'node:test';
import { calculatePayoutWeights, ensureFresh, growthForLineup, PriceError, type PriceSnapshot } from '../src/game/prices.js';
import { CoinGeckoPriceOracle } from '../server/prices.js';

function snapshot(values: Record<string, string>, capturedAtMs = 1000): PriceSnapshot {
  return {
    capturedAtMs, source: 'test', records: Object.fromEntries(Object.entries(values).map(([pairId, price]) => [pairId, {
      pairId, price, source: 'test', observedAtMs: capturedAtMs, precision: 6,
    }])),
  };
}

const lineup = ['sol-usdc', 'btc-usdc', 'eth-usdc', 'jup-sol', 'bonk-sol'];

test('growth averages mixed quote prices exactly and preserves negative returns', () => {
  const start = snapshot({ 'sol-usdc': '100', 'btc-usdc': '200', 'eth-usdc': '50', 'jup-sol': '2', 'bonk-sol': '1' });
  const end = snapshot({ 'sol-usdc': '110', 'btc-usdc': '180', 'eth-usdc': '25', 'jup-sol': '3', 'bonk-sol': '0.5' }, 2000);
  const growth = growthForLineup(lineup, start, end);
  assert.equal(growth.n, 9n);
  assert.equal(growth.d, 10n);
});

test('missing and stale records fail closed', () => {
  const start = snapshot({ 'sol-usdc': '1' });
  assert.throws(() => growthForLineup(lineup, start, start), { code: 'MISSING_PRICE' });
  assert.throws(() => ensureFresh(snapshot({ 'sol-usdc': '1' }, 10), 20, 5), { code: 'STALE_PRICE' });
  assert.throws(() => ensureFresh(snapshot({ 'sol-usdc': '0' }), 1000, 100), PriceError);
});

test('payout weights conserve the pot and allocate dust deterministically', () => {
  const start = snapshot(Object.fromEntries(lineup.map(pairId => [pairId, '1'])));
  const end = snapshot(Object.fromEntries(lineup.map(pairId => [pairId, '1'])));
  const lineups = {
    alice: lineup,
    bob: ['sol-usdc', 'btc-usdc', 'eth-usdc', 'jup-sol', 'bonk-sol'],
    cara: ['sol-usdc', 'btc-usdc', 'eth-usdc', 'jup-sol', 'bonk-sol'],
  };
  const weights = calculatePayoutWeights(['cara', 'alice', 'bob'], lineups, start, end, 10n);
  assert.deepEqual(weights.map(weight => [weight.wallet, weight.payoutBaseUnits]), [['cara', '3'], ['alice', '4'], ['bob', '3']]);
  assert.equal(weights.reduce((sum, weight) => sum + BigInt(weight.payoutBaseUnits), 0n), 10n);
});

test('CoinGecko adapter freezes mapped quote-per-base records', async () => {
  const oracle = new CoinGeckoPriceOracle('https://prices.test', async () => new Response(JSON.stringify({
    solana: { usd: 100 }, 'usd-coin': { usd: 1 }, 'jupiter-exchange-solana': { usd: 2 },
  }), { status: 200, headers: { 'content-type': 'application/json' } }));
  const result = await oracle.snapshot(['sol-usdc', 'jup-sol'], 1234);
  assert.equal(result.source, 'coingecko-simple-v3');
  assert.equal(result.records['sol-usdc']?.price, '100');
  assert.equal(result.records['jup-sol']?.price, '0.02');
  assert.equal(result.records['jup-sol']?.observedAtMs, 1234);
  const unavailable = new CoinGeckoPriceOracle('https://prices.test', async () => new Response('{}', { status: 503 }));
  await assert.rejects(() => unavailable.snapshot(['sol-usdc'], 1234), { code: 'PRICE_SOURCE_UNAVAILABLE' });
});
