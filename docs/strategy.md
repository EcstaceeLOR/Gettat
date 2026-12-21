# Second Round Strategy

The second round starts from the committed first-round survivors, not the old rooms. The new MagicBlock VRF call must be different from the first call and feasible for the survivor count. In the current interactive demo, the first call is `03` and the second call is `02`.

Every complete second-round room is scored from the immutable five-pair lineups:

```text
team score = sum(shared pairs across every teammate comparison) / C(team size, 2)
```

The ranking helper in [`src/game/strategy.ts`](../src/game/strategy.ts) calls the shared rules engine, then exposes the pairs present in every member's lineup for the result explanation. Ranking is deterministic: higher overlap first, then earlier room completion, then stable room ID. An incomplete room never enters the ranking and its members are ungrouped at the deadline.

The Strategy screen keeps both VRF calls visible, marks first-round rooms as dissolved, shows the new countdown and rooms, and reveals the winning team's score plus universal shared pairs. This is intentionally separate from payout math: overlap chooses the winning team; the price layer decides each winner's share of the escrow pot.
