import { PriceError, type PriceOracle, type PriceSnapshot } from '../src/game/prices.js';
import { PAIR_CATALOG, type PairDefinition } from '../src/game/pairs.js';

const ASSET_IDS: Record<string, string> = {
  SOL: 'solana', USDC: 'usd-coin', USDT: 'tether', BTC: 'bitcoin', ETH: 'ethereum',
  JUP: 'jupiter-exchange-solana', TRUMP: 'official-trump', BONK: 'bonk', PYTH: 'pyth-network',
  RAY: 'raydium', SIGMA: 'sigma', DRIFT: 'drift-protocol', WIF: 'dogwifcoin',
};

type CoinGeckoResponse = Record<string, { usd?: number }>;

function normalizedPrice(value: number): string {
  if (!Number.isFinite(value) || value <= 0) throw new PriceError('MISSING_PRICE', 'Price source returned a non-positive value');
  return value.toFixed(12).replace(/0+$/, '').replace(/\.$/, '');
}

/** CoinGecko simple/price is the MVP read-only source; its response is frozen into an inspectable snapshot. */
export class CoinGeckoPriceOracle implements PriceOracle {
  constructor(
    private readonly endpoint = 'https://api.coingecko.com/api/v3/simple/price',
    private readonly fetcher: typeof fetch = fetch,
  ) {}

  async snapshot(pairIds: readonly string[], capturedAtMs: number): Promise<PriceSnapshot> {
    const pairs = pairIds.map(id => PAIR_CATALOG.find(pair => pair.id === id));
    const activePairs = pairs.filter((pair): pair is PairDefinition => pair !== undefined && pair.status === 'active');
    if (activePairs.length !== pairIds.length) throw new PriceError('PAIR_UNAVAILABLE', 'Cannot capture a price for an unavailable pair');
    const assets = [...new Set(activePairs.flatMap(pair => [pair.base, pair.quote]))];
    const ids = assets.map(asset => ASSET_IDS[asset]).filter((id): id is string => Boolean(id));
    if (ids.length !== assets.length) throw new PriceError('MISSING_PRICE_MAPPING', 'A catalog asset has no configured price mapping');
    let response: Response;
    try {
      response = await this.fetcher(`${this.endpoint}?ids=${encodeURIComponent(ids.join(','))}&vs_currencies=usd`, { headers: { accept: 'application/json' } });
    } catch {
      throw new PriceError('PRICE_SOURCE_UNAVAILABLE', 'The price source could not be reached');
    }
    if (!response.ok) throw new PriceError('PRICE_SOURCE_UNAVAILABLE', `The price source returned HTTP ${response.status}`);
    let data: CoinGeckoResponse;
    try { data = await response.json() as CoinGeckoResponse; }
    catch { throw new PriceError('PRICE_SOURCE_UNAVAILABLE', 'The price source returned invalid JSON'); }
    const usd = new Map<string, number>();
    for (const asset of assets) {
      const assetId = ASSET_IDS[asset];
      const value = assetId ? data[assetId]?.usd : undefined;
      if (!Number.isFinite(value) || value === undefined || value <= 0) throw new PriceError('MISSING_PRICE', `No USD price was returned for ${asset}`);
      usd.set(asset, value);
    }
    const records = Object.fromEntries(activePairs.map(pair => {
      const baseUsd = usd.get(pair.base);
      const quoteUsd = usd.get(pair.quote);
      if (baseUsd === undefined || quoteUsd === undefined) throw new PriceError('MISSING_PRICE', `No price was returned for ${pair.displayName}`);
      return [pair.id, {
      pairId: pair.id,
      price: normalizedPrice(baseUsd / quoteUsd),
      source: 'coingecko-simple-v3',
      observedAtMs: capturedAtMs,
      precision: 12,
      }];
    }));
    return { capturedAtMs, source: 'coingecko-simple-v3', records };
  }
}
