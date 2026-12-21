import assert from 'node:assert/strict';
import test from 'node:test';
import {
  GROUPING_DURATION_MS,
  createMatch,
  eligibleFirstCallSizes,
  eligibleSecondCallSizes,
  rankTeams,
  scoreTeam,
  selectGroupSize,
  sharedPairCount,
  transition,
  validateLineup,
  type MatchAction,
  type MatchState,
  type Room,
  type RuleError,
} from '../src/game/rules.js';

type WithoutVersion<T> = T extends unknown ? Omit<T, 'expectedVersion'> : never;
type Input = WithoutVersion<MatchAction>;

function act(state: MatchState, input: Input): MatchState {
  return transition(state, { ...input, expectedVersion: state.version } as MatchAction);
}

function expectCode(run: () => unknown, code: string): void {
  assert.throws(run, error => (error as RuleError).code === code);
}

function lineupFor(player: string): string[] {
  return player === 'p1' || player === 'p2'
    ? ['SOL/USDC', 'BTC/USDC', 'ETH/USDC', 'JUP/SOL', 'TRUMP/USDT']
    : Array.from({ length: 5 }, (_, index) => `${player}-PAIR-${index}`);
}

function lockedMatch(count: number): MatchState {
  let state = createMatch('match1');
  for (let i = 1; i <= count; i++) state = act(state, { type: 'JOIN_LOBBY', playerId: `p${i}` });
  state = act(state, { type: 'START_PORTFOLIO_LOCK' });
  for (let i = 1; i <= count; i++) {
    const playerId = `p${i}`;
    state = act(state, { type: 'LOCK_LINEUP', playerId, pairIds: lineupFor(playerId) });
  }
  return state;
}

function formRoom(state: MatchState, id: string, members: readonly string[], nowMs: number): MatchState {
  state = act(state, { type: 'OPEN_ROOM', roomId: id, playerId: members[0]!, nowMs });
  for (const playerId of members.slice(1)) {
    state = act(state, { type: 'JOIN_ROOM', roomId: id, playerId, nowMs });
  }
  return state;
}

function firstGrouping(count = 11, vrfValue = 1n): MatchState {
  let state = act(lockedMatch(count), { type: 'REQUEST_FIRST_CALL' });
  return act(state, { type: 'REVEAL_FIRST_CALL', vrfValue, nowMs: 1000 });
}

test('candidate sets require two possible teams and a different second call', () => {
  assert.deepEqual(eligibleFirstCallSizes(5), []);
  assert.deepEqual(eligibleFirstCallSizes(6), [2, 3]);
  assert.deepEqual(eligibleFirstCallSizes(11), [2, 3, 4]);
  assert.deepEqual(eligibleSecondCallSizes(9, 3), [2, 4]);
  assert.deepEqual(eligibleSecondCallSizes(3, 3), []);
  expectCode(() => eligibleFirstCallSizes(-1), 'INVALID_ROSTER');
});

test('VRF mapping is deterministic, order independent and unbiased', () => {
  assert.equal(selectGroupSize([4, 2, 3], 0n), 2);
  assert.equal(selectGroupSize([3, 4, 2], 1n), 3);
  assert.equal(selectGroupSize([2, 3, 4], 2n), 4);
  expectCode(() => selectGroupSize([2, 2], 1n), 'INVALID_CALL');
  expectCode(() => selectGroupSize([], 1n), 'INVALID_CALL');
  expectCode(() => selectGroupSize([2, 3], -1n), 'INVALID_VRF');
  expectCode(() => selectGroupSize([2, 3, 4], (1n << 256n) - 1n), 'VRF_RETRY_REQUIRED');
});

test('VRF reveal persists request, callback and proof evidence', () => {
  let state = firstGrouping(11, 1n);
  assert.equal(state.firstCall?.size, 3);
  assert.equal(state.firstCall?.requestId, undefined);
  state = act(lockedMatch(11), { type: 'REQUEST_FIRST_CALL' });
  state = act(state, {
    type: 'REVEAL_FIRST_CALL', vrfValue: 1n, nowMs: 1000,
    requestId: 'vrf-request-1', requestTx: 'request-tx-1', callbackTx: 'callback-tx-1', proof: 'proof-1',
  });
  assert.deepEqual({ requestId: state.firstCall?.requestId, requestTx: state.firstCall?.requestTx, callbackTx: state.firstCall?.callbackTx, proof: state.firstCall?.proof }, {
    requestId: 'vrf-request-1', requestTx: 'request-tx-1', callbackTx: 'callback-tx-1', proof: 'proof-1',
  });
});

