# Wallet and lobby

The lobby is a **devnet funded lobby** for issues #3 and #4. It supports Phantom and Solflare browser wallets, wallet-signed authentication, a fixed test USDC deposit, a single shared roster, ready state, an authoritative canonical pair catalog, and an immutable five-pair lineup snapshot after the roster is ready. The default capacity is eleven. A locked lobby rejects new entrants. The later match coordinator can mark wallets eliminated, after which they cannot act or rejoin.

## Stake boundary

The default stake is **1 test USDC on Solana devnet**. The browser builds and signs an SPL `TransferChecked` transaction to the configured escrow wallet. The server checks the confirmed transaction signature, signer, mint, destination owner, and exact amount before adding the wallet to the roster. This is a devnet deposit gate; production custody, refunds, payout shares, and settlement remain in [issue #7](https://github.com/EcstaceeLOR/Gettat/issues/7). Never configure a mainnet mint or collect real USDC with this MVP.

## Run

```sh
npm ci
cp .env.example .env.local
# Set GETTAT_ESCROW_WALLET in .env.local before joining.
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
4. Join builds a fixed amount `TransferChecked` transaction to the configured devnet escrow wallet, waits for confirmation, then sends the signature to the API. The server verifies the signer, mint, destination owner, and exact amount before accepting the deposit.
5. Join and ready actions send the latest roster `version`. Mutations are serialized and persisted before broadcasting. A stale version, duplicate wallet, or replayed deposit signature is rejected by the server.
6. The server accepts only five unique active IDs from the canonical catalog. It stores the lineup snapshot under the wallet and rejects a second lock or any unavailable/delisted pair.
7. When the final player locks, the server captures one start-price snapshot for every selected pair. If the source is missing or invalid, the lock is rejected and no partial snapshot is persisted. The snapshot and later end-price capture are inspectable in the lobby state; payout math is documented in the [price guide](prices.md). Authenticated clients receive roster and lineup snapshots through Server-Sent Events. Disconnecting the wallet ends the server session but does not remove an already joined player or unlock a portfolio.

The API exposes `/api/challenge`, `/api/session`, `/api/me`, `/api/logout`, `/api/balance`, `/api/pairs`, `/api/lobby`, `/api/lobby/events`, `/api/lobby/join`, `/api/lobby/ready`, and `/api/lobby/lineup`. The catalog and lobby snapshot reads are public. The balance read and all mutations require a signed-in session.
