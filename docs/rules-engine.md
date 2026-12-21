# Match rules engine

[`src/game/rules.ts`](../src/game/rules.ts) is a pure TypeScript module for the Gettat!!! match lifecycle. It has no wallet, RPC, database, timer, price-feed, or token-transfer side effects. The same constants and scoring functions can be imported by the web app and by an authoritative match coordinator.

## Phases

```text
lobby → portfolio-lock → first-call → first-grouping → first-result
  → second-call → second-grouping → final-result → settled

portfolio-lock ─┐
first-grouping ─┼→ cancelled → refunded
second-grouping ┘
```

`first-call` and `second-call` mean a MagicBlock VRF result is pending. `first-result` records survivors and clears first-round rooms before the different second call. `final-result` records the winner. `settled` and `refunded` only record confirmed transaction IDs; this module does **not** move tokens.

## Core API

- `createMatch(id)` creates version 0 in `lobby`.
- `transition(state, action)` validates a versioned action and returns a new state. It throws `RuleError` with a stable `code` for invalid actions. The input state is not mutated.
- `eligibleFirstCallSizes(count)` and `eligibleSecondCallSizes(count, firstSize)` return sorted candidate sets from `2, 3, 4`.
- `selectGroupSize(candidates, vrfValue)` maps a **256-bit** VRF result to a candidate without modulo bias. An exceptionally rare rejection-tail value raises `VRF_RETRY_REQUIRED` so the VRF integration can request another value.
- `validateLineup`, `sharedPairCount`, `scoreTeam`, and `rankTeams` implement five-pair validation, equal-value overlap, average pairwise team score, and deterministic ranking.

For example:

```ts
import { createMatch, transition } from './src/game/rules.js';

let match = createMatch('match-001');
match = transition(match, {
  type: 'JOIN_LOBBY',
  expectedVersion: match.version,
  playerId: 'walletAddress',
});
match = transition(match, {
  type: 'START_PORTFOLIO_LOCK',
  expectedVersion: match.version,
});
```

After every successful transition, `version` increases by one. A stale `expectedVersion` fails with `STALE_VERSION`. State is JSON-serializable, including the VRF value stored as a decimal string and optional request/callback/proof evidence.

## Grouping and deadlines

- All locked entrants are fixed before the first call. Both calls draw only from a recorded eligible set; the second set excludes the first size.
- `REVEAL_FIRST_CALL` or `REVEAL_SECOND_CALL` starts a three-minute window using the supplied authoritative `nowMs`.
- `OPEN_ROOM` creates a one-person incomplete room. `JOIN_ROOM` fills it. `LEAVE_ROOM` is allowed only while incomplete. A room locks at its called size and records `completedAtMs`.
- An action at or after `deadlineMs` fails with `DEADLINE_PASSED`. `CLOSE_FIRST_ROUND` and `CLOSE_SECOND_ROUND` require `nowMs >= deadlineMs`.
- At the first close, only complete-room members survive. At the second close, complete teams are ranked; ungrouped players are recorded separately. No complete second-round team cancels the match; one complete team wins by default.

Room joins must be applied with an **atomic compare-and-swap** on `version` in persistent state. A client cannot secure a room by merely computing a new state locally. The caller must also supply a trusted server or onchain timestamp; client clocks and client-provided VRF values are not authoritative. The MagicBlock and Solana integration issues will provide those boundaries.

## Score and tie order

For each complete team, compare each pair of members and count identical canonical pair IDs. The score is `totalSharedPairs / C(teamSize, 2)`, between 0 and 5. Pair order and market performance do not affect this score. `rankTeams` uses integer cross multiplication to compare scores, then earliest `completedAtMs`, then code-point order of stable room ID.

Portfolio performance and USDC distribution are separate work in [issue #5](https://github.com/EcstaceeLOR/Gettat/issues/5) and [issue #7](https://github.com/EcstaceeLOR/Gettat/issues/7). Call `RECORD_SETTLEMENT` only after a verified payout transaction, or `RECORD_REFUND` only after a verified cancellation refund.
