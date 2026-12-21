import { useEffect, useState } from 'react';
import bs58 from 'bs58';
import { catalogSnapshot } from '../game/pairs.js';
import { Button, PlayerToken } from './components.js';

type InjectedWallet = {
  isPhantom?: boolean;
  isSolflare?: boolean;
  publicKey?: { toBase58(): string };
  connect(): Promise<unknown>;
  disconnect(): Promise<void>;
  signMessage(message: Uint8Array): Promise<{ signature: Uint8Array } | Uint8Array>;
  on?(event: string, listener: () => void): void;
  off?(event: string, listener: () => void): void;
};

declare global {
  interface Window {
    phantom?: { solana?: InjectedWallet };
    solana?: InjectedWallet;
    solflare?: InjectedWallet;
  }
}

type LobbySnapshot = {
  version: number;
  phase: 'open' | 'portfolio-lock';
  players: { wallet: string; ready: boolean; joinedAtMs: number }[];
  eliminatedWallets: string[];
  capacity: number;
  minPlayers: number;
  entry: 'free';
  pairs: PairDefinition[];
  lineups: Record<string, string[]>;
};
type PairDefinition = { id: string; displayName: string; base: string; quote: string; status: 'active' | 'unavailable'; unavailableReason?: string };
const isDemoMode = import.meta.env.VITE_DEMO_MODE === 'true' || import.meta.env.VITE_APP_STAGE === 'vercel-demo';
const apiBase = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');
const sessionTokenKey = 'gettat_session_token';
const demoLobby: LobbySnapshot = {
  version: 0,
  phase: 'portfolio-lock',
  players: [
    { wallet: 'DemoPlayer111111111111111111111111111111111', ready: true, joinedAtMs: 1_700_000_000_000 },
    { wallet: 'DemoPlayer222222222222222222222222222222222', ready: true, joinedAtMs: 1_700_000_001_000 },
    { wallet: 'DemoPlayer333333333333333333333333333333333', ready: true, joinedAtMs: 1_700_000_002_000 },
    { wallet: 'DemoPlayer444444444444444444444444444444444', ready: true, joinedAtMs: 1_700_000_003_000 },
    { wallet: 'DemoPlayer555555555555555555555555555555555', ready: true, joinedAtMs: 1_700_000_004_000 },
    { wallet: 'DemoPlayer666666666666666666666666666666666', ready: true, joinedAtMs: 1_700_000_005_000 },
  ],
  eliminatedWallets: [],
  capacity: 11,
  minPlayers: 6,
  entry: 'free',
  pairs: catalogSnapshot(),
  lineups: {},
};

async function api<T>(path: string, options?: RequestInit): Promise<T> {
  const requestHeaders = new Headers(options?.headers);
  const token = localStorage.getItem(sessionTokenKey);
  if (token) requestHeaders.set('authorization', `Bearer ${token}`);
  const response = await fetch(`${apiBase}${path}`, { credentials: 'include', ...options, headers: requestHeaders });
  const data = await response.json();
  if (!response.ok) throw new Error(data.message || `Request failed (${response.status})`);
  return data as T;
}

function walletProvider(kind: 'phantom' | 'solflare'): InjectedWallet | undefined {
  if (kind === 'phantom') return window.phantom?.solana || (window.solana?.isPhantom ? window.solana : undefined);
  return window.solflare?.isSolflare ? window.solflare : undefined;
}

function shortWallet(wallet: string): string { return `${wallet.slice(0, 4)}…${wallet.slice(-4)}`; }

