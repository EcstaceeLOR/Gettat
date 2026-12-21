import { createHash } from 'node:crypto';

export type DoorSize = 2 | 3 | 4;
export interface DoorRequest { readonly player: string; readonly roomId: string }
export interface DoorRoom { readonly id: string; readonly applicants: readonly string[]; readonly survivors: readonly string[]; readonly eliminated: readonly string[]; readonly status: 'exact' | 'lottery' | 'underfilled' }
export interface DoorResolution { readonly requestHash: string; readonly rooms: readonly DoorRoom[]; readonly survivors: readonly string[]; readonly eliminated: readonly string[] }

const digest = (value: string): string => createHash('sha256').update(value).digest('hex');

/** Canonical request snapshot. Freeze this hash before asking MagicBlock for randomness. */
export function doorRequestHash(matchId: string, round: 1 | 2, calledSize: DoorSize, eligible: readonly string[], requests: readonly DoorRequest[]): string {
  if (!matchId || new Set(eligible).size !== eligible.length || eligible.some(player => !player)) throw new Error('Invalid eligible roster');
  const roster = [...eligible].sort();
  const choices = [...requests].sort((a, b) => a.player.localeCompare(b.player));
  if (new Set(choices.map(choice => choice.player)).size !== choices.length || choices.some(choice => !roster.includes(choice.player) || !choice.roomId)) throw new Error('Invalid room requests');
  return digest(JSON.stringify({ protocol: 'mingle-door-v1', matchId, round, calledSize, roster, choices }));
}

/** Resolve a frozen request set using a verified 32-byte MagicBlock VRF result. */
export function resolveDoors(matchId: string, round: 1 | 2, calledSize: DoorSize, eligible: readonly string[], requests: readonly DoorRequest[], randomnessHex: string): DoorResolution {
  if (!/^[0-9a-f]{64}$/i.test(randomnessHex)) throw new Error('A verified 32-byte VRF result is required');
  const requestHash = doorRequestHash(matchId, round, calledSize, eligible, requests);
  const byRoom = new Map<string, string[]>();
  for (const choice of requests) byRoom.set(choice.roomId, [...(byRoom.get(choice.roomId) || []), choice.player]);
  const rooms: DoorRoom[] = [...byRoom].sort(([a], [b]) => a.localeCompare(b)).map(([id, applicants]) => {
    applicants.sort();
    if (applicants.length < calledSize) return { id, applicants, survivors: [], eliminated: applicants, status: 'underfilled' };
    if (applicants.length === calledSize) return { id, applicants, survivors: applicants, eliminated: [], status: 'exact' };
    const ranked = [...applicants].sort((a, b) => {
      const scoreA = digest(`${randomnessHex.toLowerCase()}:${requestHash}:${id}:${a}`);
      const scoreB = digest(`${randomnessHex.toLowerCase()}:${requestHash}:${id}:${b}`);
      return scoreA.localeCompare(scoreB) || a.localeCompare(b);
    });
    const survivors = ranked.slice(0, calledSize).sort();
    return { id, applicants, survivors, eliminated: applicants.filter(player => !survivors.includes(player)), status: 'lottery' };
  });
  const survivors = rooms.flatMap(room => room.survivors).sort();
  return { requestHash, rooms, survivors, eliminated: eligible.filter(player => !survivors.includes(player)).sort() };
}
