# Frontend foundation

The Vite + React app under [`src/web/`](../src/web/) has a live wallet-authenticated lobby and a responsive interface preview. The arena remains illustrative. The live lobby serves the canonical pair catalog, disables unavailable pairs, and submits an authoritative five-pair lineup lock after the wallet joins and the roster is ready. Wallet, roster, and lineup details are described in the [lobby guide](lobby.md).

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

`npm run build` emits a site to `dist/` and a Node API to `rules-dist/`. Use `npm start` to serve both from one origin. The match rules test output uses `rules-dist/` so it cannot overwrite the web bundle.

The next integration is [issue #4](https://github.com/EcstaceeLOR/Gettat/issues/4) for real lineup data. The MagicBlock VRF callback scaffold is documented in [`docs/vrf.md`](vrf.md); Ephemeral Rollup gameplay remains tracked in [#8](https://github.com/EcstaceeLOR/Gettat/issues/8). Production payout and refund settlement remain in [#7](https://github.com/EcstaceeLOR/Gettat/issues/7).
