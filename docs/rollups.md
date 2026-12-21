# MagicBlock Ephemeral Rollups

Gettat delegates only the high-frequency grouping account to a MagicBlock Ephemeral Rollup. Deposits, lineups, VRF evidence, final prices and escrow stay on Solana; room joins run through the low-latency ER session and are committed back before scoring or settlement.

## State flow

1. The base layer initializes the round account with the active roster, called size and a deadline.
2. The server delegates that PDA to a selected MagicBlock validator. The Router endpoint is `https://devnet-router.magicblock.app/` with websocket endpoint `wss://devnet-router.magicblock.app/`.
3. Players submit atomic `join_room`/`leave_room` transactions during the session. The account rejects duplicate membership, overfilled rooms and transactions after the on-chain deadline.
4. The server-authorized `close_round` instruction computes complete rooms and ungrouped players from the delegated account. A client cannot self-report survival.
5. `commit_and_undelegate` uses `MagicIntentBundleBuilder` to commit the final rooms/eliminations and return ownership to the Gettat program. Scoring and escrow settlement consume only the committed state.

The TypeScript [`EphemeralGroupingCoordinator`](../src/game/rollup.ts) mirrors this lifecycle for the API coordinator. Its serialized mutation queue prevents stale-version races, [`FileGroupingPersistence`](../server/rollup.ts) supports reconnect/reload recovery, and its commit payload includes a deterministic state hash for audit screens.

## Build and deploy

The on-chain scaffold is [`programs/gettat-match/`](../programs/gettat-match/). It follows the current MagicBlock SDK 0.18 Anchor flow (`#[ephemeral]`, `#[delegate]`, `#[commit]`, `MagicIntentBundleBuilder`) for the public validator line.

```sh
anchor build
anchor deploy --provider.cluster devnet
```

The program ID in `Anchor.toml` is a placeholder and must be replaced with the deployed Gettat-owned keypair. Public validators currently include `devnet-us.magicblock.app` and `devnet-router.magicblock.app`; choose one validator and keep the Router/validator configuration aligned.

If delegation or commit fails, the coordinator leaves the state in a retryable `ready` or `closed` phase rather than claiming a round committed. Settlement must not run until `commitTx` and `undelegationTx` are present.
