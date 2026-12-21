# Frontend foundation

The Vite + React app under [`src/web/`](../src/web/) is a responsive **interface preview**. It establishes the approved light-mode visual system and reusable components before wallet, pair catalog, multiplayer, VRF, and payout integrations land. The page deliberately labels its arena and market data as samples. Selecting pairs changes local React state only; it does not lock a portfolio or submit a transaction.

## Components

[`components.tsx`](../src/web/components.tsx) exports:

| Component | Intended use |
| --- | --- |
| `AppShell`, `BrandLogo` | Shared navigation, product wordmark, footer, and page landmarks |
| `Button` | Primary, outline, and quiet actions with visible keyboard focus |
| `RoundBadge` | Clear First Round / Second Round position |
| `PairCard` | Selectable virtual-pair tile for the future lineup flow |
| `PlayerToken` | Player initials in rooms and circular lobbies |
| `ImpactBalloon` | Jagged comic announcement with Survival, Strategy, success, and elimination variants |

The UI copy is specified in `moments`; future gameplay screens should use the same messages and replace sample values with authoritative match state. [`styles.css`](../src/web/styles.css) defines the cream, ink, blue, lime, lilac, and elimination-red palette. Bricolage Grotesque is bundled locally with its OFL license in `public/fonts/`. The grouping-symbol wordmark is imported from the approved design SVG.

## Run and build

```sh
npm ci
npm run dev
npm run lint
npm run typecheck
npm test
npm run build
```

`npm run build` emits a static site to `dist/`, suitable for a static host. The match rules test output uses `rules-dist/` so it cannot overwrite the web bundle.

The first integration step is [issue #3](https://github.com/EcstaceeLOR/Gettat/issues/3) for wallets and lobby state, followed by [issue #4](https://github.com/EcstaceeLOR/Gettat/issues/4) for real lineup data. MagicBlock VRF and Ephemeral Rollups are tracked in [#6](https://github.com/EcstaceeLOR/Gettat/issues/6) and [#8](https://github.com/EcstaceeLOR/Gettat/issues/8).
