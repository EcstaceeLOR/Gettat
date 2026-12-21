# Archived: USDC escrow and settlement

Gettat's current MVP is free-entry. Players do not wager real or test funds, and no escrow wallet is configured or required. This document describes a future optional prize-custody integration only; it is not part of the deployed lobby flow.

Gettat's prize pot is an SPL token vault owned by the on-chain `gettat-escrow` match PDA. The program is deliberately split into small, replay-safe instructions:

1. `initialize` creates a match account and a vault for the configured devnet test-USDC mint.
2. `deposit` transfers exactly the configured stake into the vault and creates one receipt PDA per wallet. The receipt records the wallet, amount, transaction signature bytes and timestamp; the PDA prevents a second deposit by the same wallet.
3. `commit_settlement` is authority-only. It records a score commitment, unique winning wallets and positive integer payout amounts whose sum must equal the pot. No settlement can be committed twice or after cancellation.
4. `pay_winner` transfers one recorded amount from the vault to the recorded winner's token account. The paid flag makes replay impossible, and the match becomes `settled` only after every recorded transfer is complete.
5. `commit_refund` is authority-only and moves an open match into `refund-pending`. `refund_deposit` pays each recorded receipt exactly once; the match becomes `refunded` when the complete pot has returned.

The shared TypeScript state machine in [`src/game/escrow.ts`](../src/game/escrow.ts) mirrors these transitions for the server and tests. It stores all token amounts as base-unit strings, rejects duplicate signatures and wallets, requires an exact pot-conserving plan, and supports recovery after a failed individual transfer without changing the recorded amount.

## Configuration

The MVP uses Solana Devnet and the official devnet test-USDC mint. Set `GETTAT_ESCROW_WALLET` to the deployed authority's token destination for the existing deposit gate, and set `GETTAT_ESCROW_PROGRAM_ID` after deploying the Anchor program. The program ID in `Anchor.toml` is a scaffold placeholder and must be replaced with a Gettat-owned deployment keypair before use.

```sh
anchor build
anchor deploy --provider.cluster devnet
```

There is no protocol fee in the MVP: `deposits = payouts` for a settled match, or `deposits = refunds` for a cancelled match. Mainnet use requires a separate security review.
