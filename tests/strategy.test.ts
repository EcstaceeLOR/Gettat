import assert from 'node:assert/strict';
import test from 'node:test';
import { rankStrategyTeams, sharedPairsForTeam } from '../src/game/strategy.js';

const lineups = {
  alice: ['sol-usdc', 'btc-usdc', 'eth-usdc', 'jup-sol', 'bonk-sol'],
  bob: ['sol-usdc', 'btc-usdc', 'eth-usdc', 'ray-sol', 'sigma-sol'],
  cara: ['sol-usdc', 'btc-usdc', 'pyth-usdc', 'ray-sol', 'sigma-sol'],
  dave: ['trump-usdt', 'bonk-sol', 'pyth-usdc', 'ray-sol', 'sigma-sol'],
};

test('strategy review recomputes pairs shared by every teammate', () => {
  const room = { id: 'room-a', members: ['alice', 'bob', 'cara'], completedAtMs: 100 } as const;
  assert.deepEqual(sharedPairsForTeam(room, lineups), ['sol-usdc', 'btc-usdc']);
  const review = rankStrategyTeams([room], lineups)[0]!;
  assert.equal(review.totalSharedPairs, 9);
  assert.equal(review.averageOverlap, 3);
  assert.deepEqual(review.sharedPairs, ['sol-usdc', 'btc-usdc']);
});

test('strategy ranking keeps overlap first, then completion time and room ID', () => {
  const rooms = [
    { id: 'room-b', members: ['alice', 'bob'], completedAtMs: 100 },
    { id: 'room-a', members: ['cara', 'dave'], completedAtMs: 200 },
  ] as const;
  const ranked = rankStrategyTeams(rooms, lineups);
  assert.deepEqual(ranked.map(team => team.roomId), ['room-b', 'room-a']);
  assert.deepEqual(ranked[0]?.sharedPairs, ['sol-usdc', 'btc-usdc', 'eth-usdc']);
});
