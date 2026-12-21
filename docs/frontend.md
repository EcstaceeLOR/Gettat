# Frontend

The React app has separate Home, Lobby, Portfolio, Match, and Results routes. Home, Lobby, and Portfolio read the live Supabase-backed lobby. Match and Results do not fill missing backend state with seeded players or mock match records.

## Wallets

Phantom and Solflare browser providers sign a short-lived server challenge. The wallet signature authenticates the session and never transfers tokens. WalletConnect uses `@walletconnect/solana-adapter`; the QR/mobile session requires `VITE_WALLETCONNECT_PROJECT_ID` in the frontend deployment environment.

## Lobby and portfolio

The lobby roster and ready state are read from the API and updated through its event stream. Players can prepare five canonical active pair IDs, then lock the lineup after the lobby enters portfolio setup. Locked lineups are immutable. Pair selection is virtual, equal-weight, and does not execute trades.

## Match and results

The current backend does not create a match or persist round results. The Match page shows live lobby and lineup counts, then explicitly reports that grouping rounds have not opened. Results shows an empty state until an authoritative result exists. Do not add fixed calls, seeded participants, fabricated scores, or fake transaction proofs to these pages.

## Visual system

Mingle uses a light warm-gray canvas, deep forest text and actions, soft sage surfaces, and a restrained coral accent. The wordmark pairs the Mingle name with a linked-group symbol. `styles.css` contains responsive layouts for the multi-page flows.
