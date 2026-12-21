import nacl from 'npm:tweetnacl';
import bs58 from 'npm:bs58';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const DEFAULT_RPC = 'https://api.devnet.solana.com';
const DEFAULT_MINT = '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU';
const PAIRS = [
  ['sol-usdc', 'SOL / USDC', 'SOL', 'USDC', 'active'], ['sol-usdt', 'SOL / USDT', 'SOL', 'USDT', 'active'],
  ['btc-usdc', 'BTC / USDC', 'BTC', 'USDC', 'active'], ['eth-usdc', 'ETH / USDC', 'ETH', 'USDC', 'active'],
  ['jup-sol', 'JUP / SOL', 'JUP', 'SOL', 'active'], ['trump-usdt', 'TRUMP / USDT', 'TRUMP', 'USDT', 'active'],
  ['bonk-sol', 'BONK / SOL', 'BONK', 'SOL', 'active'], ['pyth-usdc', 'PYTH / USDC', 'PYTH', 'USDC', 'active'],
  ['ray-sol', 'RAY / SOL', 'RAY', 'SOL', 'active'], ['sigma-sol', 'SIGMA / SOL', 'SIGMA', 'SOL', 'active'],
  ['drift-usdc', 'DRIFT / USDC', 'DRIFT', 'USDC', 'active'], ['wif-sol', 'WIF / SOL', 'WIF', 'SOL', 'active'],
  ['step-usdc', 'STEP / USDC', 'STEP', 'USDC', 'unavailable'],
] as const;

type Row = Record<string, unknown>;
class HttpError extends Error { constructor(public code: string, public status: number, message: string) { super(message); } }

const headers = (extra: Record<string, string> = {}) => ({
  'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type',
  'access-control-allow-methods': 'GET,POST,OPTIONS', 'cache-control': 'no-store', ...extra,
});
const json = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: headers({ 'content-type': 'application/json; charset=utf-8', ...extra }) });

async function db(path: string, init: RequestInit = {}): Promise<unknown> {
  const response = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: { apikey: SERVICE_KEY, authorization: `Bearer ${SERVICE_KEY}`, 'content-type': 'application/json', ...(init.headers || {}) },
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`database request failed (${response.status}): ${text}`);
  return text ? JSON.parse(text) : null;
}

