import { type Connection, PublicKey } from '@solana/web3.js';

export type StakeConfig = {
  mode: 'devnet' | 'unconfigured';
  amount: string;
  token: 'test USDC';
  mint: string;
  escrowWallet: string;
  decimals: number;
  network: 'devnet';
  rpcUrl: string;
};

export class StakeError extends Error {
  constructor(public readonly code: string, message: string) {
    super(message);
    this.name = 'StakeError';
  }
}

const DEFAULT_MINT = '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU';
const DEFAULT_ESCROW = '11111111111111111111111111111111';
const DEFAULT_RPC = 'https://api.devnet.solana.com';

export function baseUnits(amount: string, decimals: number): bigint {
  const [whole = '', fraction = ''] = amount.split('.');
  if (!/^\d+$/.test(whole) || !/^\d*$/.test(fraction) || fraction.length > decimals) {
    throw new StakeError('INVALID_STAKE', 'Stake amount is not a valid token amount');
  }
  return BigInt(whole) * 10n ** BigInt(decimals) + BigInt((fraction + '0'.repeat(decimals)).slice(0, decimals) || '0');
}

export function stakeConfigFromEnv(env: NodeJS.ProcessEnv = process.env): StakeConfig {
  const rpcUrl = env.SOLANA_RPC_URL || DEFAULT_RPC;
  const mint = env.TEST_USDC_MINT || DEFAULT_MINT;
  const escrowWallet = env.GETTAT_ESCROW_WALLET || DEFAULT_ESCROW;
  const amount = env.GETTAT_STAKE_USDC || '1';
  try {
    new PublicKey(mint);
    new PublicKey(escrowWallet);
    if (baseUnits(amount, 6) <= 0n) throw new Error('Stake must be positive');
  } catch (error) {
    if (error instanceof StakeError) throw error;
    throw new StakeError('INVALID_STAKE_CONFIG', 'Invalid devnet stake configuration');
  }
  return {
    mode: env.GETTAT_ESCROW_WALLET ? 'devnet' : 'unconfigured',
    amount, token: 'test USDC', mint, escrowWallet, decimals: 6, network: 'devnet', rpcUrl,
  };
}

type TokenBalance = { mint: string; owner?: string; uiTokenAmount: { amount: string } };

function balanceFor(entries: readonly TokenBalance[] | null | undefined, owner: string, mint: string): bigint {
  return (entries || []).filter(entry => entry.mint === mint && entry.owner === owner)
    .reduce((total, entry) => total + BigInt(entry.uiTokenAmount.amount), 0n);
}

export async function verifyDeposit(
  connection: Connection,
  config: StakeConfig,
  wallet: string,
  signature: string,
): Promise<void> {
  if (config.mode !== 'devnet') throw new StakeError('STAKE_UNAVAILABLE', 'The devnet escrow wallet is not configured');
  let transaction: Awaited<ReturnType<Connection['getParsedTransaction']>> = null;
  try {
    transaction = await connection.getParsedTransaction(signature, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 });
  } catch {
    throw new StakeError('STAKE_UNAVAILABLE', 'Could not verify the devnet deposit right now');
  }
  if (!transaction || transaction.meta?.err) throw new StakeError('STAKE_NOT_CONFIRMED', 'Confirm the USDC deposit and try again');
  const signers = transaction.transaction.message.accountKeys.filter(account => account.signer).map(account => account.pubkey.toBase58());
  if (!signers.includes(wallet)) throw new StakeError('STAKE_OWNER_MISMATCH', 'The deposit was not signed by this wallet');
  const pre = transaction.meta?.preTokenBalances as TokenBalance[] | null | undefined;
  const post = transaction.meta?.postTokenBalances as TokenBalance[] | null | undefined;
  const received = balanceFor(post, config.escrowWallet, config.mint) - balanceFor(pre, config.escrowWallet, config.mint);
  const sent = balanceFor(pre, wallet, config.mint) - balanceFor(post, wallet, config.mint);
  const expected = baseUnits(config.amount, config.decimals);
  if (received !== expected || sent < expected) {
    throw new StakeError('STAKE_AMOUNT_MISMATCH', `Deposit must be exactly ${config.amount} ${config.token}`);
  }
}
