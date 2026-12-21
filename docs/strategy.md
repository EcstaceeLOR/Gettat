# Two-round match rules

Each player locks five virtual trading pairs before the match. Every pair has equal value; pair order does not matter. Players do not purchase or hold the assets selected in a lineup.

## Round 1: survival

Mingle calls a group size of 2, 3, or 4. Players choose a room during a timed window. Room occupancy is hidden and a choice is a request, not a guaranteed entry. Each eligible player has one active request. At the deadline the server freezes the eligible roster and choices, then records a canonical request hash before requesting MagicBlock randomness. Rooms with exactly the called size advance everyone. Overcrowded rooms select exactly the called size using the verified random value; each applicant has one equal entry. Underfilled rooms eliminate everyone. Players with no request are eliminated.

## Round 2: strategy

Survivors make fresh hidden room choices for a feasible different group size. The same exact, overcrowded, and underfilled room rules apply. Final surviving teams are ranked by the average number of pairs shared across every pair of teammates. The top team wins.

For a room of size `k`, the score is:

```text
sum(shared pairs across every teammate comparison) / C(k, 2)
```

The ranking helper in [`src/game/strategy.ts`](../src/game/strategy.ts) implements this overlap calculation. The new door resolution helper in [`src/game/doorLottery.ts`](../src/game/doorLottery.ts) consumes a frozen request set and a verified 32-byte random value. Because rooms now close together at a deadline, earlier completion time must not decide ties; a fair final tie rule still needs to be connected to the live match coordinator. Individual portfolio performance and prize distribution require separate authoritative price and payout records; those are not part of the current live backend.

## Implementation status

The deployed API does not yet create match state, accept room requests, freeze deadlines, call MagicBlock VRF, or persist round outcomes. The interface reports this state instead of showing fixed calls or simulated teams. The door resolution and two-round outcome helpers, with their tests, establish the lottery and winner ranking behavior but are not a live game flow. A game costs 100 virtual Mingle Points per entrant; the database can stake and refund those Points atomically, but no match endpoint calls those operations yet.
