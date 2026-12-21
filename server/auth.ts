import { randomBytes } from 'node:crypto';
import bs58 from 'bs58';
import { PublicKey } from '@solana/web3.js';
import nacl from 'tweetnacl';

type Challenge = { message: string; expiresAt: number };
type Session = { wallet: string; expiresAt: number };

export class AuthError extends Error {
  constructor(public readonly code: string, message: string) {
    super(message);
    this.name = 'AuthError';
  }
}

export class WalletAuth {
  private challenges = new Map<string, Challenge>();
  private sessions = new Map<string, Session>();

  challenge(wallet: string, domain: string, nowMs = Date.now()): { message: string; expiresAt: number } {
    let address: string;
    try { address = new PublicKey(wallet).toBase58(); }
    catch { throw new AuthError('INVALID_WALLET', 'Invalid wallet address'); }
    if (address !== wallet) throw new AuthError('INVALID_WALLET', 'Invalid wallet address');
    const nonce = randomBytes(24).toString('hex');
    const expiresAt = nowMs + 5 * 60_000;
    const message = [
      'Gettat!!! wallet sign-in',
      `Domain: ${domain}`,
      `Wallet: ${wallet}`,
      `Nonce: ${nonce}`,
      `Issued at: ${new Date(nowMs).toISOString()}`,
      'This signature does not transfer tokens.',
    ].join('\n');
    this.challenges.set(wallet, { message, expiresAt });
    return { message, expiresAt };
  }

  verify(wallet: string, signature: string, nowMs = Date.now()): string {
    const challenge = this.challenges.get(wallet);
    this.challenges.delete(wallet);
    if (!challenge || nowMs > challenge.expiresAt) throw new AuthError('CHALLENGE_EXPIRED', 'Request a new sign-in message');
    let valid = false;
    try {
      const bytes = bs58.decode(signature);
      valid = bytes.length === 64 && nacl.sign.detached.verify(
        new TextEncoder().encode(challenge.message), bytes, new PublicKey(wallet).toBytes(),
      );
    } catch { valid = false; }
    if (!valid) throw new AuthError('INVALID_SIGNATURE', 'Wallet signature could not be verified');
    const token = randomBytes(32).toString('hex');
    this.sessions.set(token, { wallet, expiresAt: nowMs + 24 * 60 * 60_000 });
    return token;
  }

  walletFor(token: string | undefined, nowMs = Date.now()): string | null {
    if (!token) return null;
    const session = this.sessions.get(token);
    if (!session) return null;
    if (nowMs > session.expiresAt) { this.sessions.delete(token); return null; }
    return session.wallet;
  }

  logout(token: string | undefined): void { if (token) this.sessions.delete(token); }
}
