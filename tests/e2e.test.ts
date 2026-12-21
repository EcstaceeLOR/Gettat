import assert from 'node:assert/strict';
import test from 'node:test';
import { assertPotConservation, commitSettlement, createEscrow, recordDeposit, recordPayout } from '../src/game/escrow.js';
import { buildWinnerPayoutReview, payoutTotal } from '../src/game/results.js';
import { calculatePayoutWeights, ensureFresh, type PriceSnapshot } from '../src/game/prices.js';
import {
  GROUPING_DURATION_MS,
  createMatch,
  eligibleFirstCallSizes,
  eligibleSecondCallSizes,
  transition,
  type MatchAction,
  type MatchState,
} from '../src/game/rules.js';
import { MagicBlockVrfCoordinator, type MagicBlockVrfPayload } from '../src/game/vrf.js';

type Input = MatchAction extends infer Action ? Action extends { expectedVersion: number } ? Omit<Action, 'expectedVersion'> : never : never;

function act(state: MatchState, input: Input): MatchState {
  return transition(state, { ...input, expectedVersion: state.version } as MatchAction);
}

function expectCode(run: () => unknown, code: string): void {
  assert.throws(run, error => (error as { code?: string }).code === code);
}

const core = ['sol-usdc', 'btc-usdc', 'eth-usdc', 'jup-sol', 'bonk-sol'] as const;
const variants = [
  ['sol-usdc', 'btc-usdc', 'eth-usdc', 'ray-sol', 'sigma-sol'],
  ['trump-usdt', 'pyth-usdc', 'ray-sol', 'sigma-sol', 'drift-usdc'],
  ['sol-usdt', 'btc-usdc', 'pyth-usdc', 'ray-sol', 'wif-sol'],
] as const;

function lineupFor(index: number): readonly string[] {
  if (index === 1 || index === 2) return core;
  return variants[(index - 3) % variants.length]!;
}

function lockedMatch(count = 11): MatchState {
  let state = createMatch('e2e-match');
  for (let index = 1; index <= count; index++) state = act(state, { type: 'JOIN_LOBBY', playerId: `p${index}` });
  state = act(state, { type: 'START_PORTFOLIO_LOCK' });
  for (let index = 1; index <= count; index++) state = act(state, { type: 'LOCK_LINEUP', playerId: `p${index}`, pairIds: lineupFor(index) });
  return state;
}

function formRoom(state: MatchState, roomId: string, members: readonly string[], nowMs: number): MatchState {
  state = act(state, { type: 'OPEN_ROOM', roomId, playerId: members[0]!, nowMs });
  for (const playerId of members.slice(1)) state = act(state, { type: 'JOIN_ROOM', roomId, playerId, nowMs: nowMs + 1 });
  return state;
}

function priceSnapshot(capturedAtMs: number, values: Readonly<Record<string, string>>): PriceSnapshot {
  const pairIds = [...new Set(Object.values([core, ...variants]).flat())];
  return {
    capturedAtMs,
    source: 'e2e-oracle',
    records: Object.fromEntries(pairIds.map(pairId => [pairId, {
      pairId, price: values[pairId] ?? '1.000000', source: 'e2e-oracle', observedAtMs: capturedAtMs, precision: 6,
    }])),
  };
}

function vrfPayload(round: 'first' | 'second', eligibleSizes: readonly (2 | 3 | 4)[]): MagicBlockVrfPayload {
  return {
    requestId: `e2e-${round}-request`, matchId: 'e2e-match', round, eligibleSizes,
    rosterHash: 'sha256:e2e-roster', callerSeed: '00'.repeat(32),
    oracleQueue: 'Cuj97ggrhhidhbu39TijNVqE74xvKJ69gDervRUXAxGh',
    callbackProgramId: 'MingleVrf111111111111111111111111111111111', callbackDiscriminator: 'callback_group_size',
  };
}

