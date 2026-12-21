import { rankTeams, type Room, type TeamScore } from './rules.js';

export interface StrategyTeamReview extends TeamScore {
  readonly sharedPairs: readonly string[];
}

/** Pairs present in every member's locked lineup, in the first member's order. */
export function sharedPairsForTeam(room: Room, lineups: Readonly<Record<string, readonly string[]>>): readonly string[] {
  const [first, ...teammates] = room.members;
  const firstLineup = first ? lineups[first] : undefined;
  if (!firstLineup) return [];
  return firstLineup.filter(pairId => teammates.every(member => lineups[member]?.includes(pairId)));
}

/** Deterministic strategy review: same ranking/tie order as the match rules. */
export function rankStrategyTeams(rooms: readonly Room[], lineups: Readonly<Record<string, readonly string[]>>): StrategyTeamReview[] {
  return rankTeams(rooms, lineups).map(score => ({ ...score, sharedPairs: sharedPairsForTeam({ id: score.roomId, members: score.members, completedAtMs: score.completedAtMs }, lineups) }));
}
