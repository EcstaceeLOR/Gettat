# Gettat!!!

**The market is social.** Gettat!!! is a two-round multiplayer survival game for Solana. Players lock a virtual lineup of five trading pairs, scramble into groups when a random number is called, and try to form the team with the strongest portfolio overlap. The winning team shares a USDC prize pot; each winner's share depends on how their own lineup performed.

> **Status:** the deterministic match rules engine, canonical five-pair lineup lock, verifiable price layer, MagicBlock VRF callback scaffold, Ephemeral Rollup grouping scaffold, devnet USDC escrow/settlement scaffold, responsive interface preview, wallet sign-in, seeded demo walkthrough, interactive First/Second Round surfaces, auditable results/proof surface, and release runbook are implemented. End-to-end chain wiring and production hardening remain explicit limitations.

![Gettat!!! grouping-symbol wordmark](docs/design/gettat-logo.svg)

## The game

1. **Join and lock.** Players connect a Solana wallet, enter a lobby, and choose **five distinct trading pairs** from a fixed catalog. These are virtual lineups: choosing a pair does not buy or hold it. The intended prize is a pooled USDC entry stake.
2. **First Round — Survival.** MagicBlock VRF calls a feasible group size of **2, 3, or 4**. Players have **three minutes** to join a complete group. Every complete group survives; anyone without one is eliminated. First-round teams dissolve after the call.
3. **Second Round — Strategy.** MagicBlock VRF calls a **different**, feasible group size. Survivors have three minutes to form new groups. Ungrouped players are eliminated. Complete teams are ranked by how many trading pairs their members share. **Only the top team wins.**
4. **Settle.** The winning team splits the USDC pot according to each member's virtual lineup performance between the recorded start and end price snapshots. Players can inspect the group calls, matching calculation, price snapshots, and settlement transaction.

The two rounds are deliberately different: Survival rewards finding any complete group; Strategy rewards finding teammates with matching lineups. There is **no permanent team membership**.

### Rules that must be deterministic

- A lineup contains exactly five unique canonical pair IDs. Pair order, spelling, and portfolio weights do not affect matching. **Each shared pair has equal value.**
- For a team of `k` members, compare every pair of teammates. Each comparison scores `0–5` shared pair IDs. **Team score = sum of those overlap counts / C(k, 2)**. For example, overlaps of `4`, `3`, and `2` in a three-person team give a score of `3`. Higher score wins.
- If teams tie on overlap score, the team that completed its second-round group first wins. A stable team ID breaks any remaining tie. Market returns do **not** decide which team wins.
- A called size is eligible only when the fixed roster has room for at least two complete teams. For Round 1, the resulting possible survivor count must also permit a **different** Round 2 size with at least two complete teams. The VRF result selects from that recorded eligible set.
- Actions after the authoritative deadline, duplicate joins, overfilled rooms, and lineup edits after lock are rejected. Round 2 starts with empty rooms.
- If Round 1 leaves no feasible different second call, or Round 2 ends with no complete team, the match is cancelled and stakes are refunded. If exactly one complete team forms in Round 2, it wins by default.

### Prize split

For each winning player, calculate a positive **growth factor** as the equal-weight average of `end price / start price` across their five pairs. Their share is `player growth / sum of winning-team growth factors`. For example, growth factors of `1.08` and `1.02` split the pot approximately `51.43% / 48.57%`. Integer token rounding is deterministic, and the whole pot is accounted for.

Prices need a documented source, timestamp, and quote normalization. Missing or stale data must pause settlement or take a documented refund path; the game must never invent a price. For the MVP, the payout is demonstrated with **devnet test tokens**. Real USDC on mainnet is the production goal after security review.

## Why MagicBlock

- **VRF** supplies verifiable randomness for both 2/3/4 calls. The app records the eligible numbers, request, result, and proof link. Client-side randomness cannot determine the call.
- **Ephemeral Rollups** host fast, atomic room joins and visible multiplayer state. Final groups and eliminations are committed back to Solana before scoring and settlement.
- **Solana** holds the prize escrow and final payout/refund record. A virtual lineup never implies custody of the selected assets.

