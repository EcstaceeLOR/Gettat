# Mingle

Mingle is a social market game on Solana. Players choose five virtual trading pairs and form teams in two rounds. A team's score is based on the trading pairs its members share; every shared pair has equal value. Each wallet receives 1,000 virtual Mingle Points, and each game costs 100 Points. Players do not buy the selected assets or wager tokens.

## Product status

The current app has working multi-page wallet sign-in, a Supabase-backed live lobby, a one-time 1,000 Point grant per wallet, ready status, and virtual portfolio selection and locking. The **100 Point game stake, live match coordinator, MagicBlock VRF call flow, and persisted match results are not connected yet**. The Match and Results pages report their current state without substituting sample players, simulated rounds, or invented proof records.

Wallet sign-in supports Phantom and Solflare browser extensions. WalletConnect is wired into the app, and requires a public WalletConnect Cloud Project ID to open mobile wallet sessions.

## Run locally

```sh
npm install
npm run dev
```

Vite serves the app and proxies `/api` to the local API server when `VITE_API_BASE_URL` is set to an empty string. Hosted builds default to the existing Supabase Edge Function URL; set `VITE_API_BASE_URL` to override it.

## Frontend configuration

| Variable | Purpose |
| --- | --- |
| `VITE_API_BASE_URL` | Supabase Edge Function URL; defaults to the Mingle project function. |
| `VITE_WALLETCONNECT_PROJECT_ID` | Public WalletConnect Cloud Project ID, required for WalletConnect mobile sessions. |

Do not place service role keys or other server secrets in `VITE_` variables.

## Main paths

- `/` — Mingle home and live lobby status
- `/lobby` — wallet sign-in, free entry, live roster, and ready status
- `/portfolio` — choose five equal-weight virtual pairs and lock the lineup
- `/match` — current lobby and match status
- `/results` — completed match history when available

## Backend

The hosted API is the Supabase Edge Function currently served at `/functions/v1/gettat-api`. The deployed function uses custom wallet-signature sessions and the Supabase service role; the service role key must remain server-side. The Supabase project currently contains the free-entry lobby tables and wallet session tables.

The MagicBlock VRF and Ephemeral Rollup source files in `programs/` are not deployed match infrastructure. See [VRF status](docs/vrf.md) and [rollup status](docs/rollups.md) before claiming an on-chain match is live.

## Documentation

- [Lobby data and API](docs/lobby.md)
- [Portfolio and overlap rules](docs/strategy.md)
- [MagicBlock VRF status](docs/vrf.md)
- [Ephemeral Rollup status](docs/rollups.md)
- [Deployment notes](docs/deployment.md)

The old repository name may still appear in GitHub URLs and internal program identifiers until the repository is renamed. User-facing product copy is Mingle.