test('11-player match settles the authoritative winner and UI payout review', async () => {
  const transport = { requestRandomness: async (payload: MagicBlockVrfPayload) => ({ requestTx: `request-tx-${payload.round}` }) };
  const vrf = new MagicBlockVrfCoordinator(transport);
  const firstEligible = eligibleFirstCallSizes(11);
  const firstRequest = await vrf.request(vrfPayload('first', firstEligible), 900);
  const firstFulfilled = vrf.fulfill(firstRequest.requestId, '0'.repeat(63) + '1', 'callback-tx-first', 'proof-first');
  assert.equal(firstFulfilled.selectedSize, 3);

  let state = lockedMatch();
  state = act(state, { type: 'REQUEST_FIRST_CALL' });
  expectCode(() => act(state, { type: 'REVEAL_FIRST_CALL', vrfValue: 1n, nowMs: 1_000, requestId: 'partial-evidence' }), 'INVALID_VRF_EVIDENCE');
  assert.equal(state.phase, 'first-call');
  state = act(state, {
    type: 'REVEAL_FIRST_CALL', vrfValue: BigInt(`0x${firstFulfilled.randomnessHex}`), nowMs: 1_000,
    requestId: firstRequest.requestId, requestTx: firstRequest.requestTx!, callbackTx: firstFulfilled.callbackTx!, proof: firstFulfilled.proof!,
  });
  assert.equal(state.firstCall?.size, 3);
  state = formRoom(state, 'first-a', ['p1', 'p2', 'p3'], 2_000);
  state = formRoom(state, 'first-b', ['p4', 'p5', 'p6'], 3_000);
  state = formRoom(state, 'first-c', ['p7', 'p8', 'p9'], 4_000);
  state = act(state, { type: 'CLOSE_FIRST_ROUND', nowMs: state.deadlineMs! });
  assert.deepEqual(state.firstRoundUngrouped, ['p10', 'p11']);
  assert.equal(state.activePlayers.length, 9);

  const secondEligible = eligibleSecondCallSizes(state.activePlayers.length, state.firstCall!.size);
  const secondPayload = { ...vrfPayload('second', secondEligible), requestId: 'e2e-second-request' };
  const secondRequest = await vrf.request(secondPayload, 190_000);
  const secondFulfilled = vrf.fulfill(secondRequest.requestId, '0'.repeat(64), 'callback-tx-second', 'proof-second');
  assert.equal(secondFulfilled.selectedSize, 2);
  state = act(state, { type: 'REQUEST_SECOND_CALL' });
  state = act(state, {
    type: 'REVEAL_SECOND_CALL', vrfValue: 0n, nowMs: 200_000,
    requestId: secondRequest.requestId, requestTx: secondRequest.requestTx!, callbackTx: secondFulfilled.callbackTx!, proof: secondFulfilled.proof!,
  });
  state = formRoom(state, 'final-a', ['p1', 'p2'], 200_100);
  state = formRoom(state, 'final-b', ['p3', 'p4'], 200_200);
  state = formRoom(state, 'final-c', ['p5', 'p6'], 200_300);
  state = formRoom(state, 'final-d', ['p7', 'p8'], 200_400);
  state = act(state, { type: 'CLOSE_SECOND_ROUND', nowMs: state.deadlineMs! });
  assert.deepEqual(state.secondRoundUngrouped, ['p9']);
  assert.deepEqual(state.winner?.members, ['p1', 'p2']);
  assert.equal(state.winner?.averageOverlap, 5);

  const start = priceSnapshot(300_000, {});
  const end = priceSnapshot(480_000, { 'sol-usdc': '1.12', 'btc-usdc': '1.08', 'eth-usdc': '1.04', 'jup-sol': '1.30', 'bonk-sol': '1.25' });
  const review = buildWinnerPayoutReview(state.winner!.members, state.lineups, start, end, 11_000_000n);
  assert.equal(review.length, 2);
  assert.equal(payoutTotal(review), 11_000_000n);

  let escrow = createEscrow('e2e-match', 'match-authority', 'usdc-devnet', '1000000');
  for (let index = 1; index <= 11; index++) escrow = recordDeposit(escrow, `p${index}`, `deposit-${index}`, '1000000', index);
  escrow = commitSettlement(escrow, 'match-authority', 'settlement-e2e', 'score-e2e', state.winner!.members, review.map(item => item.payoutBaseUnits));
  for (const payout of escrow.payouts) escrow = recordPayout(escrow, payout.wallet, `payout-${payout.wallet}`);
  assert.equal(escrow.status, 'settled');
  assert.equal(escrow.paidBaseUnits, escrow.potBaseUnits);
  assertPotConservation(escrow);
  assert.deepEqual(escrow.payouts.map(item => item.wallet), review.map(item => item.wallet));
  assert.deepEqual(escrow.payouts.map(item => item.amountBaseUnits), review.map(item => item.payoutBaseUnits));
});