function randomHex(bytes: number): string {
  const data = new Uint8Array(bytes); crypto.getRandomValues(data);
  return [...data].map(value => value.toString(16).padStart(2, '0')).join('');
}
async function hash(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2, '0')).join('');
}
function walletAddress(value: unknown): string {
  if (typeof value !== 'string') throw new HttpError('INVALID_WALLET', 400, 'Invalid wallet address');
  try { const decoded = bs58.decode(value); if (decoded.length !== 32 || bs58.encode(decoded) !== value) throw new Error(); }
  catch { throw new HttpError('INVALID_WALLET', 400, 'Invalid wallet address'); }
  return value;
}
function pathOf(request: Request): string {
  const pathname = new URL(request.url).pathname;
  const marker = '/gettat-api';
  return pathname.includes(marker) ? pathname.slice(pathname.indexOf(marker) + marker.length) || '/' : pathname || '/';
}
async function body(request: Request): Promise<Row> {
  try { const parsed = await request.json(); if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error(); return parsed as Row; }
  catch { throw new HttpError('INVALID_BODY', 400, 'Expected a JSON object'); }
}
function tokenFrom(request: Request): string | undefined {
  const auth = request.headers.get('authorization');
  if (auth?.toLowerCase().startsWith('bearer ')) return auth.slice(7).trim();
  return new URL(request.url).searchParams.get('token') || undefined;
}
async function requireWallet(request: Request): Promise<string> {
  const token = tokenFrom(request); if (!token) throw new HttpError('UNAUTHORIZED', 401, 'Connect and sign in with your wallet');
  const rows = await db(`wallet_sessions?token_hash=eq.${encodeURIComponent(await hash(token))}&select=wallet,expires_at` ) as Row[];
  const session = rows[0];
  if (!session || Number(session.expires_at) < Date.now()) throw new HttpError('UNAUTHORIZED', 401, 'Session expired');
  return String(session.wallet);
}
function stakeConfig() {
  const escrowWallet = Deno.env.get('GETTAT_ESCROW_WALLET') || '11111111111111111111111111111111';
  return { mode: Deno.env.get('GETTAT_ESCROW_WALLET') ? 'devnet' : 'unconfigured', amount: Deno.env.get('GETTAT_STAKE_USDC') || '1', token: 'test USDC', mint: Deno.env.get('TEST_USDC_MINT') || DEFAULT_MINT, escrowWallet, decimals: 6, network: 'devnet', rpcUrl: Deno.env.get('SOLANA_RPC_URL') || DEFAULT_RPC };
}
function catalog() { return PAIRS.map(([id, displayName, base, quote, status]) => ({ id, displayName, base, quote, status, ...(status === 'unavailable' ? { unavailableReason: 'Pair is delisted from the eligible catalog' } : {}) })); }
async function snapshot() {
  const [stateRows, players, lineups] = await Promise.all([
    db('lobby_state?id=eq.true&select=*') as Promise<Row[]>,
    db('lobby_players?select=wallet,ready,joined_at_ms&order=joined_at_ms.asc') as Promise<Row[]>,
    db('lobby_lineups?select=wallet,pair_ids') as Promise<Row[]>,
  ]);
  const state = stateRows[0]; if (!state) throw new Error('Lobby state is not initialized');
  const lineupMap: Record<string, string[]> = {};
  for (const row of lineups) lineupMap[String(row.wallet)] = Array.isArray(row.pair_ids) ? row.pair_ids.map(String) : [];
  return {
    version: Number(state.version), phase: state.phase, players: players.map(player => ({ wallet: String(player.wallet), ready: player.ready === true, joinedAtMs: Number(player.joined_at_ms) })),
    eliminatedWallets: Array.isArray(state.eliminated_wallets) ? state.eliminated_wallets : [], capacity: Number(state.capacity), minPlayers: Number(state.min_players),
    stake: stakeConfig(), pairs: catalog(), lineups: lineupMap, startPriceSnapshot: state.start_price_snapshot || null, endPriceSnapshot: state.end_price_snapshot || null,
  };
}
async function readVersion(expected: unknown): Promise<Row> {
  if (!Number.isSafeInteger(expected)) throw new HttpError('INVALID_BODY', 400, 'Lobby version is required');
  const rows = await db('lobby_state?id=eq.true&select=*') as Row[]; const state = rows[0];
  if (!state || Number(state.version) !== expected) throw new HttpError('STALE_VERSION', 409, 'Lobby changed; refresh and try again');
  return state;
}
async function bumpVersion(version: number, patch: Row = {}): Promise<void> {
  const rows = await db(`lobby_state?id=eq.true&version=eq.${version}`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ ...patch, version: version + 1, updated_at: new Date().toISOString() }) }) as Row[];
  if (!rows.length) throw new HttpError('STALE_VERSION', 409, 'Lobby changed; refresh and try again');
}
async function rpc(method: string, params: Row): Promise<Row> {
  const response = await fetch(Deno.env.get('SOLANA_RPC_URL') || DEFAULT_RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
  const result = await response.json(); if (result.error) throw new Error(result.error.message || 'RPC error'); return result.result as Row;
}
function baseUnits(amount: string, decimals: number): bigint { const [whole = '', fraction = ''] = amount.split('.'); return BigInt(whole) * 10n ** BigInt(decimals) + BigInt((fraction + '0'.repeat(decimals)).slice(0, decimals) || '0'); }
async function verifyDeposit(wallet: string, signature: string): Promise<void> {
  const config = stakeConfig(); if (config.mode !== 'devnet') throw new HttpError('STAKE_UNAVAILABLE', 503, 'The devnet escrow wallet is not configured');
  let transaction: Row; try { transaction = await rpc('getParsedTransaction', [signature, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 }]) as Row; } catch { throw new HttpError('STAKE_UNAVAILABLE', 503, 'Could not verify the devnet deposit right now'); }
  if (!transaction || transaction.meta?.err) throw new HttpError('STAKE_NOT_CONFIRMED', 409, 'Confirm the USDC deposit and try again');
  const keys = transaction.transaction?.message?.accountKeys || [];
  const signers = keys.filter((account: Row) => account.signer).map((account: Row) => account.pubkey); if (!signers.includes(wallet)) throw new HttpError('STAKE_OWNER_MISMATCH', 409, 'The deposit was not signed by this wallet');
  const balances = (value: unknown): Row[] => Array.isArray(value) ? value as Row[] : [];
  const amount = (entries: Row[], owner: string) => entries.filter(entry => entry.mint === config.mint && entry.owner === owner).reduce((total, entry) => total + BigInt(String((entry.uiTokenAmount as Row)?.amount || '0')), 0n);
  const pre = balances(transaction.meta?.preTokenBalances), post = balances(transaction.meta?.postTokenBalances);
  const received = amount(post, config.escrowWallet) - amount(pre, config.escrowWallet); const sent = amount(pre, wallet) - amount(post, wallet); const expected = baseUnits(config.amount, config.decimals);
  if (received !== expected || sent < expected) throw new HttpError('STAKE_AMOUNT_MISMATCH', 409, `Deposit must be exactly ${config.amount} ${config.token}`);
}
async function balance(wallet: string) {
  const config = stakeConfig(); const sol = await rpc('getBalance', [wallet, { commitment: 'confirmed' }]);
  const tokens = await rpc('getTokenAccountsByOwner', [wallet, { mint: config.mint }, { encoding: 'jsonParsed', commitment: 'confirmed' }]);
  const raw = ((tokens.value || []) as Row[]).reduce((total, account) => total + BigInt(String((((account.account as Row)?.data as Row)?.parsed as Row)?.info ? ((((((account.account as Row).data as Row).parsed as Row).info as Row).tokenAmount as Row).amount) : '0')), 0n);
  return { network: 'devnet', sol: (Number((sol.value as number) || 0) / 1_000_000_000).toFixed(4), testUsdc: (Number(raw) / 10 ** config.decimals).toFixed(2) };
}

