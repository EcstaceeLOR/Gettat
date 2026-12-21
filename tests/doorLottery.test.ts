import assert from 'node:assert/strict';
import test from 'node:test';
import { doorRequestHash, resolveDoors } from '../src/game/doorLottery.js';

test('overcrowding lottery is independent of request arrival order and never rewards duplicate presses', () => {
  const eligible = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'];
  const requests = eligible.map((player, index) => ({ player, roomId: index < 4 ? 'A' : index < 6 ? 'B' : 'C' }));
  const seed = 'ab'.repeat(32);
  const first = resolveDoors('match-1', 1, 3, eligible, requests, seed);
  const reversed = resolveDoors('match-1', 1, 3, [...eligible].reverse(), [...requests].reverse(), seed);
  assert.deepEqual(first, reversed);
  assert.equal(first.rooms[0]?.status, 'lottery');
  assert.equal(first.rooms[0]?.survivors.length, 3);
  assert.equal(first.rooms[1]?.status, 'underfilled');
  assert.equal(first.rooms[2]?.status, 'exact');
  assert.equal(first.survivors.length, 6);
  assert.equal(first.eliminated.length, 3);
  assert.throws(() => doorRequestHash('match-1', 1, 3, eligible, [...requests, requests[0]!]), /Invalid room requests/);
});

test('a fresh second round uses a different frozen roster and call', () => {
  const first = resolveDoors('match-2', 1, 3, ['a', 'b', 'c', 'd'], ['a', 'b', 'c', 'd'].map(player => ({ player, roomId: 'A' })), '11'.repeat(32));
  const second = resolveDoors('match-2', 2, 2, first.survivors, first.survivors.map(player => ({ player, roomId: 'B' })), '22'.repeat(32));
  assert.notEqual(first.requestHash, second.requestHash);
  assert.equal(second.survivors.length, 2);
  assert.equal(second.eliminated.length, 1);
});
