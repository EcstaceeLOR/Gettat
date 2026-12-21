import { resolve } from 'node:path';
import { config as loadEnv } from 'dotenv';
import { Connection, LAMPORTS_PER_SOL, PublicKey } from '@solana/web3.js';
import { WalletAuth } from './auth.js';
import { createAppServer } from './http.js';
import { LobbyStore } from './lobby.js';
import { stakeConfigFromEnv, verifyDeposit } from './stake.js';
import { CoinGeckoPriceOracle } from './prices.js';

loadEnv({ path: '.env.local', quiet: true });

const rpcUrl = process.env.SOLANA_RPC_URL || 'https://api.devnet.solana.com';
const testUsdcMint = process.env.TEST_USDC_MINT || '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU';
const connection = new Connection(rpcUrl, 'confirmed');
const mint = new PublicKey(testUsdcMint);
const stake = stakeConfigFromEnv();
const priceOracle = new CoinGeckoPriceOracle(process.env.PRICE_SOURCE_URL);
const lobby = await LobbyStore.open(resolve(process.env.LOBBY_DATA_PATH || 'data/lobby.json'), 11, 6, stake, priceOracle);
const auth = new WalletAuth();

const server = createAppServer({
  lobby, auth, distDir: resolve('dist'),
  verifyDeposit: (wallet, signature) => verifyDeposit(connection, stake, wallet, signature),
  balanceFor: async wallet => {
    const owner = new PublicKey(wallet);
    const [lamports, tokenAccounts] = await Promise.all([
      connection.getBalance(owner, 'confirmed'),
      connection.getParsedTokenAccountsByOwner(owner, { mint }, 'confirmed'),
    ]);
    let raw = 0n;
    let decimals = 6;
    for (const account of tokenAccounts.value) {
      const amount = account.account.data.parsed.info.tokenAmount;
      raw += BigInt(amount.amount);
      decimals = amount.decimals;
    }
    return {
      network: 'devnet' as const,
      sol: (lamports / LAMPORTS_PER_SOL).toFixed(4),
      testUsdc: (Number(raw) / 10 ** decimals).toFixed(2),
    };
  },
});

const port = Number(process.env.GETTAT_API_PORT || process.env.PORT || 3000);
server.listen(port, '0.0.0.0', () => console.log(`Gettat!!! API listening on ${port}`));
