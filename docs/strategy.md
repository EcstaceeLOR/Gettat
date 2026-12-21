# Two-round match rules

Each player locks five virtual trading pairs before the match. Every pair has equal value; pair order does not matter. Players do not purchase or hold the assets selected in a lineup.

## Round 1: survival

Mingle calls a group size of 2, 3, or 4. Players have three minutes to join a complete team of that size. A player who is not in a complete team when time expires is eliminated. The top two or three complete teams advance so the second call can still form at least two teams.

## Round 2: strategy

Survivors regroup into a feasible different group size. Players who do not join a complete team are eliminated. Complete teams are ranked by the average number of pairs shared across every pair of teammates. The top team wins.

For a room of size `k`, the score is:

```text
sum(shared pairs across every teammate comparison) / C(k, 2)
```

The ranking helper in [`src/game/strategy.ts`](../src/game/strategy.ts) implements this overlap calculation and uses earlier room completion as the tie-breaker. Individual portfolio performance and prize distribution require separate authoritative price and payout records; those are not part of the current live backend.

## Implementation status

The TypeScript rules engine models both rounds, but the deployed API does not yet create match state, run grouping deadlines, or persist round outcomes. The interface reports this state instead of showing fixed calls or simulated teams.