test('five-pair lineups are unique, immutable snapshots for overlap scoring', () => {
  const input = ['A', 'B', 'C', 'D', 'E'];
  const snapshot = validateLineup(input);
  input[0] = 'CHANGED';
  assert.deepEqual(snapshot, ['A', 'B', 'C', 'D', 'E']);
  assert.equal(sharedPairCount(snapshot, ['A', 'B', 'X', 'Y', 'Z']), 2);
  expectCode(() => validateLineup(['A', 'B', 'C', 'D']), 'INVALID_LINEUP');
  expectCode(() => validateLineup(['A', 'B', 'C', 'D', 'A']), 'INVALID_LINEUP');
  expectCode(() => validateLineup([' A', 'B', 'C', 'D', 'E']), 'INVALID_LINEUP');
});

test('2, 3 and 4-person scores average every teammate comparison', () => {
  const lineups = {
    a: ['A', 'B', 'C', 'D', 'E'],
    b: ['A', 'B', 'C', 'D', 'X'],
    c: ['A', 'B', 'C', 'Y', 'Z'],
    d: ['A', 'B', 'V', 'W', 'X'],
  };
  function room(members: string[]): Room { return { id: members.join(''), members, completedAtMs: 100 }; }
  assert.deepEqual(scoreTeam(room(['a', 'b']), lineups), {
    roomId: 'ab', members: ['a', 'b'], totalSharedPairs: 4, comparisons: 1,
    averageOverlap: 4, completedAtMs: 100,
  });
  const three = scoreTeam(room(['a', 'b', 'c']), lineups);
  assert.equal(three.totalSharedPairs, 10); // 4 + 3 + 3
  assert.equal(three.comparisons, 3);
  assert.equal(three.averageOverlap, 10 / 3);
  const four = scoreTeam(room(['a', 'b', 'c', 'd']), lineups);
  assert.equal(four.comparisons, 6);
  assert.equal(four.totalSharedPairs, 17);
  assert.equal(four.averageOverlap, 17 / 6);
  expectCode(() => scoreTeam({ id: 'bad', members: ['a', 'a'], completedAtMs: 100 }, lineups), 'INVALID_TEAM');
});

test('ranking uses overlap, then completion time, then room ID', () => {
  const lineups = {
    a: ['A', 'B', 'C', 'D', 'E'], b: ['A', 'B', 'C', 'D', 'E'],
    c: ['A', 'B', 'C', 'D', 'E'], d: ['A', 'B', 'C', 'D', 'E'],
    e: ['A', 'B', 'C', 'D', 'E'], f: ['A', 'B', 'X', 'Y', 'Z'],
  };
  const rooms: Room[] = [
    { id: 'z', members: ['a', 'b'], completedAtMs: 10 },
    { id: 'b', members: ['c', 'd'], completedAtMs: 5 },
    { id: 'a', members: ['d', 'e'], completedAtMs: 5 },
    { id: 'low', members: ['e', 'f'], completedAtMs: 1 },
  ];
  assert.deepEqual(rankTeams(rooms, lineups).map(team => team.roomId), ['a', 'b', 'z', 'low']);
  assert.equal(rooms[0]?.id, 'z');
});

test('ranking compares rational averages exactly across different team sizes', () => {
  const lineups = {
    a: ['A', 'B', 'C', 'D', 'E'], b: ['A', 'B', 'C', 'D', 'X'],
    c: ['A', 'B', 'C', 'D', 'E'], d: ['A', 'B', 'C', 'X', 'Y'],
    e: ['A', 'B', 'C', 'U', 'V'],
  };
  const rooms: Room[] = [
    { id: 'three', members: ['c', 'd', 'e'], completedAtMs: 1 }, // (3 + 3 + 3) / 3 = 3
    { id: 'two', members: ['a', 'b'], completedAtMs: 2 }, // 4 / 1 = 4
  ];
  assert.deepEqual(rankTeams(rooms, lineups).map(team => team.roomId), ['two', 'three']);
});