test('all alternate calls remain feasible and the second call is always different', () => {
  const expected = [2, 3, 4] as const;
  for (const [index, expectedFirst] of expected.entries()) {
    let state = lockedMatch();
    state = act(state, { type: 'REQUEST_FIRST_CALL' });
    state = act(state, { type: 'REVEAL_FIRST_CALL', vrfValue: BigInt(index), nowMs: 1_000 });
    assert.equal(state.firstCall?.size, expectedFirst);
    const groupCount = Math.floor(11 / expectedFirst);
    for (let room = 0; room < groupCount; room++) {
      const members = Array.from({ length: expectedFirst }, (_, offset) => `p${room * expectedFirst + offset + 1}`);
      state = formRoom(state, `first-${expectedFirst}-${room}`, members, 2_000 + room * 10);
    }
    state = act(state, { type: 'CLOSE_FIRST_ROUND', nowMs: state.deadlineMs! });
    assert.equal(state.phase, 'first-result');
    state = act(state, { type: 'REQUEST_SECOND_CALL' });
    assert.ok(state.pendingEligibleSizes.length > 0);
    assert.ok(state.pendingEligibleSizes.every(size => size !== expectedFirst));
  }
});

test('authoritative room joins reject stale concurrent writers and the exact deadline is closeable', () => {
  let state = lockedMatch(6);
  state = act(state, { type: 'REQUEST_FIRST_CALL' });
  state = act(state, { type: 'REVEAL_FIRST_CALL', vrfValue: 0n, nowMs: 1_000 });
  state = act(state, { type: 'OPEN_ROOM', roomId: 'race', playerId: 'p1', nowMs: 2_000 });
  const concurrentVersion = state.version;
  state = transition(state, { type: 'JOIN_ROOM', roomId: 'race', playerId: 'p2', nowMs: 2_001, expectedVersion: concurrentVersion });
  expectCode(() => transition(state, { type: 'JOIN_ROOM', roomId: 'race', playerId: 'p3', nowMs: 2_001, expectedVersion: concurrentVersion }), 'STALE_VERSION');
  assert.deepEqual(state.currentRooms[0]?.members, ['p1', 'p2']);
  expectCode(() => act(state, { type: 'JOIN_ROOM', roomId: 'late', playerId: 'p3', nowMs: state.deadlineMs! }), 'DEADLINE_PASSED');
  state = formRoom(state, 'race-b', ['p3', 'p4'], 3_000);
  state = formRoom(state, 'race-c', ['p5', 'p6'], 4_000);
  state = act(state, { type: 'CLOSE_FIRST_ROUND', nowMs: state.deadlineMs! });
  assert.equal(state.phase, 'first-result');
  assert.equal(state.lastEventAtMs, 1_000 + GROUPING_DURATION_MS);
});

test('authoritative state remains recoverable when VRF or price data fails', async () => {
  let attempts = 0;
  const vrf = new MagicBlockVrfCoordinator({ requestRandomness: async () => {
    attempts++;
    if (attempts === 1) throw new Error('oracle queue unavailable');
    return { requestTx: 'retry-request-tx' };
  } });
  const payload = vrfPayload('first', [2, 3, 4]);
  await assert.rejects(() => vrf.request(payload, 1_000), { code: 'REQUEST_FAILED' });
  const retried = await vrf.retry(payload.requestId, 'e2e-retry-request', 1_001);
  assert.equal(retried.status, 'pending');
  assert.throws(() => vrf.fulfill(retried.requestId, '00', 'callback', 'proof'), { code: 'INVALID_VRF_CALLBACK' });
  const fulfilled = vrf.fulfill(retried.requestId, '0'.repeat(64), 'callback', 'proof');
  assert.equal(fulfilled.selectedSize, 2);

  const start = priceSnapshot(10, {});
  const endMissing = { ...start, capturedAtMs: 20, records: { 'sol-usdc': { ...start.records['sol-usdc']!, observedAtMs: 20 } } };
  assert.throws(() => calculatePayoutWeights(['p1', 'p2'], { p1: core, p2: core }, start, endMissing, 100n), { code: 'MISSING_PRICE' });
  const stale = priceSnapshot(0, {});
  assert.throws(() => ensureFresh(stale, 20, 10), { code: 'STALE_PRICE' });
});