export function LobbyPanel() {
  const [wallet, setWallet] = useState<string | null>(null);
  const [provider, setProvider] = useState<InjectedWallet | null>(null);
  const [lobby, setLobby] = useState<LobbySnapshot | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('Loading lobby…');
  const [draftLineup, setDraftLineup] = useState<string[]>([]);

  useEffect(() => {
    if (isDemoMode) {
      setLobby(demoLobby);
      setMessage('Seeded preview lobby ready. Wallet and token actions are disabled in demo mode.');
      return undefined;
    }
    let cancelled = false;
    Promise.all([api<{ wallet: string | null }>('/api/me'), api<LobbySnapshot>('/api/lobby')])
      .then(([session, snapshot]) => { if (!cancelled) {
        setWallet(session.wallet); setLobby(snapshot);
        if (session.wallet) setDraftLineup(snapshot.lineups[session.wallet] || []);
        setMessage(session.wallet ? 'Wallet session restored.' : '');
      } })
      .catch(() => { if (!cancelled) setMessage('Lobby is unavailable. Start the API server and refresh.'); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!wallet) return;
    const token = localStorage.getItem(sessionTokenKey);
    const events = new EventSource(`${apiBase}/api/lobby/events${token ? `?token=${encodeURIComponent(token)}` : ''}`);
    events.addEventListener('snapshot', event => setLobby(JSON.parse((event as MessageEvent).data) as LobbySnapshot));
    return () => events.close();
  }, [wallet]);

  async function connect(kind: 'phantom' | 'solflare') {
    const injected = walletProvider(kind);
    if (!injected) { setMessage(`${kind === 'phantom' ? 'Phantom' : 'Solflare'} wallet was not found in this browser.`); return; }
    if (!injected.signMessage) { setMessage('This wallet cannot sign a login message.'); return; }
    setBusy(true); setMessage('Waiting for wallet approval…');
    try {
      await injected.connect();
      const address = injected.publicKey?.toBase58();
      if (!address) throw new Error('Wallet did not return an address');
      const challenge = await api<{ message: string }>(`/api/challenge?wallet=${encodeURIComponent(address)}`);
      const signed = await injected.signMessage(new TextEncoder().encode(challenge.message));
      const signature = signed instanceof Uint8Array ? signed : signed.signature;
      const session = await api<{ wallet: string; token: string }>('/api/session', { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ wallet: address, signature: bs58.encode(signature) }) });
      localStorage.setItem(sessionTokenKey, session.token);
      setProvider(injected); setWallet(address); setMessage('Wallet connected. You can join the demo lobby.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Wallet connection was declined.'); }
    finally { setBusy(false); }
  }

  async function disconnect() {
    setBusy(true);
    try {
      await api('/api/logout', { method: 'POST' });
      localStorage.removeItem(sessionTokenKey);
      try { await provider?.disconnect(); } catch { /* The server session is already closed. */ }
      setProvider(null); setWallet(null); setMessage('Wallet disconnected.');
    } catch { setMessage('Could not disconnect. Please retry.'); }
    finally { setBusy(false); }
  }

  async function action(path: 'join' | 'ready', ready?: boolean) {
    if (!lobby) return;
    setBusy(true); setMessage('Updating lobby…');
    try {
      const snapshot = await api<LobbySnapshot>(`/api/lobby/${path}`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ expectedVersion: lobby.version, ...(ready === undefined ? {} : { ready }) }),
      });
      setLobby(snapshot); setMessage(path === 'join' ? 'You joined the free lobby.' : ready ? 'You are ready.' : 'Ready state removed.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Lobby action failed.');
      api<LobbySnapshot>('/api/lobby').then(setLobby).catch(() => undefined);
    } finally { setBusy(false); }
  }

  async function lockLineup() {
    if (!lobby || !wallet) return;
    if (draftLineup.length !== 5) { setMessage('Choose exactly five available pairs first.'); return; }
    setBusy(true); setMessage('Locking your five-pair portfolio…');
    try {
      const snapshot = await api<LobbySnapshot>('/api/lobby/lineup', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ expectedVersion: lobby.version, pairIds: draftLineup }),
      });
      setLobby(snapshot); setDraftLineup(snapshot.lineups[wallet] || draftLineup); setMessage('Portfolio locked. Your lineup is now immutable.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Portfolio lock failed.');
      api<LobbySnapshot>('/api/lobby').then(setLobby).catch(() => undefined);
    } finally { setBusy(false); }
  }

  const ownPlayer = lobby?.players.find(player => player.wallet === wallet);
  const locked = lobby?.phase === 'portfolio-lock';
  const lockedLineup = wallet ? lobby?.lineups[wallet] : undefined;

  return (
    <section className="lobby-section section-pad" id="lobby" aria-labelledby="lobby-title" aria-busy={!lobby || busy}>
      <div className="page-width">
        <div className="section-heading">
          <div><span className="eyebrow">LIVE LOBBY / FREE ENTRY</span><h2 id="lobby-title">Enter the circle.</h2>
            <p>Connect a wallet to identify yourself, join for free, and see other players arrive in real time.</p></div>
          <span className="count-pill">{lobby?.players.length ?? 0} / {lobby?.capacity ?? 11} PLAYERS</span>
        </div>
        <div className="lobby-layout">
          <div className="lobby-card panel">
            <span className="eyebrow">YOUR WALLET</span>
            {wallet ? (
              <>
                <strong className="lobby-card__address" title={wallet}>{shortWallet(wallet)}</strong>
                <p className="lobby-card__note">Free entry. Your wallet signs only an authentication message; no tokens move.</p>
                {!ownPlayer && !locked && <Button disabled={busy || !lobby} onClick={() => action('join')}>Join lobby for free</Button>}
                {ownPlayer && !locked && <Button disabled={busy} tone={ownPlayer.ready ? 'outline' : 'primary'} onClick={() => action('ready', !ownPlayer.ready)}>
                  {ownPlayer.ready ? 'Cancel ready' : 'I’m ready'}</Button>}
                {ownPlayer && locked && <span className="lobby-card__locked">Lobby locked · portfolio selection is next</span>}
                <Button tone="quiet" disabled={busy} onClick={disconnect}>Disconnect wallet</Button>
              </>
            ) : isDemoMode ? (
              <div className="demo-mode-callout" role="note"><strong>SEEDED DEMO MODE</strong><span>This preview is read-only. Follow the round panels below without connecting a wallet or moving tokens.</span></div>
            ) : (
              <>
                <h3>Connect to join.</h3>
                <p className="lobby-card__note">A signature proves wallet ownership. Signing in never moves tokens.</p>
                <div className="wallet-options"><Button disabled={busy} onClick={() => connect('phantom')}>Connect Phantom</Button>
                  <Button tone="outline" disabled={busy} onClick={() => connect('solflare')}>Connect Solflare</Button></div>
              </>
            )}
            <p className="lobby-card__feedback" role="status" aria-live="polite">{message}</p>
          </div>
          <div className="roster-card panel">
            <div className="roster-card__heading"><span className="eyebrow">PLAYER ROSTER / LIVE</span>
              <span className={`roster-card__phase${locked ? ' roster-card__phase--locked' : ''}`}>{locked ? 'PORTFOLIO LOCK' : 'OPEN'}</span></div>
            <p>At least {lobby?.minPlayers ?? 6} players must join. When everyone is ready, the lobby closes to new wallets.</p>
            <ol className="roster-list">
              {!lobby && <li className="roster-list__loading"><span className="loading-spinner" aria-hidden="true" /> Loading live roster…</li>}
              {lobby?.players.map((player, index) => (
                <li key={player.wallet}><span className="roster-list__number">{String(index + 1).padStart(2, '0')}</span>
                  <PlayerToken initials={player.wallet.slice(0, 2).toUpperCase()} name={player.wallet} tone={player.wallet === wallet ? 'blue' : 'ink'} />
                  <span className="roster-list__wallet" title={player.wallet}>{player.wallet === wallet ? 'YOU' : shortWallet(player.wallet)}</span>
                  <span className={`roster-list__ready${player.ready ? ' roster-list__ready--yes' : ''}`}>{player.ready ? 'READY' : 'WAITING'}</span>
                </li>
              ))}
              {lobby && !lobby.players.length && <li className="roster-list__empty">No players yet. Be first in the circle.</li>}
            </ol>
          </div>
        </div>
        {wallet && ownPlayer && <div className="portfolio-lock-card panel">
          <div className="section-heading portfolio-lock-card__heading">
            <div><span className="eyebrow">PORTFOLIO / FIVE PAIRS</span><h3>Build your lineup.</h3>
              <p>{lockedLineup ? 'Locked snapshots are used for overlap scoring. Pair order never matters.' : locked ? 'Choose five active pairs, review them, and lock before the first call.' : 'When the lobby is ready, you will choose five active pairs.'}</p></div>
            <span className="count-pill">{lockedLineup?.length ?? draftLineup.length} / 05 SELECTED</span>
          </div>
          {lockedLineup ? <ol className="locked-lineup-list">{lockedLineup.map((id, index) => <li key={id}><span>{String(index + 1).padStart(2, '0')}</span><strong>{lobby?.pairs.find(pair => pair.id === id)?.displayName ?? id}</strong><em>LOCKED</em></li>)}</ol> : <>
            <div className="live-pair-grid">{lobby?.pairs.map(pair => {
              const selected = draftLineup.includes(pair.id);
              return <button key={pair.id} type="button" className={`live-pair${selected ? ' live-pair--selected' : ''}${pair.status === 'unavailable' ? ' live-pair--unavailable' : ''}`} disabled={!locked || busy || (draftLineup.length === 5 && !selected) || pair.status === 'unavailable'} onClick={() => setDraftLineup(current => selected ? current.filter(id => id !== pair.id) : [...current, pair.id])}>
                <span>{pair.base} / {pair.quote}</span><strong>{pair.displayName}</strong>{pair.status === 'unavailable' && <small>{pair.unavailableReason}</small>}
              </button>;
            })}</div>
            <div className="portfolio-lock-card__actions"><Button disabled={!locked || busy || draftLineup.length !== 5} onClick={lockLineup}>{locked ? 'Lock five-pair portfolio' : 'Waiting for lobby readiness'}</Button><span>{draftLineup.length}/5 selected · unavailable pairs cannot be locked</span></div>
          </>}
        </div>}
      </div>
    </section>
  );
}
