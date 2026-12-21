# Deployment

The frontend is deployed through Vercel. The wallet-authenticated API and lobby tables are hosted in Supabase.

## Frontend variables

```text
VITE_API_BASE_URL=https://<project-ref>.supabase.co/functions/v1/gettat-api
VITE_WALLETCONNECT_PROJECT_ID=<public WalletConnect Cloud project ID>
```

The WalletConnect Project ID is public application configuration. Never put the Supabase service role key in a `VITE_` variable; it belongs only in Edge Function secrets.

## API

The current Edge Function URL is:

```text
https://<project-ref>.supabase.co/functions/v1/gettat-api
```

The function uses custom wallet-signature authentication and the Supabase service role for database access. The currently deployed schema serves the free lobby and portfolio lock.

## Current limits

The hosted match coordinator, MagicBlock VRF callback program, live Ephemeral Rollup grouping, and results persistence are not deployed. Keep the Match and Results pages in their empty/live-status states until those services are connected. The app does not accept player wagers or execute asset purchases.
