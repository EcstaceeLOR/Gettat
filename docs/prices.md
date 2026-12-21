# Virtual portfolio pricing

The pair catalog contains trading-pair identifiers used by virtual lineups. Players do not buy or hold these assets. The current hosted app does not snapshot prices or calculate winner payouts.

The local code in [`server/prices.ts`](../server/prices.ts) and [`src/game/prices.ts`](../src/game/prices.ts) models read-only price snapshots and deterministic portfolio growth weights. It is not connected to the deployed lobby or match service. Any future payout split needs an explicit external prize source and authoritative, timestamped price snapshots; it must not be represented as player-funded escrow.
