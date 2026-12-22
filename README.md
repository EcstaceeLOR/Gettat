# Mingle

**Play the market together. Pick five trading pairs, find a room, survive two calls, and win with the people who think like you.**

[Play Mingle](https://mingle-sol.vercel.app/) · [Watch the demo](https://youtu.be/_D4_7Yo3KYQ) · [Devnet program](https://explorer.solana.com/address/GrURURAtwz5kiHBiuXCrTTwsur7SizsZGNLW7okhUsBB?cluster=devnet)

Built for **Solana Blitz V11: Play the Market**. The live game uses Solana wallets for identity, live trading-pair prices for its market board, and **virtual Points** for entry and prizes. Players do not buy the pairs or wager tokens.

![The Mingle arena, with doors that players choose during each call](src/web/assets/mingle-arena.webp)

**In this README:** [The game](#the-game) · [Play it](#play-it) · [Room rules](#room-rules) · [Scoring and Points](#scoring-and-points) · [MagicBlock and proof](#magicblock-and-proof) · [Run locally](#run-locally) · [Architecture](#architecture) · [Current limits](#current-limits)

## The game

Mingle takes the tension of the *Mingle* grouping game and gives every player a market strategy. You pick five trading pairs from a board of fifteen. When Mingle calls a number, you have to choose a room that can hold that many people. The interface does not show other players' room choices while the doors are open. After **two elimination rounds**, the surviving room whose members picked the most pairs in common wins the Points pool.

| Moment | What you do | What decides the outcome |
| --- | --- | --- |
| **Lobby** | Connect a Solana wallet, join, and mark ready. | The lobby holds up to 11 players; portfolio setup opens once at least 6 have joined and everyone present is ready. |
| **Portfolio** | Choose exactly 5 of 15 trading pairs and lock the lineup. | Each pair counts equally toward team overlap. Prices and 24-hour changes come from the live market feed; the lineup is virtual. |
| **Round 1: Survival** | Mingle calls 2, 3, or 4. Choose one of four rooms before the three-minute clock ends. | Full rooms survive. Underfilled rooms and players who miss the call are eliminated. Overcrowded rooms draw exactly the called number of survivors. |
| **Round 2: Strategy** | Survivors get a *different, feasible* call and choose rooms again. | The same door rules apply. There are no permanent teams. |
| **Result** | See the winning room and Points pool on the Match page. | Complete final rooms compete on the number of pairs shared by teammates. |

### One example

Mingle calls **3**. Four players choose Room A, two choose Room B, and three choose Room C. When choices close, Room A draws three survivors from its four applicants; Room B eliminates both players because it did not fill; Room C advances all three. Those six survivors make a fresh choice in Round 2. The final winning room is chosen by **portfolio overlap**, not by whose chosen assets rose the most.

## Play it

Open **[mingle-sol.vercel.app](https://mingle-sol.vercel.app/)** with a Solana wallet that supports message signing. Phantom and Solflare are available in the browser; WalletConnect is available for a compatible mobile wallet when its project ID is configured on the deployment. The sign-in request is a **message signature**, not a token transaction.

| Step | Do this | You should see |
| --- | --- | --- |
| 1 | Open the [lobby](https://mingle-sol.vercel.app/lobby), connect, and approve the sign-in message. | Your abbreviated wallet address and a starting balance of **1,000 virtual Points**. |
| 2 | Press **Join lobby for free**, then **I’m ready**. | Your wallet in the live roster. You can cancel ready or leave before a match starts. |
| 3 | Once the lobby unlocks portfolio setup, open [Portfolio](https://mingle-sol.vercel.app/portfolio), select five cards, and press **Lock portfolio**. | Each card shows a pair, a price, and a 24-hour move. Your five choices appear in **Your lineup**. |
| 4 | Open [Match](https://mingle-sol.vercel.app/match) and press **Enter live match**. | A 100-Point match entry is recorded. Round 1 starts when the minimum number of players has entered. |
| 5 | When Mingle calls a size, choose Room A, B, C, or D before the visible clock reaches zero. | Your chosen room is marked as locked. Other rooms' occupancy stays hidden during selection. |
| 6 | If you survive, make a new room choice in Round 2. Stay on [Match](https://mingle-sol.vercel.app/match) for the outcome. | The final winning room and total Points distributed when a match completes. If no valid final room exists, the match is cancelled and entries are refunded. |

**Playing alone?** The live game needs other people and does not add bots. A fresh lobby holds up to 11 wallets, and its portfolio phase requires at least 6 joined, ready players. The match itself also waits for at least 6 entrants. The [demo video](https://youtu.be/_D4_7Yo3KYQ) shows the interface, but it is not a substitute for a completed multiplayer match.

## Room rules

Choosing a room is a **request**, not a guaranteed place. At resolution the server freezes the eligible player list and room requests, then evaluates each room:

| Applicants versus called size | Outcome |
| --- | --- |
| Fewer | Everyone in that room is eliminated. |
| Exactly equal | Everyone in that room survives. |
| More | A lottery selects exactly the called number; the rest are eliminated. |
| No request before the deadline | That player is eliminated. |

The interface accepts one active choice per player and hides occupancy until resolution. Repeated requests cannot create extra lottery entries: the database records one room request per wallet for each match round. Once Round 1 ends, surviving players make a new selection for Round 2.

## Scoring and Points

For each complete room after Round 2, Mingle counts every trading pair shared by each pair of teammates. **Each shared pair has the same value** in the overlap score. The hosted coordinator ranks complete rooms by this count and uses the room ID to break a tie.

New wallets start with **1,000 virtual Mingle Points**. Entering a match uses **100 Points**. The winning room receives the combined entries, currently split **equally among its members**; any indivisible remainder goes to one winner deterministically. A cancelled match refunds entries. Points are in-app balances stored by the coordinator: they are not SOL, USDC, or withdrawable assets. The market prices inform the cards; no trades are placed.

## MagicBlock and proof

The MagicBlock VRF callback program is **deployed on Solana Devnet**. It is designed to bind a draw to the match authority, round, eligible group sizes, and a frozen hash of room requests.

| Evidence | Link or location | What it proves |
| --- | --- | --- |
| Deployed callback program | [Solana Explorer: GrUR…UsBB](https://explorer.solana.com/address/GrURURAtwz5kiHBiuXCrTTwsur7SizsZGNLW7okhUsBB?cluster=devnet) | The Mingle callback program exists on Devnet. |
| Deployment transaction | [Solana Explorer: 4b7E…nkEmt](https://explorer.solana.com/tx/4b7EbHu12v5Hu2TEFj7BUxkD4Hs1Up69FDn5fEpZ9XM6ML3MbxmNar1tTDbT8BapPb5ZYRkk2T3VC88jTRMnkEmt?cluster=devnet) | The program deployment transaction. |
| Callback implementation | [programs/gettat-vrf/](programs/gettat-vrf/) | Authority, round-order, and frozen-request checks. |
| Door lottery rules | [src/game/doorLottery.ts](src/game/doorLottery.ts) | Deterministic selection from a supplied 32-byte randomness value. |
| Integration notes | [docs/vrf.md](docs/vrf.md) | Deployment status and the remaining production wiring. |

**Production status:** The hosted match coordinator in [supabase/functions/gettat-api/index.ts](supabase/functions/gettat-api/index.ts) currently draws randomness on the server. It does **not** call the deployed MagicBlock program for live group calls or overcrowding lotteries, and it does not persist VRF request/callback proof. The deployed program is integration proof, not proof that a production match used MagicBlock randomness. The Ephemeral Rollup transport is also not enabled for hosted matches. These are the next integration steps before the live lottery can be called MagicBlock-verifiable.

## Run locally

Requires **Node.js 20+**, npm, and a Solana wallet for signed-in flows.

```bash
git clone https://github.com/EcstaceeLOR/Mingle.git
cd Mingle
npm install
cp .env.example .env.local
npm run dev
```

Vite serves the frontend and proxies `/api` to the local Node server on port `3001` when `VITE_API_BASE_URL` is empty. The local server stores lobby data in `data/lobby.json`. For a local frontend backed by the deployed Supabase API, set `VITE_API_BASE_URL=https://qldhoimqdxwuaylvvlmz.supabase.co/functions/v1/gettat-api` in `.env.local` and restart Vite. Set `VITE_WALLETCONNECT_PROJECT_ID` to enable QR/mobile wallet sessions. Never put a Supabase service-role key or private key in a `VITE_` variable.

```bash
npm run build      # TypeScript checks and Vite production bundle
npm test           # Rules, coordinator, and Points tests
npm run test:e2e   # Deterministic 11-player rules harness
npm run lint
```

The tests exercise game rules with controlled inputs; they **do not** prove a completed live multiplayer session or a live VRF callback. See [the end-to-end test notes](docs/e2e.md) for the exact scope.

## Architecture

```mermaid
flowchart LR
  W[Solana wallet] -->|sign login message| UI[React frontend on Vercel]
  UI -->|lobby, portfolio, room requests| API[Supabase Edge Function]
  API --> DB[(Supabase Postgres)]
  API -->|market data| CG[CoinGecko]
  MB[MagicBlock VRF callback program on Devnet] -.->|production connection pending| API
```

| Part | Code | Role |
| --- | --- | --- |
| Web app | [src/web/](src/web/) | Multi-page UI: home, lobby, portfolio, match, results. |
| Hosted API | [supabase/functions/gettat-api/](supabase/functions/gettat-api/) | Wallet sessions, lobby, live match, room resolution, Points. The function name retains the project's former name. |
| Database | [supabase/migrations/](supabase/migrations/) | Lobby, lineups, match rounds, room requests, Points ledger. |
| Game rules | [src/game/](src/game/) | Testable lineup, grouping, scoring, and lottery logic. |
| Local API | [server/](server/) | Local development server and adapters. |
| Solana programs | [programs/](programs/) | Devnet VRF callback and other development programs. |

The production frontend is at [mingle-sol.vercel.app](https://mingle-sol.vercel.app/). The hosted API is the Supabase Edge Function at `https://qldhoimqdxwuaylvvlmz.supabase.co/functions/v1/gettat-api`.

## Current limits

- **Live fairness proof:** the deployed MagicBlock program still needs to be connected to the hosted coordinator, with request, callback, randomness, and frozen room-state evidence stored per round.
- **Winning shares:** the live coordinator currently splits Points evenly. The homepage describes performance-weighted shares; that copy and the backend rule need to be reconciled before claiming weighted payouts.
- **Blind choice:** the UI hides live room occupancy, but the current match API response includes other players' room requests. The API must withhold these until resolution to make blind selection enforceable.
- **Results page:** the standalone Results route is still an empty state; the Match page shows the final room and total Points, without a complete result breakdown or match history.
- **Live proof:** a final result requires enough real players to enter and form valid rooms through both rounds. The deterministic test harness does not replace this live check.

Mingle is licensed under [Apache 2.0](LICENSE).
