# Mingle

**Mingle — play the market together.**

Mingle is a multiplayer social market game on Solana. Players build a virtual portfolio of five live trading pairs, then survive two timed rounds by finding other players whose market view overlaps with theirs.

The selected pairs are not purchased, transferred, or held. A connected wallet is used to identify a player and sign a login message. Every player receives virtual Mingle Points; the current game entry is 100 Points.

## How a match works

1. **Connect and join the lobby.** A Solana wallet signs a message to create a session. No transaction or token transfer is requested.
2. **Choose five pairs.** Select five active pairs from the live market board. Every selected pair has equal weight.
3. **Enter the match.** Your locked lineup is copied into the live match. A match opens when the lobby minimum is reached (currently six players).
4. **Round 1 — find a room.** Mingle calls a group size of 2, 3, or 4. Each eligible player commits to one room before the deadline. Room occupancy is hidden while choices are open.
5. **Door resolution.** Exact-size rooms advance everyone. Underfilled rooms eliminate everyone in them. Overcrowded rooms run a one-entry-per-player lottery and select exactly the called size. Players who do not choose a room are eliminated.
6. **Round 2 — regroup.** Survivors receive a fresh, different feasible group-size call and choose again under the same rules.
7. **Winner and payout.** Complete final rooms are ranked by pair overlap. The winning room receives the 100-Point-per-player pool, split evenly with any remainder assigned deterministically.

The coordinator freezes the request set before resolving a round, so network speed and button timing do not decide an overcrowded room.

## Live deployment

- Frontend: [mingle-sol.vercel.app](https://mingle-sol.vercel.app)
- API: `https://qldhoimqdxwuaylvvlmz.supabase.co/functions/v1/gettat-api`
- Database: Supabase project `qldhoimqdxwuaylvvlmz`

The production API currently provides wallet sessions, the live lobby, locked lineups, Points staking/refunds, live match entry, hidden room requests, two-round resolution, and persisted match results.

### Randomness status

The live coordinator currently uses a server-generated randomness fallback to resolve the door lottery. The MagicBlock VRF callback program and Ephemeral Rollup transport are scaffolded in this repository but are **not yet enabled in production**. Do not describe the current production lottery as MagicBlock-verifiable until the callback program is deployed and its request/callback evidence is persisted.

## Product routes

| Route | Purpose |
| --- | --- |
| `/` | Product overview and live lobby status |
| `/lobby` | Connect a wallet, join, mark ready, and view the roster |
| `/portfolio` | View live pairs, select five, and lock the lineup |
| `/match` | Enter the live match, see the current call, and commit to a room |
| `/results` | View completed-match state when a result is available |

## Wallets and authentication

Phantom and Solflare browser wallets are supported. WalletConnect supports QR/mobile sessions when a WalletConnect Cloud Project ID is configured.

The authentication flow is:

1. The client requests a short-lived challenge from `/api/challenge`.
2. The wallet signs the challenge message.
3. The API verifies the Ed25519 signature and issues a short-lived bearer session.
4. The session authorizes lobby, portfolio, match, and Points operations.

Signing in never transfers SOL, USDC, or any selected asset.

## Local development

Requirements: Node.js 20+ and npm.

```sh
git clone https://github.com/EcstaceeLOR/Mingle.git
cd Mingle
npm install
cp .env.example .env.local
npm run dev
```

The Vite frontend runs on its normal development port and proxies `/api` to the local Node server on port `3001`. To use the hosted Supabase API from a local frontend, set:

```text
VITE_API_BASE_URL=https://qldhoimqdxwuaylvvlmz.supabase.co/functions/v1/gettat-api
```

For a local API, leave `VITE_API_BASE_URL` empty. The local server uses `data/lobby.json` and the read-only price oracle settings in `.env.example`.

## Environment variables

| Variable | Required | Description |
| --- | --- | --- |
| `VITE_API_BASE_URL` | No | API base URL. Production defaults to the hosted Supabase function; empty uses the Vite proxy. |
| `VITE_WALLETCONNECT_PROJECT_ID` | For WalletConnect | Public Reown/WalletConnect Cloud Project ID for QR/mobile sessions. |
| `SOLANA_RPC_URL` | Local API only | Solana RPC endpoint; defaults to Devnet. |
| `TEST_USDC_MINT` | Local API only | Read-only Devnet test-USDC mint used by the local balance adapter. |
| `LOBBY_DATA_PATH` | Local API only | Local lobby JSON path; defaults to `data/lobby.json`. |
| `PRICE_SOURCE_URL` | Local API only | CoinGecko-compatible read-only price endpoint. |

Never expose `SUPABASE_SERVICE_ROLE_KEY`, wallet private keys, or other server secrets in a `VITE_` variable. Supabase service credentials belong only in Edge Function secrets.

## API surface

The Supabase Edge Function exposes these main endpoints:

```text
GET  /api/health
GET  /api/me
GET  /api/pairs
GET  /api/market
GET  /api/lobby
GET  /api/lobby/events
POST /api/lobby/join
POST /api/lobby/ready
POST /api/lobby/lineup
GET  /api/match/current
POST /api/match/enter
POST /api/match/room
POST /api/logout
```

Match endpoints require the wallet session bearer token. `POST /api/match/room` accepts one room ID per wallet and uses an idempotent database key, so repeated submissions cannot create multiple lottery entries for one player.

## Verification

Run the production build and deterministic rules tests with:

```sh
npm run build
npm test
npm run test:e2e
npm run lint
```

The rules tests cover lineup validation, feasible group sizes, room underfill/overfill behavior, lottery selection, overlap scoring, Points conservation, and adversarial deadline cases. They are deterministic and do not claim that the MagicBlock program is deployed.

## Repository map

```text
src/web/                    React frontend and visual system
src/game/                   Deterministic game rules and coordinator models
server/                     Local Node API and local lobby implementation
supabase/functions/         Production Edge Function
supabase/migrations/        Database schema and Points/match RPCs
programs/                   MagicBlock/Anchor development scaffolds
tests/                      Unit, integration, and end-to-end rules tests
docs/                       Detailed design and deployment notes
```

## Deployment notes

The frontend is deployed from `main` through Vercel. The production API is deployed as the `gettat-api` Supabase Edge Function with JWT verification disabled at the platform layer because the function performs its own wallet-session verification. Database access is restricted to the server-side service role; browser clients never receive that key.

Before enabling MagicBlock VRF or Ephemeral Rollups, deploy and verify the Mingle callback program, configure a deployment-capable Devnet RPC, and persist request, callback, proof, randomness, and committed room-state evidence for every round.

## License

See [LICENSE](LICENSE).
