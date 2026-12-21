# Wallet and lobby

Mingle's lobby is free to enter. A Solana wallet signs a login message to prove ownership. The app does not request a token transfer to connect, join, mark ready, or lock a portfolio.

## Live flow

1. The browser requests a short-lived wallet challenge from `/api/challenge`.
2. Phantom, Solflare, or a WalletConnect wallet signs the challenge. The API verifies the Ed25519 signature and issues a 24-hour session.
3. The player joins the current lobby and can update their ready status.
4. When the roster is ready, the lobby enters portfolio setup. Players can lock five unique active pair IDs.
5. The API broadcasts roster and lineup changes through `/api/lobby/events`.

WalletConnect uses `@walletconnect/solana-adapter`. Its QR/mobile connection requires `VITE_WALLETCONNECT_PROJECT_ID` in the frontend environment.

## API

The Supabase Edge Function exposes `/api/challenge`, `/api/session`, `/api/me`, `/api/logout`, `/api/pairs`, `/api/lobby`, `/api/lobby/events`, `/api/lobby/join`, `/api/lobby/ready`, and `/api/lobby/lineup`. The function uses the service role server-side; browser requests use wallet sessions, never the service role key.

The active database contains the shared lobby state, player roster, locked lineups, wallet challenges, and wallet sessions. Lobby mutations include an expected version and reject stale updates.

## Local development

```sh
npm install
npm run dev
```

Vite runs the frontend and proxies `/api` to the local Node API. The local API returns the wallet session token and accepts it as a bearer token, matching the frontend's Supabase session flow.
