# MagicBlock Ephemeral Rollup status

Mingle does not yet send live room joins to a MagicBlock Ephemeral Rollup. The match program in [`programs/gettat-match/`](../programs/gettat-match/) is a scaffold and is not deployed. The web app and Supabase API currently support lobby membership, readiness, and lineup locking only.

The planned state flow is:

1. Create a match and initialize its round state on Solana.
2. Delegate the high-frequency room state to a selected MagicBlock validator.
3. Let players join or leave rooms during the grouping deadline.
4. Close the round authoritatively, eliminate players who are not in complete teams, and commit the room state.
5. Score only committed complete rooms.

Before advertising live grouping, deploy the Mingle-owned match program, connect a verified client and API transport, and persist committed match state and transaction signatures. The TypeScript [`EphemeralGroupingCoordinator`](../src/game/rollup.ts) currently models state transitions but is not connected to the hosted service.
