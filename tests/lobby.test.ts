import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';
import bs58 from 'bs58';
import nacl from 'tweetnacl';
import { WalletAuth } from '../server/auth.js';
import { createAppServer } from '../server/http.js';
import { LobbyStore } from '../server/lobby.js';
import { baseUnits, stakeConfigFromEnv, verifyDeposit, StakeError } from '../server/stake.js';
import { PAIR_CATALOG, validateCanonicalLineup } from '../src/game/pairs.js';
import type { PriceOracle } from '../src/game/prices.js';

const testStake = stakeConfigFromEnv({ GETTAT_ESCROW_WALLET: '11111111111111111111111111111111' });
const testOracle: PriceOracle = {
  snapshot: async (pairIds, capturedAtMs) => ({
    capturedAtMs, source: 'test-oracle', records: Object.fromEntries(pairIds.map(pairId => [pairId, {
      pairId, price: '1', source: 'test-oracle', observedAtMs: capturedAtMs, precision: 6,
    }])),
  }),
};

test('stake amounts convert exactly to token base units', () => {
  assert.equal(baseUnits('1', 6), 1_000_000n);
  assert.equal(baseUnits('0.25', 6), 250_000n);
  assert.throws(() => baseUnits('1.0000001', 6), StakeError);
});

test('deposit verification checks signer, destination and exact amount', async () => {
  const connection = {
    getParsedTransaction: async () => ({
      meta: {
        err: null,
        preTokenBalances: [
          { mint: testStake.mint, owner: 'wallet-one', uiTokenAmount: { amount: '5000000' } },
          { mint: testStake.mint, owner: testStake.escrowWallet, uiTokenAmount: { amount: '1000000' } },
        ],
        postTokenBalances: [
          { mint: testStake.mint, owner: 'wallet-one', uiTokenAmount: { amount: '4000000' } },
          { mint: testStake.mint, owner: testStake.escrowWallet, uiTokenAmount: { amount: '2000000' } },
        ],
      },
      transaction: { message: { accountKeys: [{ signer: true, pubkey: { toBase58: () => 'wallet-one' } }] } },
    }),
  } as never;
  await assert.doesNotReject(() => verifyDeposit(connection, testStake, 'wallet-one', 'confirmed-signature'));
  await assert.rejects(() => verifyDeposit(connection, testStake, 'wallet-two', 'wrong-owner'), { code: 'STAKE_OWNER_MISMATCH' });
});

test('canonical catalog rejects duplicates and unavailable pairs', () => {
  const active = PAIR_CATALOG.filter(pair => pair.status === 'active').slice(0, 5).map(pair => pair.id);
  assert.equal(validateCanonicalLineup(active).length, 5);
  assert.throws(() => validateCanonicalLineup([...active.slice(0, 4), active[0]!]), { code: 'INVALID_LINEUP' });
  assert.throws(() => validateCanonicalLineup([...active.slice(0, 4), 'step-usdc']), { code: 'PAIR_UNAVAILABLE' });
  assert.throws(() => validateCanonicalLineup(['unknown-a', 'unknown-b', 'unknown-c', 'unknown-d', 'unknown-e']), { code: 'UNKNOWN_PAIR' });
});

async function temporaryLobby(): Promise<{ store: LobbyStore; file: string; cleanup: () => Promise<void> }> {
  await mkdir('data', { recursive: true });
  const dir = await mkdtemp(resolve('data/test-lobby-'));
  const file = resolve(dir, 'lobby.json');
  return { store: await LobbyStore.open(file, 11, 6, testStake, testOracle), file, cleanup: () => rm(dir, { recursive: true, force: true }) };
}

test('join, readiness, lock, eliminated actions and persistence are authoritative', async () => {
  const { store, file, cleanup } = await temporaryLobby();
  try {
    const seen: number[] = [];
    const unsubscribe = store.subscribe(snapshot => seen.push(snapshot.version));
    let snapshot = store.snapshot();
    for (let index = 1; index <= 6; index++) snapshot = await store.join(`wallet${index}`, snapshot.version, `signature-${index}`);
    assert.equal(snapshot.players.length, 6);
    await assert.rejects(() => store.join('wallet1', snapshot.version, 'duplicate'), { code: 'ALREADY_JOINED' });
    for (let index = 1; index <= 5; index++) snapshot = await store.setReady(`wallet${index}`, true, snapshot.version);
    assert.equal(snapshot.phase, 'open');
    snapshot = await store.setReady('wallet6', true, snapshot.version);
    assert.equal(snapshot.phase, 'portfolio-lock');
    await assert.rejects(() => store.join('late', snapshot.version, 'late-signature'), { code: 'LOBBY_LOCKED' });
    snapshot = await store.markEliminated('wallet1', snapshot.version);
    await assert.rejects(() => store.setReady('wallet1', false, snapshot.version), { code: 'LOBBY_LOCKED' });
    unsubscribe();
    assert.equal(seen.at(-1), snapshot.version);
    const reopened = await LobbyStore.open(file, 11, 6, testStake, testOracle);
    assert.deepEqual(reopened.snapshot().players, snapshot.players);
    assert.deepEqual(reopened.snapshot().eliminatedWallets, ['wallet1']);
  } finally { await cleanup(); }
});

test('concurrent joins with one version cannot both claim a slot', async () => {
  const { store, cleanup } = await temporaryLobby();
  try {
    const results = await Promise.allSettled([store.join('a', 0, 'a-signature'), store.join('b', 0, 'b-signature')]);
    assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
    assert.equal(results.filter(result => result.status === 'rejected').length, 1);
    assert.equal(store.snapshot().players.length, 1);
    await store.join('c', store.snapshot().version, 'c-signature');
    assert.equal(store.snapshot().players.length, 2);
  } finally { await cleanup(); }
});