The MagicBlock VRF callback program and request lifecycle follow the [current VRF quickstart](https://docs.magicblock.gg/pages/verifiable-randomness-functions-vrfs/how-to-guide/quickstart.md). The [rollup guide](docs/rollups.md) documents delegation, Router sessions, atomic room joins and commit/undelegate. The shared [rules engine](docs/rules-engine.md) defines deterministic candidate selection; [strategy.md](docs/strategy.md) documents second-round regrouping and overlap ranking. The funded lobby verifies devnet SPL deposits, stores canonical five-pair lineup snapshots, and freezes inspectable price records before admission to gameplay. The [escrow guide](docs/escrow.md) documents the vault, settlement and refund instructions. The [results guide](docs/results.md) documents the player-facing proof surface and settlement states. The [frontend foundation](docs/frontend.md) includes an interactive design preview; price formulas and source mappings are documented in the [price guide](docs/prices.md), while production settlement and refunds remain separate from the devnet deposit gate.

```mermaid
flowchart LR
    A[Wallet and web app] --> B[Match state and live rooms]
    B --> C[MagicBlock Ephemeral Rollups]
    D[MagicBlock VRF] --> B
    B --> E[Scoring and price snapshots]
    E --> F[Solana USDC escrow and settlement]
    C --> F
```

## Design direction

The approved direction is a restrained **light mode** using page 3 of the design reference as its color basis: cream `#F7F5F0`, ink `#17243D`, action blue `#3255E7`, selection lime `#ECFA65`, and secondary lilac `#E8E1FF`. Red `#CF554F` is reserved for elimination. The logo pairs the **Gettat!!!** wordmark with three linked circles representing a forming group.

The phase announcements use a **jagged comic explosion balloon**. Player-facing copy is deliberate:

| Moment | Message |
| --- | --- |
| First Round begins | **Survival** |
| Second Round begins | **Strategy** |
| A complete group forms | **Get in jhoor!!!** |
| A player is eliminated without a group | **Gettat !!!** |

Both rounds must show **First Round / 1 of 2** or **Second Round / 2 of 2** so players know where they are in the match.

- [UI design PDF](docs/design/gettat-ui-design.pdf)
- [Vector logo](docs/design/gettat-logo.svg)
- [Judge demo runbook](docs/demo.md)
- [Deployment checklist](docs/deployment.md)

## Implementation backlog

Issues are ordered for a one-week MVP. **P0** is required for a complete playable match; **P1** makes the result clear, testable, and ready to demo. Work can proceed in parallel where dependencies allow.

| Track | Issue |
| --- | --- |
| Rules | [#1 — Two-round match rules and scoring](https://github.com/EcstaceeLOR/Gettat/issues/1) |
| Foundation | [#2 — Web app and design system](https://github.com/EcstaceeLOR/Gettat/issues/2) |
| Lobby | [#3 — Wallet, funded lobby, roster](https://github.com/EcstaceeLOR/Gettat/issues/3) |
| Lineups | [#4 — Pair catalog and five-pair lineup](https://github.com/EcstaceeLOR/Gettat/issues/4) |
| Market data | [#5 — Price snapshots and payout weights](https://github.com/EcstaceeLOR/Gettat/issues/5) |
| Randomness | [#6 — MagicBlock VRF group calls](https://github.com/EcstaceeLOR/Gettat/issues/6) |
| Prize | [#7 — USDC escrow and settlement](https://github.com/EcstaceeLOR/Gettat/issues/7) |
| Multiplayer | [#8 — Ephemeral Rollup live grouping](https://github.com/EcstaceeLOR/Gettat/issues/8) |
| Play | [#9 — First Round Survival](https://github.com/EcstaceeLOR/Gettat/issues/9) · [#10 — Second Round Strategy](https://github.com/EcstaceeLOR/Gettat/issues/10) |
| Clarity | [#11 — Results, payout, and proof screens](https://github.com/EcstaceeLOR/Gettat/issues/11) |
| Release | [#12 — End-to-end and adversarial tests](https://github.com/EcstaceeLOR/Gettat/issues/12) · [#13 — Polish and hackathon demo](https://github.com/EcstaceeLOR/Gettat/issues/13) |

## Local development

Use Node.js 22.12 or newer. The rules engine and frontend share one package:

```sh
npm ci
npm run dev
```

The development UI runs at `http://localhost:5173/` with its API at `http://localhost:3001/`. The deterministic full-match harness is documented in [e2e.md](docs/e2e.md) and can be run with `npm run test:e2e`; it uses an injected VRF transport and local escrow state, so it does not require manual database edits or spend tokens. For a production bundle and checks:

```sh
npm run lint
npm run typecheck
npm test
npm run test:e2e
npm run build
npm start
```

`npm start` serves the built site and API together on `PORT` (default `3000`). The site is emitted to `dist/`; the API persists its single lobby in `data/lobby.json`. Copy `.env.example` to `.env.local`, set `GETTAT_ESCROW_WALLET`, and use a devnet wallet funded with the configured test USDC. See the [rules engine](docs/rules-engine.md), [frontend](docs/frontend.md), and [lobby](docs/lobby.md) guides for integration boundaries. The MagicBlock and production settlement issues will add their own environment and test commands.

## License

See [LICENSE](LICENSE).
