# Solana Blitz demo runbook

## Judge walkthrough

Open the deployed URL and select **90-sec walkthrough**. Follow the four cards in order:

1. Lock five virtual pairs in the interface preview.
2. In First Round, join a room or use **Simulate deadline** to show the `Gettat !!!` elimination path, then **Replay Survival** and join a complete room to show `Get in jhoor!!!`.
3. In Second Round, regroup into a new room and choose **Reveal strategy result**. The score card explains overlap and the dissolved first-round teams.
4. In Final Results, switch between settlement states and inspect price sources, both VRF proofs, the winning score, payout weights, and devnet explorer links.

The header sound control is opt-in. It stores only a local preference and never starts audio without a click. Reduced-motion users get the same messages without the burst animation.

## Seeded lobby

For a local demo, seed six ready players without editing the database by hand:

```sh
npm run demo:seed
LOBBY_DATA_PATH=data/lobby.json npm run dev
```

The seed contains placeholder wallets and signatures and must never be used as a production escrow state. A real deployment must start with a fresh `LOBBY_DATA_PATH`, a configured devnet escrow wallet, and test-token instructions.

## Two-minute video storyboard

| Time | Shot | Message |
| --- | --- | --- |
| 0:00–0:15 | Hero + pair picker | Gettat!!! turns portfolio overlap into a social game. |
| 0:15–0:40 | First Round ring | MagicBlock VRF calls 03; complete rooms survive. |
| 0:40–1:05 | Second Round rooms | Teams dissolve; a different call of 02 makes strategy matter. |
| 1:05–1:35 | Results proof screen | Shared pairs choose the winner; growth factors split the pot. |
| 1:35–2:00 | Architecture + explorer links | VRF, Ephemeral Rollups, Solana escrow, and test-token limitations are visible. |

Record with browser audio muted by default, then enable the in-app sound option for one short burst if desired. Do not present placeholder explorer IDs or test-token payouts as mainnet transactions.

