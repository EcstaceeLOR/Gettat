# Wallet and lobby

The lobby is a **devnet funded lobby** for issue #3. It supports Phantom and Solflare browser wallets, wallet-signed authentication, a fixed test USDC deposit, a single shared roster, ready state, and an automatic portfolio lock once at least six players have joined and all are ready. The default capacity is eleven. A locked lobby rejects new entrants. The later match coordinator can mark wallets eliminated, after which they cannot act or rejoin.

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

The server binds to `0.0.0.0`, serves `dist/`, and stores the roster at `LOBBY_DATA_PATH` (default `data/lobby.json`). Use a persistent volume for that path when deploying the demo on one server instance. This file-backed coordinator is temporary; MagicBlock Ephemeral Rollups will own live match interactions in [issue #8](https://github.com/EcstaceeLOR/Gettat/issues/8).

## Authentication and state

1. The browser wallet connects and receives a short-lived challenge with its wallet address, domain, nonce, and issue time.
2. The wallet signs the text message. The server verifies Ed25519 ownership and sets a 24-hour, HttpOnly, SameSite cookie. The signature cannot transfer tokens.
3. The browser restores its session with `/api/me` on reload. Sessions are in memory, so a server restart requires signing in again; the roster itself survives in the data file.
4. Join builds a fixed amount `TransferChecked` transaction to the configured devnet escrow wallet, waits for confirmation, then sends the signature to the API. The server verifies the signer, mint, destination owner, and exact amount before accepting the deposit.
5. Join and ready actions send the latest roster `version`. Mutations are serialized and persisted before broadcasting. A stale version, duplicate wallet, or replayed deposit signature is rejected by the server.
6. Authenticated clients receive roster snapshots through Server-Sent Events. Disconnecting the wallet ends the server session but does not remove an already joined player from the roster.

The API exposes `/api/challenge`, `/api/session`, `/api/me`, `/api/logout`, `/api/balance`, `/api/lobby`, `/api/lobby/events`, `/api/lobby/join`, and `/api/lobby/ready`. Only the health and lobby snapshot reads are public. The balance read and all mutations require a signed-in session.
