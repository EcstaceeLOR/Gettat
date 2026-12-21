# Price snapshots and payout weights

Gettat uses the CoinGecko `simple/price` API as the MVP read-only source. The catalog’s base and quote symbols map to explicit CoinGecko asset IDs in [`server/prices.ts`](../server/prices.ts). Every response is converted to a quote-per-base decimal with 12 digits of precision and frozen into a `PriceSnapshot` containing the source, timestamp, precision, and pair ID.

When the final player locks a lineup, the lobby captures one start snapshot for the union of all selected canonical pair IDs. A missing asset, unavailable pair, non-positive price, malformed response, or failed request rejects the lock and leaves the previous state unchanged. The match coordinator can call `captureEndPrices` once final scoring begins; repeated captures are rejected.

For each winning wallet:

```text
growth = average(endPrice[pair] / startPrice[pair]) across the five locked pairs
share = growth / sum(winningWalletGrowth)
payout = floor(pot × share)
```

The implementation uses reduced `bigint` fractions instead of floating point arithmetic. Any integer-token dust is assigned by largest exact remainder, then wallet ID as the deterministic tie-breaker. The resulting numerator, denominator, share, and integer payout are returned as inspectable strings, so replaying the same snapshots always produces the same result. Price movement affects payout weights only; team overlap ranking remains in the match rules engine.
