# End-to-end and adversarial tests

Issue #12 is covered by a deterministic local harness. It executes the same authoritative rules, VRF coordinator, price-weight calculation, escrow state machine, and results review used by the app; there are no browser-only shortcuts and no manual edits to `data/lobby.json`.

## Commands

```sh
# Full unit, integration, and adversarial suite
npm test

# Only the repeatable 11-player match harness
npm run test:e2e
```

`npm run test:e2e` builds the TypeScript rules tree and runs `tests/e2e.test.ts` from the emitted `rules-dist/` directory. It is intentionally network-independent: MagicBlock is represented by an injected transport with recorded request/callback/proof evidence, and escrow uses deterministic base-unit state. The same suite can therefore run in CI, on a local validator-backed branch, or before switching the transport to devnet without a database migration.

## Covered match

The main scenario locks five canonical pairs for 11 players, fulfills a MagicBlock VRF first call of 3, eliminates two ungrouped players, fulfills a different second call of 2, eliminates one ungrouped survivor, ranks the complete teams by overlap, and settles the winning pair. It asserts that:

- VRF evidence and selected sizes are persisted into both calls.
- `firstRoundUngrouped`, `secondRoundUngrouped`, and the winner come from authoritative match state.
- Price snapshots produce deterministic payout weights and conserve the complete 11-stake pot.
- The results review and escrow transfer plan contain the same winner wallets and base-unit amounts.
- Every payout receipt transitions escrow to `settled` with no overdraw.

## Adversarial matrix

The harness also exercises:

| Case | Expected result |
| --- | --- |
| First call 2, 3, or 4 | Each remains feasible and the second call is a different eligible size. |
| Same-version room joins | One writer wins; a concurrent stale writer is rejected without mutation. |
| Join at the deadline | Rejected; closing exactly at the deadline is accepted. |
| VRF transport failure | Request becomes retryable; malformed callbacks are rejected; a retry can fulfill. |
| Missing or stale price data | Payout calculation fails closed and does not produce a settlement plan. |
| Failed transfer paths | Existing escrow tests cover retryable payout/refund failure and pot conservation. |
| Disconnect/reconnect | Lobby persistence and SSE reconnect behavior are covered in `tests/lobby.test.ts`. |

All failure paths either leave authoritative state retryable or follow the documented cancellation/refund path. The harness uses devnet-shaped identifiers and test amounts only; it never claims a real USDC payout.

