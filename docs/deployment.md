# Deployment checklist

Gettat!!! now has two supported deployment paths:

- Vercel serves the Vite frontend.
- Supabase hosts the wallet-authenticated Edge Function API and Postgres lobby state.

The Supabase API endpoint is:

```text
https://<project-ref>.supabase.co/functions/v1/gettat-api
```

Set this as the Vercel build-time variable `VITE_API_BASE_URL`. The publishable Supabase key is not required by the Edge Function client; the function keeps its service-role key server-side.

Required runtime variables:

```text
SOLANA_RPC_URL=https://api.devnet.solana.com
TEST_USDC_MINT=4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU
GETTAT_ESCROW_WALLET=<devnet escrow public key>
GETTAT_STAKE_USDC=1
LOBBY_DATA_PATH=data/lobby.json
PRICE_SOURCE_URL=https://api.coingecko.com/api/v3/simple/price
VITE_APP_STAGE=devnet-demo
```

For the Supabase Edge Function, configure `SOLANA_RPC_URL`, `TEST_USDC_MINT`, `GETTAT_ESCROW_WALLET`, and `GETTAT_STAKE_USDC` as function secrets. Without `GETTAT_ESCROW_WALLET`, the API intentionally reports an unconfigured stake and rejects deposits.

The MagicBlock and escrow program IDs are listed in `.env.example` and the proof screen. They are configuration references, not a claim that this MVP has production settlement wiring. The deployed service must use a persistent volume for `data/`; otherwise the single-lobby state resets on restart.

Before publishing a link:

- Run `npm run typecheck`, `npm test`, `npm run test:e2e`, `npm run lint`, and `npm run build`.
- Open `/api/health` and verify the UI loads from the same origin (or call the Supabase function health route directly).
- Fund the escrow wallet with devnet SOL and the configured test USDC.
- Test Phantom/Solflare sign-in, exact stake deposit, SSE roster update, and lineup lock.
- Capture a real VRF callback and settlement transaction before adding explorer links to the submission.
- Label the result as devnet test tokens; do not market it as real-money payout.

