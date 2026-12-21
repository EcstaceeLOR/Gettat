# Rules engine

[`src/game/rules.ts`](../src/game/rules.ts) is the deterministic TypeScript model for Mingle's intended two-round match. It has no wallet, network, database, timer, price-feed, or token-transfer side effects.

It validates lineups, feasible group calls, room capacity, grouping deadlines, round transitions, and complete teams. Round 1 advances the three highest-overlap complete teams (or all complete teams when fewer than three exist). Round 2 ranks complete teams by average shared-pair count, then earlier completion time and stable room ID.

The rules engine is not connected to the hosted API. The production service still needs authoritative match persistence, MagicBlock VRF callbacks, room grouping, and result records before this model can drive a live match.
