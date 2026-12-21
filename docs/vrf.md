# MagicBlock VRF

Gettat uses MagicBlock Solana VRF for the first and second group-size calls. The onchain callback program lives in [`programs/gettat-vrf/`](../programs/gettat-vrf/), following the current MagicBlock SDK flow. The declared program ID is a scaffold placeholder; generate and deploy a Gettat-owned keypair before using a public environment:

1. `request_group_size` records the round, sorted eligible candidates, and caller seed, then CPI calls `create_request_randomness_ix_const`.
2. MagicBlock adds the request to the configured oracle queue and verifies the VRF proof.
3. The scoped `#[vrf_callback]` callback writes the randomness and selected size to the match account. The callback macro supplies the signer check; browsers never choose a group size.
4. The TypeScript coordinator persists request ID, candidate set, roster hash, request transaction, callback transaction, proof, randomness, and selected size. A failed request can be retried with a new request ID; fulfilled requests reject repeated callbacks.

The default Devnet queue is `Cuj97ggrhhidhbu39TijNVqE74xvKJ69gDervRUXAxGh`. Ephemeral Rollup Devnet uses `5hBR571xnXppuCPveTrctfTU7tJLSN94nq7kv7FRK5Tc`; local development uses the test queues documented by MagicBlock. Keep the queue aligned with where the transaction executes.

## Build and deploy

The selected SDK version is pinned to `ephemeral-rollups-sdk = 0.18` because MagicBlock's public Ephemeral Rollup validator currently follows the 1.1.1 line. With Solana, Rust, and Anchor installed:

```sh
anchor build
anchor deploy --provider.cluster devnet
```

After deployment, update `gettat_vrf` in `Anchor.toml` and configure the callback program ID and queue in the coordinator. The TypeScript lifecycle is transport-agnostic so local VRF, base-layer Devnet, and Ephemeral Rollup transports can all feed the same validated callback state.

## Security boundary

The callback must be invoked through MagicBlock's `#[vrf_callback]` macro. Do not add a browser endpoint that accepts an arbitrary number as a reveal. The coordinator rejects malformed randomness, incomplete proof links, duplicate callbacks, rejection-tail values, and stale/pending request transitions.
