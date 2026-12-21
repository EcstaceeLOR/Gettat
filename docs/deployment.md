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
VITE_APP_STAGE=devnet-demo
```

Players do not wager funds. Wallets are used only to sign an identity message; joining a lobby and locking a virtual lineup are free.

The MagicBlock program references are listed in `.env.example` and the proof screen. They are configuration references, not a claim that this MVP has production settlement wiring. The deployed service must use a persistent volume for `data/` when using the legacy Node server; the Supabase deployment stores lobby state in Postgres.

Before publishing a link:

- Run `npm run typecheck`, `npm test`, `npm run test:e2e`, `npm run lint`, and `npm run build`.
- Open `/api/health` and verify the UI loads from the same origin (or call the Supabase function health route directly).
- Test Phantom/Solflare sign-in, free lobby join, SSE roster update, and lineup lock.
- Capture a real VRF callback and settlement transaction before adding explorer links to the submission.
- Label the result as devnet test tokens; do not market it as real-money payout.

