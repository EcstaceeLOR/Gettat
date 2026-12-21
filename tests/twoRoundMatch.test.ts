import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveDoors } from '../src/game/doorLottery.js';
import { resolveTwoRoundMatch } from '../src/game/twoRoundMatch.js';

test('eleven players pass two deadline lotteries and shared-pair ranking chooses a winner', () => {
  const entrants = Array.from({ length: 11 }, (_, i) => `p${i + 1}`);
  const lineups = Object.fromEntries(entrants.map((player, i) => [player, i < 4 ? ['a','b','c','d','e'] : ['f','g','h','i','j']]));
  const firstRequests = entrants.map((player, i) => ({ player, roomId: i < 4 ? 'A' : i < 6 ? 'B' : i < 9 ? 'C' : 'D' }));
  const firstResolution = resolveDoors('match', 1, 3, entrants, firstRequests, 'ab'.repeat(32));
  const team = firstResolution.rooms.find(room => room.id === 'A')!.survivors.slice(0, 2);
  const secondRequests = firstResolution.survivors.map(player => ({ player, roomId: team.includes(player) ? 'X' : player }));
  const first = resolveTwoRoundMatch('match', entrants, lineups, { size: 3, requests: firstRequests, verifiedRandomnessHex: 'ab'.repeat(32) }, {
    size: 2, requests: secondRequests, verifiedRandomnessHex: 'cd'.repeat(32),
  });
  assert.equal(first.first.survivors.length, 6);
  assert.equal(first.second?.survivors.length, 2);
  assert.equal(first.winnerRoomId, 'X');
  assert.equal(first.stakedPoints, 1100);
  assert.equal(first.cancelled, false);
});
