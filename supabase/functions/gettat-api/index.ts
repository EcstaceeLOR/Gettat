import nacl from 'npm:tweetnacl';
import bs58 from 'npm:bs58';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const STARTING_POINTS = 1000;
const PAIRS = [
  ['sol-usdc', 'SOL / USDC', 'SOL', 'USDC', 'active'], ['sol-usdt', 'SOL / USDT', 'SOL', 'USDT', 'active'],
  ['btc-usdc', 'BTC / USDC', 'BTC', 'USDC', 'active'], ['eth-usdc', 'ETH / USDC', 'ETH', 'USDC', 'active'],
  ['jup-sol', 'JUP / SOL', 'JUP', 'SOL', 'active'], ['trump-usdt', 'TRUMP / USDT', 'TRUMP', 'USDT', 'active'],
  ['bonk-sol', 'BONK / SOL', 'BONK', 'SOL', 'active'], ['pyth-usdc', 'PYTH / USDC', 'PYTH', 'USDC', 'active'],
  ['ray-sol', 'RAY / SOL', 'RAY', 'SOL', 'active'],
  ['drift-usdc', 'DRIFT / USDC', 'DRIFT', 'USDC', 'active'], ['wif-sol', 'WIF / SOL', 'WIF', 'SOL', 'active'],
  ['jto-sol', 'JTO / SOL', 'JTO', 'SOL', 'active'], ['orca-sol', 'ORCA / SOL', 'ORCA', 'SOL', 'active'],
  ['pump-sol', 'PUMP / SOL', 'PUMP', 'SOL', 'active'],
  ['bonk-usdc', 'BONK / USDC', 'BONK', 'USDC', 'active'],
] as const;