test('11-player match: call 3 then 2, regroup, score and settle', () => {
  let state = firstGrouping();
  assert.equal(state.phase, 'first-grouping');
  assert.equal(state.firstCall?.size, 3);
  assert.equal(state.deadlineMs, 1000 + GROUPING_DURATION_MS);
  state = formRoom(state, 'r1a', ['p1', 'p2', 'p3'], 2000);
  state = formRoom(state, 'r1b', ['p4', 'p5', 'p6'], 3000);
  state = formRoom(state, 'r1c', ['p7', 'p8', 'p9'], 4000);
  state = act(state, { type: 'CLOSE_FIRST_ROUND', nowMs: state.deadlineMs! });
  assert.equal(state.phase, 'first-result');
  assert.deepEqual(state.firstRoundUngrouped, ['p10', 'p11']);
  assert.equal(state.activePlayers.length, 9);
  assert.equal(state.currentRooms.length, 0);

  state = act(state, { type: 'REQUEST_SECOND_CALL' });
  assert.deepEqual(state.pendingEligibleSizes, [2, 4]);
  state = act(state, { type: 'REVEAL_SECOND_CALL', vrfValue: 0n, nowMs: 200_000 });
  assert.equal(state.secondCall?.size, 2);
  assert.notEqual(state.firstCall?.size, state.secondCall?.size);
  state = formRoom(state, 'final-a', ['p1', 'p2'], 200_100);
  state = formRoom(state, 'final-b', ['p3', 'p4'], 200_200);
  state = formRoom(state, 'final-c', ['p5', 'p6'], 200_300);
  state = formRoom(state, 'final-d', ['p7', 'p8'], 200_400);
  state = act(state, { type: 'CLOSE_SECOND_ROUND', nowMs: state.deadlineMs! });
  assert.equal(state.phase, 'final-result');
  assert.deepEqual(state.secondRoundUngrouped, ['p9']);
  assert.equal(state.winner?.roomId, 'final-a');
  assert.equal(state.winner?.averageOverlap, 5);
  state = act(state, { type: 'RECORD_SETTLEMENT', transactionId: 'solana-tx-1' });
  assert.equal(state.phase, 'settled');
  assert.equal(state.settlementTx, 'solana-tx-1');
  expectCode(() => act(state, { type: 'RECORD_SETTLEMENT', transactionId: 'solana-tx-1' }), 'INVALID_PHASE');
});

test('a lobby too small to play cancels after lock and can record a refund', () => {
  let state = lockedMatch(5);
  state = act(state, { type: 'REQUEST_FIRST_CALL' });
  assert.equal(state.phase, 'cancelled');
  assert.equal(state.cancellationReason, 'NO_FEASIBLE_FIRST_CALL');
  state = act(state, { type: 'RECORD_REFUND', transactionId: 'refund-tx' });
  assert.equal(state.phase, 'refunded');
});

test('no complete first-round groups cancels without a second call', () => {
  let state = firstGrouping();
  state = act(state, { type: 'CLOSE_FIRST_ROUND', nowMs: state.deadlineMs! });
  assert.equal(state.phase, 'cancelled');
  assert.equal(state.cancellationReason, 'NO_FEASIBLE_SECOND_CALL');
  assert.equal(state.firstRoundUngrouped.length, 11);
  expectCode(() => act(state, { type: 'REQUEST_SECOND_CALL' }), 'INVALID_PHASE');
});

test('one complete first-round group is insufficient for a different second call', () => {
  let state = firstGrouping();
  state = formRoom(state, 'only', ['p1', 'p2', 'p3'], 2000);
  state = act(state, { type: 'CLOSE_FIRST_ROUND', nowMs: state.deadlineMs! });
  assert.equal(state.phase, 'cancelled');
  assert.equal(state.cancellationReason, 'NO_FEASIBLE_SECOND_CALL');
});

test('no complete final team cancels; one complete final team wins by default', () => {
  function toSecond(): MatchState {
    let state = firstGrouping(6, 1n); // [2,3], so 3 is called
    state = formRoom(state, 'a', ['p1', 'p2', 'p3'], 2000);
    state = formRoom(state, 'b', ['p4', 'p5', 'p6'], 3000);
    state = act(state, { type: 'CLOSE_FIRST_ROUND', nowMs: state.deadlineMs! });
    state = act(state, { type: 'REQUEST_SECOND_CALL' });
    return act(state, { type: 'REVEAL_SECOND_CALL', vrfValue: 0n, nowMs: 200_000 });
  }
  let state = toSecond();
  state = act(state, { type: 'CLOSE_SECOND_ROUND', nowMs: state.deadlineMs! });
  assert.equal(state.phase, 'cancelled');
  assert.equal(state.cancellationReason, 'NO_COMPLETE_FINAL_TEAM');

  state = toSecond();
  state = formRoom(state, 'only', ['p1', 'p2'], 200_100);
  state = act(state, { type: 'CLOSE_SECOND_ROUND', nowMs: state.deadlineMs! });
  assert.equal(state.phase, 'final-result');
  assert.equal(state.winner?.roomId, 'only');
});