test('five-pair lineup locks are authoritative, immutable and persistent', async () => {
  const { store, file, cleanup } = await temporaryLobby();
  try {
    let snapshot = store.snapshot();
    for (let index = 1; index <= 6; index++) snapshot = await store.join(`lineup-wallet-${index}`, snapshot.version, `lineup-signature-${index}`);
    for (let index = 1; index <= 6; index++) snapshot = await store.setReady(`lineup-wallet-${index}`, true, snapshot.version);
    assert.equal(snapshot.phase, 'portfolio-lock');
    const draft = PAIR_CATALOG.filter(pair => pair.status === 'active').slice(0, 5).map(pair => pair.id);
    snapshot = await store.lockLineup('lineup-wallet-1', draft, snapshot.version);
    draft[0] = 'wif-sol';
    assert.deepEqual(snapshot.lineups['lineup-wallet-1'], ['sol-usdc', 'sol-usdt', 'btc-usdc', 'eth-usdc', 'jup-sol']);
    await assert.rejects(() => store.lockLineup('lineup-wallet-1', draft, snapshot.version), { code: 'LINEUP_LOCKED' });
    await assert.rejects(() => store.lockLineup('lineup-wallet-2', ['sol-usdc', 'sol-usdt'], snapshot.version), { code: 'INVALID_LINEUP' });
    for (let index = 2; index <= 6; index++) snapshot = await store.lockLineup(`lineup-wallet-${index}`, draft, snapshot.version);
    assert.equal(snapshot.startPriceSnapshot?.source, 'test-oracle');
    snapshot = await store.captureEndPrices(snapshot.version, 2000);
    assert.equal(snapshot.endPriceSnapshot?.source, 'test-oracle');
    await assert.rejects(() => store.captureEndPrices(snapshot.version, 3000), { code: 'PRICE_LOCKED' });
    const reopened = await LobbyStore.open(file, 11, 6, testStake, testOracle);
    assert.deepEqual(reopened.snapshot().lineups['lineup-wallet-1'], snapshot.lineups['lineup-wallet-1']);
  } finally { await cleanup(); }
});

test('wallet sign-in verifies ownership and rejects replays', () => {
  const auth = new WalletAuth();
  const key = nacl.sign.keyPair();
  const wallet = bs58.encode(key.publicKey);
  const challenge = auth.challenge(wallet, 'localhost:3000', 1000);
  const signature = bs58.encode(nacl.sign.detached(new TextEncoder().encode(challenge.message), key.secretKey));
  const token = auth.verify(wallet, signature, 1001);
  assert.equal(auth.walletFor(token, 1002), wallet);
  assert.throws(() => auth.verify(wallet, signature, 1002), { code: 'CHALLENGE_EXPIRED' });
  auth.logout(token);
  assert.equal(auth.walletFor(token), null);
  assert.throws(() => auth.challenge('not-a-wallet', 'localhost'), { code: 'INVALID_WALLET' });
});

test('two authenticated HTTP sessions share roster updates through SSE', async () => {
  const { store, cleanup } = await temporaryLobby();
  const auth = new WalletAuth();
  const server = createAppServer({ lobby: store, auth, distDir: resolve('dist'),
    balanceFor: async () => ({ sol: '1.0000', testUsdc: '0.00', network: 'devnet' }),
    verifyDeposit: async (_wallet, signature) => { if (signature !== 'deposit-one') throw new Error('bad deposit'); } });
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Missing test port');
  const base = `http://127.0.0.1:${address.port}`;
  const streamAbort = new AbortController();
  try {
    async function signIn(): Promise<{ wallet: string; cookie: string }> {
      const key = nacl.sign.keyPair();
      const wallet = bs58.encode(key.publicKey);
      const challenge = await (await fetch(`${base}/api/challenge?wallet=${wallet}`)).json() as { message: string };
      const signature = bs58.encode(nacl.sign.detached(new TextEncoder().encode(challenge.message), key.secretKey));
      const response = await fetch(`${base}/api/session`, { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ wallet, signature }) });
      assert.equal(response.status, 200);
      return { wallet, cookie: response.headers.get('set-cookie')!.split(';')[0]! };
    }
    const first = await signIn();
    const second = await signIn();
    const stream = await fetch(`${base}/api/lobby/events`, { headers: { cookie: first.cookie }, signal: streamAbort.signal });
    assert.equal(stream.status, 200);
    const reader = stream.body!.getReader();
    await reader.read(); // initial snapshot
    const initial = store.snapshot();
    const joined = await fetch(`${base}/api/lobby/join`, { method: 'POST', headers: { cookie: second.cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ expectedVersion: initial.version, depositSignature: 'deposit-one' }) });
    assert.equal(joined.status, 200);
    const update = new TextDecoder().decode((await reader.read()).value);
    assert.match(update, /event: snapshot/);
    assert.match(update, new RegExp(second.wallet));
    const duplicate = await fetch(`${base}/api/lobby/join`, { method: 'POST', headers: { cookie: second.cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ expectedVersion: store.snapshot().version, depositSignature: 'deposit-one' }) });
    assert.equal(duplicate.status, 409);
    const unauthorized = await fetch(`${base}/api/lobby/ready`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    assert.equal(unauthorized.status, 401);
    const balance = await fetch(`${base}/api/balance`, { headers: { cookie: first.cookie } });
    assert.equal((await balance.json() as { network: string }).network, 'devnet');
  } finally {
    streamAbort.abort();
    server.closeAllConnections();
    await new Promise<void>(done => server.close(() => done()));
    await cleanup();
  }
});