const COINGECKO_IDS: Record<string, string> = {
  SOL: 'solana', USDC: 'usd-coin', USDT: 'tether', BTC: 'bitcoin', ETH: 'ethereum',
  JUP: 'jupiter-exchange-solana', TRUMP: 'official-trump', BONK: 'bonk',
  PYTH: 'pyth-network', RAY: 'raydium', WIF: 'dogwifcoin', DRIFT: 'drift-protocol',
  JTO: 'jito-governance-token', ORCA: 'orca', PUMP: 'pump-fun',
};
let marketCache: { at: number; data: unknown } | null = null;
async function market(): Promise<unknown> {
  if (marketCache && Date.now() - marketCache.at < 20_000) return marketCache.data;
  const ids = [...new Set(PAIRS.filter(pair => pair[4] === 'active').flatMap(pair => [COINGECKO_IDS[pair[2]], COINGECKO_IDS[pair[3]]]))].join(',');
  const response = await fetch(`https://api.coingecko.com/api/v3/simple/price?ids=${ids}&vs_currencies=usd&include_24hr_change=true`, { headers: { accept: 'application/json' } });
  if (!response.ok) throw new HttpError('MARKET_UNAVAILABLE', 503, 'Live market prices are temporarily unavailable');
  const prices = await response.json() as Record<string, { usd?: number; usd_24h_change?: number }>;
  const pairs = PAIRS.filter(pair => pair[4] === 'active').map(([id, , base, quote]) => {
    const basePrice = prices[COINGECKO_IDS[base]];
    const quotePrice = prices[COINGECKO_IDS[quote]];
    if (!basePrice?.usd || !quotePrice?.usd) return null;
    const baseChange = basePrice.usd_24h_change ?? 0;
    const quoteChange = quotePrice.usd_24h_change ?? 0;
    return { id, price: basePrice.usd / quotePrice.usd, change24h: ((1 + baseChange / 100) / (1 + quoteChange / 100) - 1) * 100 };
  }).filter(Boolean);
  const data = { source: 'CoinGecko', observedAt: Date.now(), pairs };
  marketCache = { at: Date.now(), data };
  return data;
}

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
async function pointsFor(wallet: string): Promise<number> {
  let rows = await db(`wallet_points?wallet=eq.${encodeURIComponent(wallet)}&select=balance`) as Row[];
  if (!rows.length) {
    await db('wallet_points?on_conflict=wallet', { method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' }, body: JSON.stringify({ wallet, balance: STARTING_POINTS }) });
    rows = await db(`wallet_points?wallet=eq.${encodeURIComponent(wallet)}&select=balance`) as Row[];
  }
  if (!rows.length) throw new Error('Points account could not be created');
  return Number(rows[0]?.balance);
}
function catalog() { return PAIRS.map(([id, displayName, base, quote, status]) => ({ id, displayName, base, quote, status, ...(status === 'unavailable' ? { unavailableReason: 'Live pricing is not available for this pair' } : {}) })); }
const GROUP_SIZES = [2, 3, 4] as const;
type GroupSize = typeof GROUP_SIZES[number];
async function digestHex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}
function feasibleSizes(count: number, previous?: number, minimumTeams = 2): GroupSize[] {
  return GROUP_SIZES.filter(size => {
    if (size === previous || Math.floor(count / size) < minimumTeams) return false;
    const survivors = Math.floor(count / size) * size;
    return minimumTeams === 1 || GROUP_SIZES.some(next => next !== size && Math.floor(survivors / next) >= 2);
  });
}
function chooseSize(count: number, previous?: number, minimumTeams = 2): GroupSize {
  const sizes = feasibleSizes(count, previous, minimumTeams);
  if (!sizes.length) throw new HttpError('NO_FEASIBLE_CALL', 409, 'There is no feasible room size for this roster');
  const bytes = new Uint8Array(1); crypto.getRandomValues(bytes);
  return sizes[bytes[0]! % sizes.length]!;
}
async function activeMatch(): Promise<Row | null> {
  const rows = await db('mingle_matches?phase=in.(entry,round-1,round-2)&order=created_at.desc&limit=1') as Row[];
  return rows[0] || null;
}
async function latestMatch(): Promise<Row | null> {
  const rows = await db('mingle_matches?order=created_at.desc&limit=1') as Row[];
  return rows[0] || null;
}
async function matchSnapshot(match: Row | null, wallet?: string): Promise<Row> {
  if (!match) return { match: null, requests: [], rooms: [], entrants: [], myRequest: null };
  const matchId = String(match.id);
  const [players, rounds, requests, result] = await Promise.all([
    db(`mingle_match_players?match_id=eq.${encodeURIComponent(matchId)}&select=wallet,lineup,status,joined_at`) as Promise<Row[]>,
    db(`mingle_match_rounds?match_id=eq.${encodeURIComponent(matchId)}&order=round.asc`) as Promise<Row[]>,
    db(`mingle_room_requests?match_id=eq.${encodeURIComponent(matchId)}&round=eq.${Number(match.round)}&select=wallet,room_id`) as Promise<Row[]>,
    db(`mingle_match_results?match_id=eq.${encodeURIComponent(matchId)}&select=*`) as Promise<Row[]>,
  ]);
  const currentRound = rounds.find(round => Number(round.round) === Number(match.round));
  return {
    match: { id: matchId, phase: match.phase, round: Number(match.round), calledSize: match.called_size ? Number(match.called_size) : null, eligibleWallets: match.eligible_wallets || [], deadlineMs: match.deadline_ms ? Number(match.deadline_ms) : null, version: Number(match.version), result: result[0] || null },
    entrants: players.map(player => ({ wallet: String(player.wallet), lineup: player.lineup, status: player.status })),
    requests: requests.map(request => ({ wallet: String(request.wallet), roomId: String(request.room_id) })),
    myRequest: wallet ? (requests.find(request => String(request.wallet) === wallet)?.room_id || null) : null,
    rooms: currentRound?.rooms || [],
    eliminatedWallets: currentRound?.eliminated_wallets || [],
    survivors: currentRound?.survivors || [],
  };
}
async function refundMatch(matchId: string, wallets: readonly string[]): Promise<void> {
  for (const wallet of wallets) await db('rpc/mingle_refund_points', { method: 'POST', body: JSON.stringify({ p_match_id: matchId, p_wallet: wallet }) });
}
async function resolveRound(match: Row, roundNumber: 1 | 2, requestRows: Row[]): Promise<Row> {
  const matchId = String(match.id);
  const roundRows = await db(`mingle_match_rounds?match_id=eq.${encodeURIComponent(matchId)}&round=eq.${roundNumber}&select=*`) as Row[];
  const round = roundRows[0]; if (!round) throw new HttpError('MATCH_STATE_ERROR', 500, 'Round state is missing');
  if (round.closed_at) return (await activeMatch()) || match;
  const eligible = (Array.isArray(round.eligible_wallets) ? round.eligible_wallets : []).map(String);
  const calledSize = Number(round.called_size) as GroupSize;
  const choices = requestRows.map(request => ({ player: String(request.wallet), roomId: String(request.room_id) })).sort((a, b) => a.player.localeCompare(b.player));
  const requestHash = await digestHex(JSON.stringify({ protocol: 'mingle-door-v1', matchId, round: roundNumber, calledSize, eligible: [...eligible].sort(), choices }));
  const randomness = randomHex(32);
  const byRoom = new Map<string, string[]>();
  for (const choice of choices) byRoom.set(choice.roomId, [...(byRoom.get(choice.roomId) || []), choice.player]);
  const rooms: Row[] = [];
  for (const [roomId, applicantsUnsorted] of [...byRoom.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const applicants = [...applicantsUnsorted].sort();
    if (applicants.length < calledSize) rooms.push({ id: roomId, applicants, survivors: [], eliminated: applicants, status: 'underfilled' });
    else if (applicants.length === calledSize) rooms.push({ id: roomId, applicants, survivors: applicants, eliminated: [], status: 'exact' });
    else {
      const ranked = await Promise.all(applicants.map(async player => ({ player, score: await digestHex(`${randomness}:${requestHash}:${roomId}:${player}`) })));
      ranked.sort((a, b) => a.score.localeCompare(b.score) || a.player.localeCompare(b.player));
      const survivors = ranked.slice(0, calledSize).map(item => item.player).sort();
      rooms.push({ id: roomId, applicants, survivors, eliminated: applicants.filter(player => !survivors.includes(player)), status: 'lottery' });
    }
  }
  const survivors = rooms.flatMap(room => room.survivors).sort();
  const eliminated = eligible.filter(player => !survivors.includes(player)).sort();
  await db(`mingle_match_rounds?match_id=eq.${encodeURIComponent(matchId)}&round=eq.${roundNumber}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ request_hash: requestHash, randomness_hex: randomness, rooms, eliminated_wallets: eliminated, survivors, closed_at: new Date().toISOString() }) });
  if (eliminated.length) await db(`mingle_match_players?match_id=eq.${encodeURIComponent(matchId)}&wallet=in.(${eliminated.map(wallet => encodeURIComponent(wallet)).join(',')})`, { method: 'PATCH', body: JSON.stringify({ status: 'eliminated' }) });
  if (roundNumber === 1) {
    if (survivors.length < 2) {
      await refundMatch(matchId, eligible);
      await db(`mingle_matches?id=eq.${encodeURIComponent(matchId)}`, { method: 'PATCH', body: JSON.stringify({ phase: 'cancelled', round: 1, version: Number(match.version) + 1, updated_at: new Date().toISOString() }) });
      return (await activeMatch()) || { ...match, phase: 'cancelled' };
    }
    // Round 2 can legitimately have one complete final room (for example,
    // three survivors after a size-3 lottery can form one size-2 room).
    const secondSize = chooseSize(survivors.length, calledSize, 1);
    await db('mingle_match_rounds', { method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates' }, body: JSON.stringify({ match_id: matchId, round: 2, called_size: secondSize, eligible_wallets: survivors }) });
    await db(`mingle_matches?id=eq.${encodeURIComponent(matchId)}`, { method: 'PATCH', body: JSON.stringify({ phase: 'round-2', round: 2, called_size: secondSize, eligible_wallets: survivors, deadline_ms: Date.now() + 180_000, version: Number(match.version) + 1, updated_at: new Date().toISOString() }) });
  } else {
    const candidates = rooms.filter(room => room.survivors.length === calledSize);
    const playerRows = await db(`mingle_match_players?match_id=eq.${encodeURIComponent(matchId)}&select=wallet,lineup`) as Row[];
    const lineups: Record<string, string[]> = {}; for (const player of playerRows) lineups[String(player.wallet)] = Array.isArray(player.lineup) ? player.lineup.map(String) : [];
    const overlap = (members: string[]) => { let score = 0; for (let i = 0; i < members.length; i++) for (let j = i + 1; j < members.length; j++) score += (lineups[members[i]!] || []).filter(pair => (lineups[members[j]!] || []).includes(pair)).length; return score; };
    candidates.sort((a, b) => overlap(b.survivors) - overlap(a.survivors) || String(a.id).localeCompare(String(b.id)));
    const winner = candidates[0];
    if (!winner) { await refundMatch(matchId, eligible); await db(`mingle_matches?id=eq.${encodeURIComponent(matchId)}`, { method: 'PATCH', body: JSON.stringify({ phase: 'cancelled', version: Number(match.version) + 1, updated_at: new Date().toISOString() }) }); return (await activeMatch()) || { ...match, phase: 'cancelled' }; }
    const entryRows = await db(`match_entries?match_id=eq.${encodeURIComponent(matchId)}&select=wallet,stake`) as Row[];
    const pot = entryRows.reduce((sum, entry) => sum + Number(entry.stake || 0), 0);
    const share = Math.floor(pot / winner.survivors.length); const payouts = winner.survivors.map((wallet: string, index: number) => ({ wallet, points: share + (index === 0 ? pot - share * winner.survivors.length : 0) }));
    await db('rpc/mingle_settle_points', { method: 'POST', body: JSON.stringify({ p_match_id: matchId, p_payouts: payouts }) });
    await db(`mingle_match_players?match_id=eq.${encodeURIComponent(matchId)}&wallet=in.(${winner.survivors.map(wallet => encodeURIComponent(wallet)).join(',')})`, { method: 'PATCH', body: JSON.stringify({ status: 'winner' }) });
    const result = { matchId, winnerRoomId: winner.id, winnerWallets: winner.survivors, pot, rooms, randomness, requestHash };
    await db('mingle_match_results', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates' }, body: JSON.stringify({ match_id: matchId, winner_wallets: winner.survivors, winner_room_id: winner.id, result }) });
    await db(`mingle_matches?id=eq.${encodeURIComponent(matchId)}`, { method: 'PATCH', body: JSON.stringify({ phase: 'final', version: Number(match.version) + 1, updated_at: new Date().toISOString() }) });
  }
  return (await activeMatch()) || match;
}
async function advanceMatch(): Promise<Row | null> {
  const match = await activeMatch(); if (!match || !['round-1', 'round-2'].includes(String(match.phase))) return match;
  const requests = await db(`mingle_room_requests?match_id=eq.${encodeURIComponent(String(match.id))}&round=eq.${Number(match.round)}&select=wallet,room_id`) as Row[];
  if (requests.length >= (Array.isArray(match.eligible_wallets) ? match.eligible_wallets.length : 0) || (match.deadline_ms && Date.now() >= Number(match.deadline_ms))) return resolveRound(match, Number(match.round) as 1 | 2, requests);
  return match;
}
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
    entry: 'free', pairs: catalog(), lineups: lineupMap, startPriceSnapshot: state.start_price_snapshot || null, endPriceSnapshot: state.end_price_snapshot || null,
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
async function resetLobbyForNextMatch(): Promise<void> {
  const stateRows = await db('lobby_state?id=eq.true&select=version') as Row[];
  const state = stateRows[0];
  if (!state) throw new Error('Lobby state is not initialized');
  await db('lobby_lineups?wallet=not.is.null', { method: 'DELETE' });
  await db('lobby_players?wallet=not.is.null', { method: 'PATCH', body: JSON.stringify({ ready: false }) });
  await bumpVersion(Number(state.version), { phase: 'open', eliminated_wallets: [] });
}

async function handle(request: Request): Promise<Response> {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: headers() });
  const path = pathOf(request);
  if (path === '/api/health' && request.method === 'GET') return json({ ok: true });
  if (path === '/api/challenge' && request.method === 'GET') {
    const wallet = walletAddress(new URL(request.url).searchParams.get('wallet'));
    const expiresAt = Date.now() + 5 * 60_000; const message = ['Mingle wallet sign-in', `Domain: ${new URL(request.url).host}`, `Wallet: ${wallet}`, `Nonce: ${randomHex(24)}`, `Issued at: ${new Date().toISOString()}`, 'This signature does not transfer tokens.'].join('\n');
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
    await pointsFor(wallet);
    const token = randomHex(32); await db('wallet_sessions', { method: 'POST', body: JSON.stringify({ token_hash: await hash(token), wallet, expires_at: Date.now() + 24 * 60 * 60_000 }) });
    return json({ wallet, token, points: await pointsFor(wallet) });
  }
  if (path === '/api/me' && request.method === 'GET') { try { const wallet = await requireWallet(request); return json({ wallet, points: await pointsFor(wallet) }); } catch (error) { if (error instanceof HttpError && error.code === 'UNAUTHORIZED') return json({ wallet: null, points: null }); throw error; } }
  if (path === '/api/points' && request.method === 'GET') { const wallet = await requireWallet(request); return json({ wallet, points: await pointsFor(wallet) }); }
  if (path === '/api/logout' && request.method === 'POST') { const token = tokenFrom(request); if (token) await db(`wallet_sessions?token_hash=eq.${encodeURIComponent(await hash(token))}`, { method: 'DELETE' }); return json({ wallet: null }); }
  if (path === '/api/match/current' && request.method === 'GET') {
    const wallet = tokenFrom(request) ? await requireWallet(request) : undefined;
    const match = await advanceMatch() || await latestMatch();
    return json(await matchSnapshot(match, wallet));
  }
  if (path === '/api/match/enter' && request.method === 'POST') {
    const wallet = await requireWallet(request);
    const lineupRows = await db(`lobby_lineups?wallet=eq.${encodeURIComponent(wallet)}&select=pair_ids`) as Row[];
    const playerRows = await db(`lobby_players?wallet=eq.${encodeURIComponent(wallet)}&select=wallet`) as Row[];
    if (!playerRows.length || !lineupRows.length || !Array.isArray(lineupRows[0]?.pair_ids) || lineupRows[0].pair_ids.length !== 5) throw new HttpError('LINEUP_REQUIRED', 409, 'Join the lobby and lock five pairs before entering the match');
    let match = await activeMatch();
    if (match && match.phase !== 'entry') {
      const existing = await db(`mingle_match_players?match_id=eq.${encodeURIComponent(String(match.id))}&wallet=eq.${encodeURIComponent(wallet)}&select=wallet`) as Row[];
      if (!existing.length) throw new HttpError('MATCH_STARTED', 409, 'This match has already started; wait for the next lobby');
    }
    if (!match) {
      const id = `m-${Date.now()}-${randomHex(3)}`;
      await db('mingle_matches', { method: 'POST', body: JSON.stringify({ id, phase: 'entry', round: 0, eligible_wallets: [], deadline_ms: null }) });
      match = (await activeMatch())!;
    }
    await db('rpc/mingle_stake_points', { method: 'POST', body: JSON.stringify({ p_match_id: String(match.id), p_wallet: wallet }) });
    await db('mingle_match_players', { method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates' }, body: JSON.stringify({ match_id: String(match.id), wallet, lineup: lineupRows[0].pair_ids, status: 'active' }) });
    const entrants = await db(`mingle_match_players?match_id=eq.${encodeURIComponent(String(match.id))}&select=wallet,lineup`) as Row[];
    const lobbyState = (await db('lobby_state?id=eq.true&select=min_players') as Row[])[0];
    if (String(match.phase) === 'entry' && entrants.length >= Number(lobbyState?.min_players || 6)) {
      const eligible = entrants.map(entry => String(entry.wallet));
      const calledSize = chooseSize(eligible.length);
      await db('mingle_match_rounds', { method: 'POST', body: JSON.stringify({ match_id: String(match.id), round: 1, called_size: calledSize, eligible_wallets: eligible }) });
      await db(`mingle_matches?id=eq.${encodeURIComponent(String(match.id))}`, { method: 'PATCH', body: JSON.stringify({ phase: 'round-1', round: 1, called_size: calledSize, eligible_wallets: eligible, deadline_ms: Date.now() + 180_000, version: Number(match.version) + 1, updated_at: new Date().toISOString() }) });
    }
    match = await activeMatch();
    return json(await matchSnapshot(match, wallet));
  }
  if (path === '/api/match/room' && request.method === 'POST') {
    const wallet = await requireWallet(request); const input = await body(request);
    if (typeof input.roomId !== 'string' || !/^[A-Za-z0-9_-]{1,32}$/.test(input.roomId)) throw new HttpError('INVALID_ROOM', 400, 'Room ID must be 1–32 letters, numbers, _ or -');
    let match = await advanceMatch();
    if (!match || !['round-1', 'round-2'].includes(String(match.phase))) throw new HttpError('MATCH_NOT_OPEN', 409, 'Room selection is not open');
    const eligible = Array.isArray(match.eligible_wallets) ? match.eligible_wallets.map(String) : [];
    if (!eligible.includes(wallet)) throw new HttpError('ELIMINATED', 409, 'You are not eligible for this round');
    await db('mingle_room_requests', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates' }, body: JSON.stringify({ match_id: String(match.id), round: Number(match.round), wallet, room_id: input.roomId }) });
    match = await advanceMatch();
    return json(await matchSnapshot(match, wallet));
  }
  if (path === '/api/lobby/new' && request.method === 'POST') {
    await requireWallet(request);
    const latest = await latestMatch();
    if (latest && !['cancelled', 'final'].includes(String(latest.phase))) throw new HttpError('MATCH_ACTIVE', 409, 'Finish the current match before starting a new lobby');
    await resetLobbyForNextMatch();
    return json(await snapshot());
  }
  if (path === '/api/lobby' && request.method === 'GET') return json(await snapshot());
  if (path === '/api/pairs' && request.method === 'GET') return json(catalog());
  if (path === '/api/market' && request.method === 'GET') return json(await market());
  if (path === '/api/lobby/events' && request.method === 'GET') {
    await requireWallet(request); const encoder = new TextEncoder(); let closed = false; let last = '';
    const stream = new ReadableStream({ start(controller) { const tick = async () => { if (closed) return; const value = JSON.stringify(await snapshot()); if (value !== last) { last = value; controller.enqueue(encoder.encode(`event: snapshot\ndata: ${value}\n\n`)); } }; const timer = setInterval(() => { tick().catch(() => undefined); }, 5_000); tick().catch(() => undefined); request.signal.addEventListener('abort', () => { closed = true; clearInterval(timer); controller.close(); }); } });
    return new Response(stream, { headers: headers({ 'content-type': 'text/event-stream', connection: 'keep-alive', 'x-accel-buffering': 'no' }) });
  }
  if (path === '/api/lobby/join' && request.method === 'POST') {
    const wallet = await requireWallet(request); const input = await body(request); const state = await readVersion(input.expectedVersion);
    const existing = await db(`lobby_players?wallet=eq.${encodeURIComponent(wallet)}&select=wallet`) as Row[]; if (existing.length) throw new HttpError('ALREADY_JOINED', 409, 'Wallet is already in the lobby');
    const players = await db('lobby_players?select=wallet') as Row[]; if (players.length >= Number(state.capacity)) throw new HttpError('LOBBY_FULL', 409, 'The lobby is full');
    await db('lobby_players', { method: 'POST', body: JSON.stringify({ wallet, ready: false, joined_at_ms: Date.now() }) }); await bumpVersion(Number(state.version)); return json(await snapshot());
  }
  if (path === '/api/lobby/leave' && request.method === 'POST') {
    const wallet = await requireWallet(request);
    const active = await activeMatch();
    if (active && ['round-1', 'round-2'].includes(String(active.phase))) {
      const matchPlayers = await db(`mingle_match_players?match_id=eq.${encodeURIComponent(String(active.id))}&wallet=eq.${encodeURIComponent(wallet)}&select=wallet`) as Row[];
      if (matchPlayers.length) throw new HttpError('MATCH_ACTIVE', 409, 'You cannot leave while your match is running');
    }
    const stateRows = await db('lobby_state?id=eq.true&select=version') as Row[];
    const state = stateRows[0]; if (!state) throw new Error('Lobby state is not initialized');
    await db(`lobby_players?wallet=eq.${encodeURIComponent(wallet)}`, { method: 'DELETE' });
    const players = await db('lobby_players?select=ready') as Row[];
    const phase = players.length >= Number((await db('lobby_state?id=eq.true&select=min_players') as Row[])[0]?.min_players || 6) && players.every(player => player.ready === true) ? 'portfolio-lock' : 'open';
    await bumpVersion(Number(state.version), { phase });
    return json(await snapshot());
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