async function handle(request: Request): Promise<Response> {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: headers() });
  const path = pathOf(request);
  if (path === '/api/health' && request.method === 'GET') return json({ ok: true });
  if (path === '/api/challenge' && request.method === 'GET') {
    const wallet = walletAddress(new URL(request.url).searchParams.get('wallet'));
    const expiresAt = Date.now() + 5 * 60_000; const message = ['Gettat!!! wallet sign-in', `Domain: ${new URL(request.url).host}`, `Wallet: ${wallet}`, `Nonce: ${randomHex(24)}`, `Issued at: ${new Date().toISOString()}`, 'This signature does not transfer tokens.'].join('\n');
    await db('wallet_challenges?on_conflict=wallet', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify({ wallet, message, expires_at: expiresAt }) });
    return json({ message, expiresAt });
  }
  if (path === '/api/session' && request.method === 'POST') {
    const input = await body(request); const wallet = walletAddress(input.wallet); const signature = typeof input.signature === 'string' ? input.signature : '';
    const challenges = await db(`wallet_challenges?wallet=eq.${encodeURIComponent(wallet)}&select=*`) as Row[]; const challenge = challenges[0];
    await db(`wallet_challenges?wallet=eq.${encodeURIComponent(wallet)}`, { method: 'DELETE' });
    if (!challenge || Number(challenge.expires_at) < Date.now()) throw new HttpError('CHALLENGE_EXPIRED', 409, 'Request a new sign-in message');
    let valid = false; try { valid = nacl.sign.detached.verify(new TextEncoder().encode(String(challenge.message)), bs58.decode(signature), bs58.decode(wallet)); } catch { valid = false; }
    if (!valid) throw new HttpError('INVALID_SIGNATURE', 401, 'Wallet signature could not be verified');
    const token = randomHex(32); await db('wallet_sessions', { method: 'POST', body: JSON.stringify({ token_hash: await hash(token), wallet, expires_at: Date.now() + 24 * 60 * 60_000 }) });
    return json({ wallet, token });
  }
  if (path === '/api/me' && request.method === 'GET') { try { return json({ wallet: await requireWallet(request) }); } catch (error) { if (error instanceof HttpError && error.code === 'UNAUTHORIZED') return json({ wallet: null }); throw error; } }
  if (path === '/api/logout' && request.method === 'POST') { const token = tokenFrom(request); if (token) await db(`wallet_sessions?token_hash=eq.${encodeURIComponent(await hash(token))}`, { method: 'DELETE' }); return json({ wallet: null }); }
  if (path === '/api/lobby' && request.method === 'GET') return json(await snapshot());
  if (path === '/api/pairs' && request.method === 'GET') return json(catalog());
  if (path === '/api/balance' && request.method === 'GET') return json(await balance(await requireWallet(request)));
  if (path === '/api/lobby/events' && request.method === 'GET') {
    await requireWallet(request); const encoder = new TextEncoder(); let closed = false; let last = '';
    const stream = new ReadableStream({ start(controller) { const tick = async () => { if (closed) return; const value = JSON.stringify(await snapshot()); if (value !== last) { last = value; controller.enqueue(encoder.encode(`event: snapshot\ndata: ${value}\n\n`)); } }; const timer = setInterval(() => { tick().catch(() => undefined); }, 5_000); tick().catch(() => undefined); request.signal.addEventListener('abort', () => { closed = true; clearInterval(timer); controller.close(); }); } });
    return new Response(stream, { headers: headers({ 'content-type': 'text/event-stream', connection: 'keep-alive', 'x-accel-buffering': 'no' }) });
  }
  if (path === '/api/lobby/join' && request.method === 'POST') {
    const wallet = await requireWallet(request); const input = await body(request); const state = await readVersion(input.expectedVersion); const signature = typeof input.depositSignature === 'string' ? input.depositSignature : '';
    await verifyDeposit(wallet, signature); const existing = await db(`lobby_players?wallet=eq.${encodeURIComponent(wallet)}&select=wallet`) as Row[]; if (existing.length) throw new HttpError('ALREADY_JOINED', 409, 'Wallet is already in the lobby');
    const players = await db('lobby_players?select=wallet') as Row[]; if (players.length >= Number(state.capacity)) throw new HttpError('LOBBY_FULL', 409, 'The lobby is full');
    await db('lobby_players', { method: 'POST', body: JSON.stringify({ wallet, ready: false, joined_at_ms: Date.now(), deposit_signature: signature }) }); await bumpVersion(Number(state.version)); return json(await snapshot());
  }
  if (path === '/api/lobby/ready' && request.method === 'POST') {
    const wallet = await requireWallet(request); const input = await body(request); const state = await readVersion(input.expectedVersion); if (typeof input.ready !== 'boolean') throw new HttpError('INVALID_BODY', 400, 'Ready state is required');
    const changed = await db(`lobby_players?wallet=eq.${encodeURIComponent(wallet)}`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ ready: input.ready }) }) as Row[]; if (!changed.length) throw new HttpError('NOT_JOINED', 409, 'Join before marking ready');
    const players = await db('lobby_players?select=ready') as Row[]; const phase = players.length >= Number(state.min_players) && players.every(player => player.ready === true) ? 'portfolio-lock' : 'open'; await bumpVersion(Number(state.version), { phase }); return json(await snapshot());
  }
  if (path === '/api/lobby/lineup' && request.method === 'POST') {
    const wallet = await requireWallet(request); const input = await body(request); const state = await readVersion(input.expectedVersion); if (!Array.isArray(input.pairIds) || input.pairIds.length !== 5 || input.pairIds.some(id => typeof id !== 'string')) throw new HttpError('INVALID_LINEUP', 400, 'Choose exactly five trading pairs');
    const active = new Set(PAIRS.filter(pair => pair[4] === 'active').map(pair => pair[0])); const pairIds = input.pairIds as string[]; if (new Set(pairIds).size !== 5 || pairIds.some(id => !active.has(id))) throw new HttpError('INVALID_LINEUP', 400, 'Lineup contains an unavailable or duplicate pair');
    const players = await db(`lobby_players?wallet=eq.${encodeURIComponent(wallet)}&select=wallet`) as Row[]; if (!players.length) throw new HttpError('NOT_JOINED', 409, 'Join before locking a lineup');
    const existing = await db(`lobby_lineups?wallet=eq.${encodeURIComponent(wallet)}&select=wallet`) as Row[]; if (existing.length) throw new HttpError('LINEUP_LOCKED', 409, 'Your portfolio is already locked');
    await db('lobby_lineups', { method: 'POST', body: JSON.stringify({ wallet, pair_ids: pairIds }) }); await bumpVersion(Number(state.version)); return json(await snapshot());
  }
  if (path.startsWith('/api/')) throw new HttpError('NOT_FOUND', 404, 'Unknown API route');
  throw new HttpError('NOT_FOUND', 404, 'Unknown route');
}

Deno.serve(async request => { try { return await handle(request); } catch (error) { if (error instanceof HttpError) return json({ error: error.code, message: error.message }, error.status); console.error(error); return json({ error: 'SERVER_ERROR', message: 'Unexpected server error' }, 500); } });
