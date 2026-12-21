import { createHash } from 'node:crypto';
import { resolveDoors, type DoorRequest, type DoorResolution, type DoorSize } from './doorLottery.js';

export interface RoundInput { readonly size: DoorSize; readonly requests: readonly DoorRequest[]; readonly verifiedRandomnessHex: string }
export interface MatchOutcome {
  readonly first: DoorResolution;
  readonly second: DoorResolution | null;
  readonly winnerRoomId: string | null;
  readonly winnerWallets: readonly string[];
  readonly stakedPoints: number;
  readonly cancelled: boolean;
}

function overlap(members: readonly string[], lineups: Readonly<Record<string, readonly string[]>>): number {
  let shared = 0;
  for (let i = 0; i < members.length; i++) for (let j = i + 1; j < members.length; j++) {
    for (const pair of lineups[members[i]!] || []) if (lineups[members[j]!]?.includes(pair)) shared++;
  }
  return shared;
}

/** The input roster must already have one 100 Point stake per player. Randomness must be verified MagicBlock output. */
export function resolveTwoRoundMatch(matchId: string, entrants: readonly string[], lineups: Readonly<Record<string, readonly string[]>>, firstInput: RoundInput, secondInput: RoundInput): MatchOutcome {
  if (entrants.some(player => !lineups[player] || lineups[player]?.length !== 5)) throw new Error('Every entrant needs a locked five-pair lineup');
  if (entrants.length < firstInput.size) throw new Error('The first call is not feasible');
  const first = resolveDoors(matchId, 1, firstInput.size, entrants, firstInput.requests, firstInput.verifiedRandomnessHex);
  const stakedPoints = entrants.length * 100;
  if (secondInput.size === firstInput.size || first.survivors.length < secondInput.size) throw new Error('The second call must be different and feasible');
  const second = resolveDoors(matchId, 2, secondInput.size, first.survivors, secondInput.requests, secondInput.verifiedRandomnessHex);
  const candidates = second.rooms.filter(room => room.survivors.length === secondInput.size);
  if (!candidates.length) return { first, second, winnerRoomId: null, winnerWallets: [], stakedPoints, cancelled: true };
  const comparisons = secondInput.size * (secondInput.size - 1) / 2;
  candidates.sort((a, b) => {
    const score = overlap(b.survivors, lineups) / comparisons - overlap(a.survivors, lineups) / comparisons;
    if (score) return score;
    const tie = (roomId: string) => createHash('sha256').update(`${secondInput.verifiedRandomnessHex}:${second.requestHash}:${roomId}`).digest('hex');
    return tie(a.id).localeCompare(tie(b.id));
  });
  const winner = candidates[0]!;
  return { first, second, winnerRoomId: winner.id, winnerWallets: winner.survivors, stakedPoints, cancelled: false };
}
