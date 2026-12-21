# Wallet and lobby

The lobby is a **devnet demo** for issue #3. It supports Phantom and Solflare browser wallets, wallet-signed authentication, a single shared roster, ready state, and an automatic portfolio lock once at least six players have joined and all are ready. The default capacity is eleven. A locked lobby rejects new entrants. The later match coordinator can mark wallets eliminated, after which they cannot act or rejoin.

## Stake boundary

**The demo stake is zero test USDC. No token transfer is requested or accepted.** The fixed-stake paid join in issue #3 depends on the onchain escrow and refund path in [issue #7](https://github.com/EcstaceeLOR/Gettat/issues/7). The UI makes that limit visible. Devnet SOL and test USDC balances are read only. Do not use this lobby to collect real tokens or mainnet USDC.

## Run

```sh
npm ci
cp .env.example .env.local
npm run dev
```

The UI runs on `5173` and proxies `/api` to the Node server on `3001`. For a single-origin deployment:

```sh
npm run build
PORT=3000 npm start
```

The server binds to `0.0.0.0`, serves `dist/`, and stores the roster at `LOBBY_DATA_PATH` (default `data/lobby.json`). Use a persistent volume for that path when deploying the demo on one server instance. This file-backed coordinator is temporary; MagicBlock Ephemeral Rollups will own live match interactions in [issue #8](https://github.com/EcstaceeLOR/Gettat/issues/8).

## Authentication and state

1. The browser wallet connects and receives a short-lived challenge with its wallet address, domain, nonce, and issue time.
2. The wallet signs the text message. The server verifies Ed25519 ownership and sets a 24-hour, HttpOnly, SameSite cookie. The signature cannot transfer tokens.
3. The browser restores its session with `/api/me` on reload. Sessions are in memory, so a server restart requires signing in again; the roster itself survives in the data file.
4. Join and ready actions send the latest roster `version`. Mutations are serialized and persisted before broadcasting. A stale version or duplicate wallet is rejected by the server.
5. Authenticated clients receive roster snapshots through Server-Sent Events. Disconnecting the wallet ends the server session but does not remove an already joined player from the roster.

The API exposes `/api/challenge`, `/api/session`, `/api/me`, `/api/logout`, `/api/balance`, `/api/lobby`, `/api/lobby/events`, `/api/lobby/join`, and `/api/lobby/ready`. Only the health and lobby snapshot reads are public. The balance read and all mutations require a signed-in session.
