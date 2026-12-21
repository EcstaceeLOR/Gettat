# Wallet and lobby

The lobby is a **free-entry virtual lobby** for issues #3 and #4. It supports Phantom and Solflare browser wallets, wallet-signed authentication, a single shared roster, ready state, an authoritative canonical pair catalog, and an immutable five-pair lineup snapshot after the roster is ready. The default capacity is eleven. A locked lobby rejects new entrants. The later match coordinator can mark wallets eliminated, after which they cannot act or rejoin.

## Free-entry boundary

Players do not wager real or test funds. A wallet signs only the Gettat identity message; joining a lobby and locking a virtual lineup never creates a token transfer. Any external hackathon prize is handled outside the game state.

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

The server binds to `0.0.0.0`, serves `dist/`, and stores the roster at `LOBBY_DATA_PATH` (default `data/lobby.json`). Use a persistent volume for that path when deploying the demo on one server instance. This file-backed lobby remains the base-layer admission coordinator; live room interactions use the MagicBlock Ephemeral Rollup flow documented in [rollups.md](rollups.md).

## Authentication and state

1. The browser wallet connects and receives a short-lived challenge with its wallet address, domain, nonce, and issue time.
2. The wallet signs the text message. The server verifies Ed25519 ownership and sets a 24-hour, HttpOnly, SameSite cookie. The signature cannot transfer tokens.
3. The browser restores its session with `/api/me` on reload. Sessions are in memory, so a server restart requires signing in again; the roster itself survives in the data file.
4. Join and ready actions send the latest roster `version`. Mutations are serialized and persisted before broadcasting. A stale version or duplicate wallet is rejected by the server.
5. The server accepts only five unique active IDs from the canonical catalog. It stores the lineup snapshot under the wallet and rejects a second lock or any unavailable/delisted pair.
6. When the final player locks, the server captures one start-price snapshot for every selected pair. If the source is missing or invalid, the lock is rejected and no partial snapshot is persisted. The snapshot and later end-price capture are inspectable in the lobby state; authenticated clients receive roster and lineup snapshots through Server-Sent Events. Disconnecting the wallet ends the server session but does not remove an already joined player or unlock a portfolio.

The API exposes `/api/challenge`, `/api/session`, `/api/me`, `/api/logout`, `/api/pairs`, `/api/lobby`, `/api/lobby/events`, `/api/lobby/join`, `/api/lobby/ready`, and `/api/lobby/lineup`. The catalog and lobby snapshot reads are public; mutations require a signed-in session.