test('duplicate, stale, late and phase-skipping actions are rejected', () => {
  let state = createMatch('match1');
  state = act(state, { type: 'JOIN_LOBBY', playerId: 'p1' });
  expectCode(() => transition(state, { type: 'JOIN_LOBBY', playerId: 'p2', expectedVersion: 0 }), 'STALE_VERSION');
  expectCode(() => act(state, { type: 'JOIN_LOBBY', playerId: 'p1' }), 'DUPLICATE_PLAYER');
  expectCode(() => act(state, { type: 'REQUEST_SECOND_CALL' }), 'INVALID_PHASE');

  state = lockedMatch(6);
  expectCode(() => act(state, { type: 'LOCK_LINEUP', playerId: 'p1', pairIds: lineupFor('p1') }), 'DUPLICATE_LINEUP');
  state = act(state, { type: 'REQUEST_FIRST_CALL' });
  state = act(state, { type: 'REVEAL_FIRST_CALL', vrfValue: 0n, nowMs: 1000 });
  expectCode(() => act(state, { type: 'CLOSE_FIRST_ROUND', nowMs: 1001 }), 'TOO_EARLY');
  expectCode(() => act(state, { type: 'OPEN_ROOM', playerId: 'p1', roomId: 'a', nowMs: state.deadlineMs! }), 'DEADLINE_PASSED');
  state = act(state, { type: 'OPEN_ROOM', playerId: 'p1', roomId: 'a', nowMs: 1100 });
  expectCode(() => act(state, { type: 'JOIN_ROOM', playerId: 'p1', roomId: 'a', nowMs: 1100 }), 'ALREADY_GROUPED');
  expectCode(() => act(state, { type: 'OPEN_ROOM', playerId: 'p2', roomId: 'a', nowMs: 1100 }), 'DUPLICATE_ROOM');
  expectCode(() => act(state, { type: 'OPEN_ROOM', playerId: 'p2', roomId: 'b', nowMs: 1099 }), 'STALE_TIME');
  state = act(state, { type: 'JOIN_ROOM', playerId: 'p2', roomId: 'a', nowMs: 1200 });
  expectCode(() => act(state, { type: 'JOIN_ROOM', playerId: 'p3', roomId: 'a', nowMs: 1300 }), 'ROOM_FULL');
  expectCode(() => act(state, { type: 'LEAVE_ROOM', playerId: 'p1', nowMs: 1300 }), 'ROOM_LOCKED');
});

test('a player may leave an incomplete room, then join a different one', () => {
  let state = firstGrouping();
  state = act(state, { type: 'OPEN_ROOM', playerId: 'p1', roomId: 'old', nowMs: 2000 });
  state = act(state, { type: 'LEAVE_ROOM', playerId: 'p1', nowMs: 2100 });
  assert.equal(state.currentRooms.length, 0);
  state = act(state, { type: 'OPEN_ROOM', playerId: 'p2', roomId: 'new', nowMs: 2200 });
  state = act(state, { type: 'JOIN_ROOM', playerId: 'p1', roomId: 'new', nowMs: 2300 });
  assert.deepEqual(state.currentRooms[0]?.members, ['p2', 'p1']);
});

test('concurrent room joins require a fresh version to prevent overfill', () => {
  let state = firstGrouping(6, 0n); // call 2
  state = act(state, { type: 'OPEN_ROOM', playerId: 'p1', roomId: 'room', nowMs: 2000 });
  const version = state.version;
  state = transition(state, { type: 'JOIN_ROOM', playerId: 'p2', roomId: 'room', nowMs: 2100, expectedVersion: version });
  expectCode(() => transition(state, {
    type: 'JOIN_ROOM', playerId: 'p3', roomId: 'room', nowMs: 2100, expectedVersion: version,
  }), 'STALE_VERSION');
  expectCode(() => act(state, { type: 'JOIN_ROOM', playerId: 'p3', roomId: 'room', nowMs: 2200 }), 'ROOM_FULL');
  assert.deepEqual(state.currentRooms[0]?.members, ['p1', 'p2']);
});
