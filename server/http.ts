import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { AuthError, type WalletAuth } from './auth.js';
import { LobbyError, type LobbyStore } from './lobby.js';
import { StakeError } from './stake.js';

type Balance = { sol: string; testUsdc: string; network: 'devnet' };
type Options = {
  lobby: LobbyStore;
  auth: WalletAuth;
  balanceFor: (wallet: string) => Promise<Balance>;
  verifyDeposit?: (wallet: string, signature: string) => Promise<void>;
  distDir: string;
};

function sendJson(res: ServerResponse, status: number, data: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(data));
}

function cookie(req: IncomingMessage): string | undefined {
  return req.headers.cookie?.split(';').map(part => part.trim()).find(part => part.startsWith('gettat_session='))?.slice(15);
}

async function bodyJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > 16_384) throw new AuthError('BODY_TOO_LARGE', 'Request body is too large');
    chunks.push(chunk);
  }
  try {
    const body: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('Invalid body');
    return body as Record<string, unknown>;
  } catch { throw new AuthError('INVALID_BODY', 'Expected a JSON object'); }
}

function tokenFrom(req: IncomingMessage): string | undefined {
  const authorization = req.headers.authorization;
  if (authorization?.toLowerCase().startsWith('bearer ')) return authorization.slice(7).trim();
  try { return new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`).searchParams.get('token') || cookie(req); }
  catch { return cookie(req); }
}

function requireWallet(req: IncomingMessage, auth: WalletAuth): string {
  const wallet = auth.walletFor(tokenFrom(req));
  if (!wallet) throw new AuthError('UNAUTHORIZED', 'Connect and sign in with your wallet');
  return wallet;
}

const contentTypes: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.txt': 'text/plain; charset=utf-8',
};

export function createAppServer({ lobby, auth, balanceFor, distDir }: Options): Server {
  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      const path = url.pathname;
      if (path === '/api/health' && req.method === 'GET') return sendJson(res, 200, { ok: true });
      if (path === '/api/challenge' && req.method === 'GET') {
        const wallet = url.searchParams.get('wallet');
        if (!wallet) throw new AuthError('INVALID_WALLET', 'Wallet is required');
        return sendJson(res, 200, auth.challenge(wallet, req.headers.host || 'localhost'));
      }
      if (path === '/api/session' && req.method === 'POST') {
        const body = await bodyJson(req);
        if (typeof body.wallet !== 'string' || typeof body.signature !== 'string') {
          throw new AuthError('INVALID_BODY', 'Wallet and signature are required');
        }
        const token = auth.verify(body.wallet, body.signature);
        const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
        res.setHeader('set-cookie', `gettat_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=86400${secure}`);
        return sendJson(res, 200, { wallet: body.wallet, token });
      }
      if (path === '/api/me' && req.method === 'GET') {
        const wallet = auth.walletFor(tokenFrom(req));
        return sendJson(res, 200, { wallet });
      }
      if (path === '/api/logout' && req.method === 'POST') {
        auth.logout(tokenFrom(req));
        res.setHeader('set-cookie', 'gettat_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');
        return sendJson(res, 200, { wallet: null });
      }
      if (path === '/api/balance' && req.method === 'GET') {
        const wallet = requireWallet(req, auth);
        return sendJson(res, 200, await balanceFor(wallet));
      }
      if (path === '/api/lobby' && req.method === 'GET') return sendJson(res, 200, lobby.snapshot());
      if (path === '/api/pairs' && req.method === 'GET') return sendJson(res, 200, lobby.snapshot().pairs);
      if (path === '/api/lobby/events' && req.method === 'GET') {
        requireWallet(req, auth);
        res.writeHead(200, {
          'content-type': 'text/event-stream', 'cache-control': 'no-cache, no-transform',
          connection: 'keep-alive', 'x-accel-buffering': 'no',
        });
        const unsubscribe = lobby.subscribe(snapshot => res.write(`event: snapshot\ndata: ${JSON.stringify(snapshot)}\n\n`));
        const heartbeat = setInterval(() => res.write(': heartbeat\n\n'), 20_000);
        req.on('close', () => { clearInterval(heartbeat); unsubscribe(); });
        return;
      }
      if (path === '/api/lobby/join' && req.method === 'POST') {
        const wallet = requireWallet(req, auth);
        const body = await bodyJson(req);
        if (!Number.isSafeInteger(body.expectedVersion)) {
          throw new AuthError('INVALID_BODY', 'Lobby version is required');
        }
        const freeEntryId = typeof body.depositSignature === 'string' ? body.depositSignature : `free-${wallet}-${Date.now()}`;
        return sendJson(res, 200, await lobby.join(wallet, body.expectedVersion as number, freeEntryId));
      }
      if (path === '/api/lobby/ready' && req.method === 'POST') {
        const wallet = requireWallet(req, auth);
        const body = await bodyJson(req);
        if (!Number.isSafeInteger(body.expectedVersion) || typeof body.ready !== 'boolean') {
          throw new AuthError('INVALID_BODY', 'Ready state and lobby version are required');
        }
        return sendJson(res, 200, await lobby.setReady(wallet, body.ready, body.expectedVersion as number));
      }
      if (path === '/api/lobby/lineup' && req.method === 'POST') {
        const wallet = requireWallet(req, auth);
        const body = await bodyJson(req);
        if (!Number.isSafeInteger(body.expectedVersion) || !Array.isArray(body.pairIds) ||
          body.pairIds.some(pairId => typeof pairId !== 'string')) {
          throw new AuthError('INVALID_BODY', 'Lobby version and five pair IDs are required');
        }
        return sendJson(res, 200, await lobby.lockLineup(wallet, body.pairIds as string[], body.expectedVersion as number));
      }
      if (path.startsWith('/api/')) return sendJson(res, 404, { error: 'NOT_FOUND', message: 'Unknown API route' });

      if (req.method !== 'GET' && req.method !== 'HEAD') return sendJson(res, 405, { error: 'METHOD_NOT_ALLOWED' });
      const target = resolve(distDir, `.${path === '/' ? '/index.html' : path}`);
      const base = resolve(distDir);
      if (!target.startsWith(`${base}${sep}`)) return sendJson(res, 403, { error: 'FORBIDDEN' });
      const info = await stat(target).catch(() => null);
      if (!info?.isFile()) return sendJson(res, 404, { error: 'NOT_FOUND' });
      res.writeHead(200, { 'content-type': contentTypes[extname(target)] || 'application/octet-stream' });
      res.end(req.method === 'HEAD' ? undefined : await readFile(target));
    } catch (error) {
      if (res.headersSent) { res.end(); return; }
      const known = error instanceof LobbyError || error instanceof AuthError || error instanceof StakeError;
      const code = known ? error.code : 'SERVER_ERROR';
      const status = code === 'UNAUTHORIZED' ? 401 : code === 'STAKE_UNAVAILABLE' ? 503 : code === 'SERVER_ERROR' ? 500 :
        code === 'INVALID_BODY' || code === 'INVALID_WALLET' || code === 'BODY_TOO_LARGE' ? 400 : 409;
      sendJson(res, status, { error: code, message: known ? error.message : 'Unexpected server error' });
      if (!known) console.error(error);
    }
  });
}
