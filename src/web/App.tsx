import { useEffect, useMemo, useRef, useState } from 'react';
import bs58 from 'bs58';
import { WalletConnectWalletAdapter } from '@walletconnect/solana-adapter';
import { WalletAdapterNetwork } from '@solana/wallet-adapter-base';
import { Button, BrandLogo, Card, EmptyState, PageIntro, PlayerAvatar, StatusPill } from './components.js';
import arenaArtwork from './assets/mingle-arena.webp';
import portalArtwork from './assets/mingle-portal.webp';
import finalRevealArtwork from './assets/mingle-final-reveal.webp';

type PairDefinition = { id: string; displayName: string; base: string; quote: string; status: 'active' | 'unavailable'; unavailableReason?: string };
type MarketPair = { id: string; price: number; change24h: number };
type MarketSnapshot = { source: string; observedAt: number; pairs: MarketPair[] };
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
type LiveMatchSnapshot = {
  match: { id: string; phase: 'entry' | 'round-1' | 'round-2' | 'final' | 'cancelled'; round: number; calledSize: number | null; eligibleWallets: string[]; deadlineMs: number | null; version: number; result?: { winnerWallets?: string[]; winnerRoomId?: string; pot?: number } | null } | null;
  entrants: { wallet: string; lineup: string[]; status: string }[];
  requests: { wallet: string; roomId: string }[];
  myRequest: string | null;
  rooms: { id: string; applicants: string[]; survivors: string[]; eliminated: string[]; status: string }[];
  eliminatedWallets?: string[];
  survivors?: string[];
};
type Signer = {
  signMessage?: (message: Uint8Array) => Promise<Uint8Array | { signature: Uint8Array }>;
  disconnect?: () => Promise<void>;
};
type InjectedWallet = Signer & {
  isPhantom?: boolean;
  isSolflare?: boolean;
  publicKey?: { toBase58(): string };
  connect(): Promise<unknown>;
};
type Route = 'home' | 'lobby' | 'portfolio' | 'match' | 'results';

declare global {
  interface Window {
    phantom?: { solana?: InjectedWallet };
    solana?: InjectedWallet;
    solflare?: InjectedWallet;
  }
  interface ImportMetaEnv { readonly VITE_WALLETCONNECT_PROJECT_ID?: string }
}

const apiBase = (import.meta.env.VITE_API_BASE_URL ?? (import.meta.env.DEV ? '' : 'https://qldhoimqdxwuaylvvlmz.supabase.co/functions/v1/gettat-api')).replace(/\/$/, '');
const sessionTokenKey = 'mingle_session_token';
const legacySessionTokenKey = 'gettat_session_token';
const walletConnectProjectId = (import.meta.env.VITE_WALLETCONNECT_PROJECT_ID || '').trim();
const navigation: { path: string; label: string; route: Route }[] = [
  { path: '/', label: 'Home', route: 'home' },
  { path: '/lobby', label: 'Lobby', route: 'lobby' },
  { path: '/portfolio', label: 'Portfolio', route: 'portfolio' },
  { path: '/match', label: 'Match', route: 'match' },
  { path: '/results', label: 'Results', route: 'results' },
];

function routeFromPath(pathname: string): Route {
  const path = pathname.replace(/\/$/, '') || '/';
  return navigation.find(item => item.path === path)?.route || 'home';
}

function readToken(): string | null {
  const current = localStorage.getItem(sessionTokenKey);
  if (current) return current;
  const old = localStorage.getItem(legacySessionTokenKey);
  if (old) { localStorage.setItem(sessionTokenKey, old); localStorage.removeItem(legacySessionTokenKey); }
  return old;
}

async function api<T>(path: string, options?: RequestInit): Promise<T> {
  const requestHeaders = new Headers(options?.headers);
  const token = readToken();
  if (token) requestHeaders.set('authorization', 'Bearer ' + token);
  const response = await fetch(apiBase + path, { credentials: apiBase ? 'omit' : 'include', ...options, headers: requestHeaders });
  let data: { message?: string };
  try { data = await response.json() as { message?: string }; }
  catch { throw new Error('Mingle API returned an invalid response. Please try again shortly.'); }
  if (!response.ok) throw new Error(data.message || 'Request failed (' + response.status + ')');
  return data as T;
}

function shortWallet(wallet: string): string { return wallet.slice(0, 4) + '…' + wallet.slice(-4); }
function walletProvider(kind: 'phantom' | 'solflare'): InjectedWallet | undefined {
  if (kind === 'phantom') return window.phantom?.solana || (window.solana?.isPhantom ? window.solana : undefined);
  return window.solflare || (window.solana?.isSolflare ? window.solana : undefined);
}

function addressFromWallet(value: unknown): string | undefined {
  if (value && typeof value === 'object' && 'toBase58' in value && typeof (value as { toBase58?: unknown }).toBase58 === 'function') {
    return (value as { toBase58(): string }).toBase58();
  }
  if (value && typeof value === 'object' && 'publicKey' in value) {
    return addressFromWallet((value as { publicKey?: unknown }).publicKey);
  }
  return undefined;
}

export default function App() {
  const [route, setRoute] = useState<Route>(() => routeFromPath(window.location.pathname));
  const [wallet, setWallet] = useState<string | null>(null);
  const [points, setPoints] = useState<number | null>(null);
  const [lobby, setLobby] = useState<LobbySnapshot | null>(null);
  const [liveMatch, setLiveMatch] = useState<LiveMatchSnapshot | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [pageError, setPageError] = useState('');
  const [draftLineup, setDraftLineup] = useState<string[]>([]);
  const [market, setMarket] = useState<MarketSnapshot | null>(null);
  const [marketError, setMarketError] = useState('');
  const [walletPickerOpen, setWalletPickerOpen] = useState(false);
  const signerRef = useRef<Signer | null>(null);

  const ownPlayer = lobby?.players.find(player => player.wallet === wallet);
  const lockedLineup = wallet ? lobby?.lineups[wallet] : undefined;
  const readyCount = lobby?.players.filter(player => player.ready).length ?? 0;
  const activePairs = useMemo(() => lobby?.pairs.filter(pair => pair.status === 'active') || [], [lobby]);

  useEffect(() => {
    let active = true;
    const load = () => api<MarketSnapshot>('/api/market').then(data => {
      if (active) { setMarket(data); setMarketError(''); }
    }).catch(() => { if (active) setMarketError('Live prices are unavailable. Try again shortly.'); });
    load();
    const timer = window.setInterval(load, 20_000);
    return () => { active = false; window.clearInterval(timer); };
  }, []);

  useEffect(() => {
    const onPopState = () => setRoute(routeFromPath(window.location.pathname));
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.all([api<{ wallet: string | null; points: number | null }>('/api/me'), api<LobbySnapshot>('/api/lobby')])
      .then(([session, snapshot]) => {
        if (cancelled) return;
        setWallet(session.wallet);
        setPoints(session.points);
        setLobby(snapshot);
        setPageError('');
        if (session.wallet) setDraftLineup(readDraft(session.wallet, snapshot));
      })
      .catch(error => { if (!cancelled) setPageError(error instanceof Error ? error.message : 'Mingle could not load.'); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!wallet) return;
    const token = readToken();
    const events = new EventSource(apiBase + '/api/lobby/events' + (token ? '?token=' + encodeURIComponent(token) : ''));
    events.addEventListener('snapshot', event => {
      try {
        const snapshot = JSON.parse((event as MessageEvent).data) as LobbySnapshot;
        setLobby(snapshot);
        setDraftLineup(current => snapshot.lineups[wallet] || current);
      } catch { setPageError('A live lobby update could not be read. Refresh the page to reconnect.'); }
    });
    events.onerror = () => { /* EventSource reconnects automatically. */ };
    return () => events.close();
  }, [wallet]);

  function navigate(path: string) {
    if (window.location.pathname !== path) window.history.pushState({}, '', path);
    setRoute(routeFromPath(path));
    setMessage('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function readDraft(address: string, snapshot: LobbySnapshot): string[] {
    const saved = localStorage.getItem('mingle_draft_' + address);
    if (saved) {
      try { const parsed = JSON.parse(saved) as unknown; if (Array.isArray(parsed)) return parsed.filter((id): id is string => typeof id === 'string'); } catch { /* Start with the saved server lineup below. */ }
    }
    return snapshot.lineups[address] || [];
  }

  async function refreshLobby() {
    const snapshot = await api<LobbySnapshot>('/api/lobby');
    setLobby(snapshot);
    return snapshot;
  }

  async function refreshMatch() {
    const snapshot = await api<LiveMatchSnapshot>('/api/match/current');
    setLiveMatch(snapshot);
    return snapshot;
  }

  useEffect(() => {
    let active = true;
    const load = () => refreshMatch().catch(() => undefined);
    load();
    const timer = window.setInterval(() => { if (active) load(); }, 5_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [wallet]);

  async function signIn(address: string, signer: Signer) {
    if (!signer.signMessage) throw new Error('This wallet does not support message signing. Choose Phantom, Solflare, or another compatible Solana wallet.');
    setBusy(true);
    setMessage('Approve the sign-in message in your wallet. It does not move tokens.');
    try {
      const challenge = await api<{ message: string }>('/api/challenge?wallet=' + encodeURIComponent(address));
      const signed = await signer.signMessage(new TextEncoder().encode(challenge.message));
      const signature = signed instanceof Uint8Array ? signed : signed.signature;
      const session = await api<{ wallet: string; token: string; points: number }>('/api/session', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ wallet: address, signature: bs58.encode(signature) }),
      });
      localStorage.setItem(sessionTokenKey, session.token);
      signerRef.current = signer;
      setWallet(session.wallet);
      setPoints(session.points);
      const snapshot = await refreshLobby();
      setDraftLineup(readDraft(session.wallet, snapshot));
      setMessage('Wallet connected. Your session is ready.');
      setWalletPickerOpen(false);
      setPageError('');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Wallet sign-in failed.'); }
    finally { setBusy(false); }
  }

  async function connectInjected(kind: 'phantom' | 'solflare') {
    const provider = walletProvider(kind);
    const name = kind === 'phantom' ? 'Phantom' : 'Solflare';
    if (!provider) { setMessage(name + ' was not found in this browser. Use WalletConnect to connect a mobile wallet.'); return; }
    if (!provider.signMessage) { setMessage(name + ' does not support signing a login message in this browser.'); return; }
    setBusy(true);
    try {
      const connection = await provider.connect();
      const address = addressFromWallet(provider.publicKey) || addressFromWallet(connection);
      if (!address) throw new Error(name + ' did not return a wallet address.');
      await signIn(address, provider);
    } catch (error) { setMessage(error instanceof Error ? error.message : name + ' connection was declined.'); }
    finally { setBusy(false); }
  }

  async function connectWalletConnect() {
    if (!walletConnectProjectId) {
      setMessage('WalletConnect needs a Project ID. Set VITE_WALLETCONNECT_PROJECT_ID in the Vercel project environment to enable mobile wallet linking.');
      return;
    }
    setBusy(true);
    setMessage('Opening WalletConnect. Scan the QR code with your Solana wallet.');
    let adapter: WalletConnectWalletAdapter | null = null;
    try {
      adapter = new WalletConnectWalletAdapter({ network: WalletAdapterNetwork.Devnet, options: { projectId: walletConnectProjectId } });
      await adapter.connect();
      const address = adapter.publicKey?.toBase58();
      if (!address) throw new Error('WalletConnect did not return a Solana address.');
      signerRef.current = adapter;
      await signIn(address, adapter);
    } catch (error) {
      try { await adapter?.disconnect(); } catch { /* The user may already have closed the WalletConnect sheet. */ }
      setMessage(error instanceof Error ? error.message : 'WalletConnect could not connect.');
    } finally { setBusy(false); }
  }

  async function disconnect() {
    setBusy(true);
    try {
      await api('/api/logout', { method: 'POST' });
      localStorage.removeItem(sessionTokenKey);
      try { await signerRef.current?.disconnect?.(); } catch { /* The server session has already been closed. */ }
      signerRef.current = null;
      setWallet(null);
      setPoints(null);
      setMessage('Wallet disconnected.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Could not disconnect. Please retry.'); }
    finally { setBusy(false); }
  }

  async function enterMatch() {
    setBusy(true); setMessage('Entering the live match…');
    try {
      const snapshot = await api<LiveMatchSnapshot>('/api/match/enter', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
      setLiveMatch(snapshot); setMessage('You are entered. Waiting for the match to start.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Could not enter the match.'); }
    finally { setBusy(false); }
  }

  async function chooseRoom(roomId: string) {
    setBusy(true); setMessage(`Committing to Room ${roomId}…`);
    try {
      const snapshot = await api<LiveMatchSnapshot>('/api/match/room', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ roomId }) });
      setLiveMatch(snapshot); setMessage('Room choice locked. The doors close when every eligible player commits.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Room choice could not be submitted.'); }
    finally { setBusy(false); }
  }

  async function lobbyAction(action: 'join' | 'ready', ready?: boolean) {
    if (!lobby) return;
    setBusy(true);
    setMessage(action === 'join' ? 'Joining the lobby…' : 'Updating your ready status…');
    try {
      const snapshot = await api<LobbySnapshot>('/api/lobby/' + action, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ expectedVersion: lobby.version, ...(ready === undefined ? {} : { ready }) }),
      });
      setLobby(snapshot);
      setMessage(action === 'join' ? 'You joined the free lobby.' : ready ? 'You are marked ready.' : 'You are no longer marked ready.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'The lobby could not be updated.');
      refreshLobby().catch(() => undefined);
    } finally { setBusy(false); }
  }

  async function leaveLobby() {
    setBusy(true); setMessage('Leaving the lobby…');
    try {
      const snapshot = await api<LobbySnapshot>('/api/lobby/leave', { method: 'POST' });
      setLobby(snapshot); setDraftLineup([]); setMessage('You left the lobby. You can join again when you are ready.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'You could not leave the lobby.'); }
    finally { setBusy(false); }
  }

  async function startNewGame() {
    setBusy(true); setMessage('Opening a fresh lobby…');
    try {
      const snapshot = await api<LobbySnapshot>('/api/lobby/new', { method: 'POST' });
      setLobby(snapshot); setDraftLineup([]); setLiveMatch({ match: null, requests: [], rooms: [], entrants: [], myRequest: null }); setMessage('Fresh lobby opened. Choose a new lineup to play again.'); navigate('/lobby');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'A new lobby could not be opened.'); }
    finally { setBusy(false); }
  }

  function togglePair(id: string) {
    if (lockedLineup) return;
    const pair = lobby?.pairs.find(item => item.id === id);
    if (!pair || pair.status !== 'active') return;
    const next = draftLineup.includes(id)
      ? draftLineup.filter(pairId => pairId !== id)
      : draftLineup.length < 5 ? [...draftLineup, id] : draftLineup;
    setDraftLineup(next);
    if (wallet) localStorage.setItem('mingle_draft_' + wallet, JSON.stringify(next));
  }

  async function lockLineup() {
    if (!lobby || !wallet) return;
    if (draftLineup.length !== 5) { setMessage('Choose exactly five active pairs before locking.'); return; }
    setBusy(true);
    setMessage('Locking your virtual portfolio…');
    try {
      const snapshot = await api<LobbySnapshot>('/api/lobby/lineup', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ expectedVersion: lobby.version, pairIds: draftLineup }),
      });
      setLobby(snapshot);
      setDraftLineup(snapshot.lineups[wallet] || draftLineup);
      setMessage('Portfolio locked. Pair choices are now fixed for this lobby.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'The portfolio could not be locked.');
      refreshLobby().catch(() => undefined);
    } finally { setBusy(false); }
  }

  const activePageLabel = navigation.find(item => item.route === route)?.label || 'Home';
  return <div className="app-shell">
    <a className="skip-link" href="#main-content">Skip to content</a>
    <header className="site-header">
      <div className="site-header__inner page-width">
        <a className="brand-link" href="/" aria-label="Mingle home" onClick={event => { event.preventDefault(); navigate('/'); }}><BrandLogo /></a>
        <nav className="site-nav" aria-label="Main navigation">
          {navigation.slice(1).map(item => <a key={item.path} href={item.path} aria-current={route === item.route ? 'page' : undefined} onClick={event => { event.preventDefault(); navigate(item.path); }}>{item.label}</a>)}
        </nav>
        <div className="header-account">
          {wallet ? <><span className="wallet-chip"><span className="wallet-chip__dot" />{shortWallet(wallet)}</span><span className="points-chip">{points ?? '—'} Points</span><Button tone="quiet" disabled={busy} onClick={disconnect}>Disconnect</Button></> : <Button className="header-connect" disabled={busy} onClick={() => setWalletPickerOpen(true)}>Connect wallet</Button>}
        </div>
      </div>
    </header>

    <main key={route} id="main-content" className="page-width page-transition" data-page={route}>
      {pageError && <div className="global-alert" role="alert"><strong>Could not load Mingle.</strong><span>{pageError}</span><Button tone="secondary" onClick={() => { setPageError(''); refreshLobby().catch(error => setPageError(error instanceof Error ? error.message : 'Refresh failed.')); }}>Retry</Button></div>}
      {route === 'home' && <HomePage lobby={lobby} readyCount={readyCount} navigate={navigate} />}
      {route === 'lobby' && <LobbyPage lobby={lobby} wallet={wallet} ownPlayer={ownPlayer} readyCount={readyCount} busy={busy} message={message} connectInjected={connectInjected} connectWalletConnect={connectWalletConnect} onJoin={() => lobbyAction('join')} onReady={ready => lobbyAction('ready', ready)} onLeave={leaveLobby} navigate={navigate} />}
      {route === 'portfolio' && <PortfolioPage lobby={lobby} wallet={wallet} ownPlayer={ownPlayer} lockedLineup={lockedLineup} draftLineup={draftLineup} busy={busy} message={message} market={market} marketError={marketError} togglePair={togglePair} lockLineup={lockLineup} navigate={navigate} onConnect={() => setWalletPickerOpen(true)} />}
      {route === 'match' && <MatchPage lobby={lobby} liveMatch={liveMatch} wallet={wallet} busy={busy} message={message} onEnterMatch={enterMatch} onChooseRoom={chooseRoom} onRestart={startNewGame} navigate={navigate} />}
      {route === 'results' && <ResultsPage navigate={navigate} />}
      <span className="sr-only" aria-live="polite">{message}</span>
      <span className="sr-only">Current page: {activePageLabel}</span>
    </main>

    {walletPickerOpen && <div className="wallet-modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setWalletPickerOpen(false); }}><div className="wallet-modal" role="dialog" aria-modal="true" aria-labelledby="wallet-modal-title"><button className="wallet-modal__close" type="button" aria-label="Close wallet options" onClick={() => setWalletPickerOpen(false)}>×</button><p className="eyebrow">SOLANA WALLET</p><h2 id="wallet-modal-title">Connect to Mingle</h2><p>Choose a wallet, then sign a message to verify ownership. No tokens move.</p><div className="wallet-options"><Button disabled={busy} onClick={() => connectInjected('phantom')}>Phantom</Button><Button tone="secondary" disabled={busy} onClick={() => connectInjected('solflare')}>Solflare</Button><Button tone="secondary" disabled={busy} onClick={connectWalletConnect}>WalletConnect ↗</Button></div>{message && <p className="inline-feedback" role="status">{message}</p>}</div></div>}

    <footer className="site-footer">
      <div className="page-width site-footer__inner"><BrandLogo /><p>Play the market together.</p><span>Free entry · Virtual lineups · Solana wallets</span></div>
    </footer>
  </div>;
}

function HomePage({ lobby, readyCount, navigate }: { lobby: LobbySnapshot | null; readyCount: number; navigate: (path: string) => void }) {
  return <>
    <section className="home-hero">
      <div className="home-hero__intro">
        <p className="eyebrow">A SOCIAL MARKET GAME ON SOLANA</p>
        <h1>Mingle.<em>Play the market together.</em></h1>
        <p className="home-hero__description">Build a virtual lineup of five trading pairs, then meet other players in a two-round team game. Your wallet is for identity; joining is free.</p>
      </div>
      <div className="home-arena-grid">
        <figure className="scene-card scene-card--arena">
          <img src={arenaArtwork} alt="A glowing violet and cyan arena with portals and floating cards" />
          <div className="scene-card__topline"><span>MINGLE / LIVE ARENA</span><span>FREE ENTRY</span></div>
          <figcaption className="scene-card__caption"><strong>Find your people.</strong><span>Read the market together.</span></figcaption>
        </figure>
        <Card className="live-card">
          <div className="live-card__heading"><div><p className="eyebrow">MATCH STATUS</p><h2>Join the circle</h2></div><StatusPill tone={lobby?.phase === 'portfolio-lock' ? 'warm' : 'good'}>{lobby?.phase === 'portfolio-lock' ? 'Portfolio setup' : 'Open'}</StatusPill></div>
          <div className="live-card__count"><strong>{lobby?.players.length ?? '—'}</strong><span>/ {lobby?.capacity ?? '—'} players</span></div>
          <div className="live-card__meter" aria-label={(lobby?.players.length ?? 0) + ' players have joined'}><span style={{ width: lobby?.capacity ? Math.min(100, (lobby.players.length / lobby.capacity) * 100) + '%' : '0%' }} /></div>
          <div className="live-card__details"><span>{readyCount} ready</span><span>{lobby?.minPlayers ?? '—'} needed to start</span></div>
          <div className="live-card__format"><span>GAME FORMAT</span><strong>2 elimination rounds</strong><span>PORTFOLIO</span><strong>5 equal-weight pairs</strong></div>
          <Button className="live-card__button" onClick={() => navigate('/lobby')}>Enter match <span aria-hidden="true">↗</span></Button>
          <p className="live-card__fine">Your wallet signs a login message only. No tokens are transferred.</p>
        </Card>
      </div>
        <div className="home-hero__facts"><span><b>5</b> virtual pairs</span><span><b>2</b> team rounds</span><span><b>0</b> entry fee</span></div>
    </section>

    <section className="home-how" aria-labelledby="how-title">
      <div className="section-heading home-how__heading"><div><p className="eyebrow">THE GAME IN 60 SECONDS</p><h2 id="how-title">Pick your market. Find your people. Survive the rounds.</h2></div><p>Mingle turns your market instincts into a social elimination game. You are not buying assets — you are building a lineup and finding the players who see the market like you do.</p></div>
      <div className="game-flow" aria-label="How a Mingle match works">
        <article className="flow-step flow-step--start"><div className="flow-step__top"><span className="step-card__number">01</span><span className="flow-step__tag">START HERE</span></div><h3>Connect &amp; enter</h3><p>Connect a Solana wallet to prove it is you. You receive 1,000 virtual Mingle Points; a match uses 100 Points when play begins.</p><a href="/lobby" onClick={event => { event.preventDefault(); navigate('/lobby'); }}>Join the lobby <span aria-hidden="true">↗</span></a></article>
        <article className="flow-step"><div className="flow-step__top"><span className="step-card__number">02</span><span className="flow-step__tag">YOUR STRATEGY</span></div><h3>Build your five</h3><p>Choose five pairs from the live market board. Every pair has equal weight, so your edge comes from the calls you make — not how much you spend.</p><a href="/portfolio" onClick={event => { event.preventDefault(); navigate('/portfolio'); }}>See the pairs <span aria-hidden="true">↗</span></a></article>
        <article className="flow-step"><div className="flow-step__top"><span className="step-card__number">03</span><span className="flow-step__tag">ROUND ONE</span></div><h3>Find a room or get out</h3><p>Mingle calls a group size: 2, 3, or 4. Choose a room before the timer ends. If you cannot join a valid room, you are eliminated. Overcrowded rooms use a fair lottery, so connection speed cannot decide who survives.</p></article>
        <article className="flow-step"><div className="flow-step__top"><span className="step-card__number">04</span><span className="flow-step__tag">ROUND TWO</span></div><h3>Regroup or get out</h3><p>Survivors receive a fresh call and choose again. Miss the timer or fail to form a valid room and you are eliminated. Overcrowded rooms use a lottery; rooms that do not fill eliminate everyone inside.</p></article>
        <article className="flow-step flow-step--win"><div className="flow-step__top"><span className="step-card__number">05</span><span className="flow-step__tag">THE PAYOFF</span></div><h3>Shared conviction wins</h3><p>The team with the strongest pair overlap wins. The winner pool is shared by the winning players, with each share weighted by portfolio performance.</p><a href="/match" onClick={event => { event.preventDefault(); navigate('/match'); }}>See match status <span aria-hidden="true">↗</span></a></article>
      </div>
      <div className="home-note"><span className="home-note__icon" aria-hidden="true">◎</span><div><strong>It is free to learn, simple to play, and fully virtual.</strong><p>Your wallet is only your identity. No tokens are transferred, no assets are purchased, and every room lottery uses one fair entry per player.</p></div><a href="/results" onClick={event => { event.preventDefault(); navigate('/results'); }}>See the scoreboard <span aria-hidden="true">→</span></a></div>
    </section>
  </>;
}

function LobbyPage({ lobby, wallet, ownPlayer, readyCount, busy, message, connectInjected, connectWalletConnect, onJoin, onReady, onLeave, navigate }: {
  lobby: LobbySnapshot | null;
  wallet: string | null;
  ownPlayer: LobbySnapshot['players'][number] | undefined;
  readyCount: number;
  busy: boolean;
  message: string;
  connectInjected: (kind: 'phantom' | 'solflare') => void;
  connectWalletConnect: () => void;
  onJoin: () => void;
  onReady: (ready: boolean) => void;
  onLeave: () => void;
  navigate: (path: string) => void;
}) {
  const locked = lobby?.phase === 'portfolio-lock';
  return <>
    <PageIntro eyebrow="LOBBY / FREE ENTRY" title="Enter the arena." description="Connect with a Solana wallet, join the roster, then mark yourself ready. Joining is free; no tokens move.">
      <StatusPill tone={locked ? 'warm' : 'good'}>{locked ? 'Portfolio setup' : 'Open lobby'}</StatusPill>
    </PageIntro>
    <figure className="scene-card scene-card--lobby">
      <img src={arenaArtwork} alt="Violet and cyan portals surround the Mingle arena" />
      <div className="scene-card__topline"><span>LIVE LOBBY / FREE ENTRY</span><span>{lobby?.players.length ?? '—'} / {lobby?.capacity ?? '—'} PLAYERS</span></div>
      <figcaption className="scene-card__caption"><strong>Find your people.</strong><span>Assemble your circle and prepare your five-pair lineup.</span></figcaption>
    </figure>
    <div className="lobby-grid">
      <Card className="account-card">
        <p className="eyebrow">YOUR PLACE</p>
        {wallet ? <>
          <div className="account-card__identity"><span className="account-card__avatar"><PlayerAvatar wallet={wallet} current /></span><div><strong>{shortWallet(wallet)}</strong><small>Connected wallet</small></div></div>
          <p className="account-card__copy">Your wallet confirms your identity. Signing in never moves tokens or purchases portfolio assets.</p>
          {!ownPlayer && <Button disabled={busy || !lobby || locked || lobby.players.length >= lobby.capacity} onClick={onJoin}>{locked ? 'Lobby is locked' : lobby && lobby.players.length >= lobby.capacity ? 'Lobby is full' : 'Join lobby for free'}</Button>}
          {ownPlayer && <div className="ready-control"><span className="ready-control__label">Your status</span><StatusPill tone={ownPlayer.ready ? 'good' : 'neutral'}>{ownPlayer.ready ? 'Ready' : 'Waiting'}</StatusPill><Button tone="secondary" disabled={busy || locked} onClick={() => onReady(!ownPlayer.ready)}>{ownPlayer.ready ? 'Cancel ready' : 'I’m ready'}</Button><Button tone="quiet" disabled={busy} onClick={onLeave}>Leave lobby</Button></div>}
          {ownPlayer && locked && <Button onClick={() => navigate('/portfolio')}>Choose your five pairs <span aria-hidden="true">→</span></Button>}
        </> : <>
          <h2>Connect your wallet.</h2><p className="account-card__copy">Sign a message to verify ownership. Mingle never asks for a transaction to join.</p>
          <div className="wallet-options"><Button disabled={busy} onClick={() => connectInjected('phantom')}>Phantom</Button><Button tone="secondary" disabled={busy} onClick={() => connectInjected('solflare')}>Solflare</Button><Button tone="secondary" disabled={busy} onClick={connectWalletConnect}>WalletConnect <span aria-hidden="true">↗</span></Button></div>
          {!walletConnectProjectId && <p className="wallet-config-note">WalletConnect is ready in the app, but needs a WalletConnect Project ID in the Vercel environment to open the mobile wallet QR link.</p>}
        </>}
        {message && <p className="inline-feedback" role="status">{message}</p>}
      </Card>
      <Card className="roster-card">
        <div className="roster-card__top"><div><p className="eyebrow">LIVE ROSTER</p><h2>Players in the lobby</h2></div><span className="roster-count">{lobby?.players.length ?? '—'}<small> / {lobby?.capacity ?? '—'}</small></span></div>
        <div className="roster-summary"><span>{readyCount} ready</span><span>{lobby?.minPlayers ?? '—'} players needed</span></div>
        <div className="roster-progress"><span style={{ width: lobby?.capacity ? Math.min(100, (lobby.players.length / lobby.capacity) * 100) + '%' : '0%' }} /></div>
        <ol className="roster-list">
          {!lobby && <li className="roster-empty">Loading the live roster…</li>}
          {lobby?.players.map((player, index) => <li key={player.wallet}><span className="roster-list__index">{String(index + 1).padStart(2, '0')}</span><PlayerAvatar wallet={player.wallet} current={player.wallet === wallet} /><strong>{player.wallet === wallet ? 'You' : shortWallet(player.wallet)}</strong><StatusPill tone={player.ready ? 'good' : 'neutral'}>{player.ready ? 'Ready' : 'Waiting'}</StatusPill></li>)}
          {lobby && lobby.players.length === 0 && <li className="roster-empty">No players yet. You can be first.</li>}
        </ol>
      </Card>
    </div>
    <div className="page-footnote"><span>Lobby status updates live.</span><span>{lobby?.phase === 'portfolio-lock' ? 'The lobby is setting up portfolios.' : 'Once the lobby is ready, pair selection opens.'}</span></div>
  </>;
}

function PortfolioPage({ lobby, wallet, ownPlayer, lockedLineup, draftLineup, busy, message, market, marketError, togglePair, lockLineup, navigate, onConnect }: {
  lobby: LobbySnapshot | null;
  wallet: string | null;
  ownPlayer: LobbySnapshot['players'][number] | undefined;
  lockedLineup: string[] | undefined;
  draftLineup: string[];
  busy: boolean;
  message: string;
  market: MarketSnapshot | null;
  marketError: string;
  togglePair: (id: string) => void;
  lockLineup: () => void;
  navigate: (path: string) => void;
  onConnect: () => void;
}) {
  const canLock = lobby?.phase === 'portfolio-lock' && Boolean(ownPlayer) && !lockedLineup;
  const lobbyFull = Boolean(lobby && lobby.players.length >= lobby.capacity);
  const lockButtonLabel = lockedLineup
    ? 'Portfolio locked'
    : canLock
      ? 'Lock portfolio'
      : !ownPlayer
        ? 'Join lobby to unlock'
        : lobby?.phase === 'portfolio-lock'
          ? draftLineup.length === 5 ? 'Lock portfolio' : `Choose ${5 - draftLineup.length} more pair${5 - draftLineup.length === 1 ? '' : 's'}`
          : lobbyFull ? 'Waiting for players to ready up' : 'Waiting for lobby to fill';
  const waitingHint = !lobby
    ? 'Loading the live lobby status.'
    : lobbyFull
      ? 'The lobby is full. Once everyone is ready, pair locking opens.'
      : `Waiting for ${Math.max(0, lobby.capacity - lobby.players.length)} more player${Math.max(0, lobby.capacity - lobby.players.length) === 1 ? '' : 's'}.`;
  const lockButtonHint = lockedLineup
    ? 'Your five pairs are fixed for this match.'
    : lobby?.phase === 'portfolio-lock'
      ? 'The portfolio window is open. Lock five pairs to enter the match.'
      : waitingHint;
  return <>
    <PageIntro eyebrow="PORTFOLIO / FIVE VIRTUAL PAIRS" title="Build your market hand." description="Choose five of fifteen live trading pairs you think will perform well. Each pair counts equally in your team's overlap score.">
      <span className="selection-counter">{lockedLineup?.length ?? draftLineup.length}<small> / 5 selected</small></span>
    </PageIntro>
    <section className="market-banner"><div><p className="eyebrow">THE MARKET IS MOVING</p><h2>Five calls. One colony.</h2><p>Watch the prices. Pick your pairs. Find players who think like you.</p></div><div className="market-banner__sample" aria-hidden="true"><span>SOL / USDC</span><strong>{market?.pairs.find(pair => pair.id === 'sol-usdc')?.price.toLocaleString(undefined, { maximumFractionDigits: 2 }) ?? '—'}</strong><small>LIVE MARKET</small></div></section>
    {!wallet && <Card><EmptyState title="Connect to choose your five" description="Explore the live pairs below. Connect a wallet and join the lobby to save your lineup." action={<Button onClick={onConnect}>Connect wallet</Button>} /></Card>}
    {wallet && !ownPlayer && <Card><EmptyState title="Join before choosing pairs" description="Pair selection belongs to the live lobby. Join there first, then return here to build your lineup." action={<Button onClick={() => navigate('/lobby')}>Join the lobby <span aria-hidden="true">→</span></Button>} /></Card>}
    <>
      <div className="portfolio-workspace">
        <Card className="pair-library"><div className="card-heading"><div><p className="eyebrow">AVAILABLE PAIRS</p><h2>Choose your five</h2></div>{lockedLineup ? <StatusPill tone="warm">Locked</StatusPill> : <span className="selection-counter">{draftLineup.length}<small> / 5</small></span>}</div>
          <p className="pair-library__description">Pick five of the fifteen live pairs. Prices update every 20 seconds from CoinGecko. Your lineup is virtual; Mingle does not execute trades.</p>
          {marketError && <p className="inline-feedback" role="status">{marketError}</p>}
          <div className="pair-grid">{lobby?.pairs.map(pair => {
            const selected = (lockedLineup || draftLineup).includes(pair.id);
            const unavailable = pair.status !== 'active';
            const quote = market?.pairs.find(item => item.id === pair.id);
            const price = quote?.price;
            const priceLabel = price == null ? '—' : price >= 1 ? price.toLocaleString(undefined, { maximumFractionDigits: 4 }) : price.toLocaleString(undefined, { maximumSignificantDigits: 5 });
            return <button key={pair.id} type="button" className={'pair-option' + (selected ? ' pair-option--selected' : '') + (unavailable ? ' pair-option--unavailable' : '')} aria-pressed={selected} disabled={!ownPlayer || Boolean(lockedLineup) || busy || unavailable || (!selected && draftLineup.length >= 5)} onClick={() => togglePair(pair.id)}>
              <span className="pair-option__top"><span className="pair-option__symbol" aria-hidden="true">{pair.base.slice(0, 1)}</span><span className="pair-option__state">{unavailable ? 'Unavailable' : selected ? '✓ Selected' : '+ Select'}</span></span>
              <span className="pair-option__name">{pair.displayName}</span>
              <span className="pair-option__price">{priceLabel}<small> {pair.quote}</small></span>
              <span className={'pair-option__change' + ((quote?.change24h ?? 0) < 0 ? ' pair-option__change--down' : '')}>{quote ? `${quote.change24h >= 0 ? '+' : ''}${quote.change24h.toFixed(2)}%` : 'Waiting for price'} <small>24h</small></span>
            </button>;
          })}</div>
          <div className="portfolio-actions"><span>{lockButtonHint}</span><Button disabled={!canLock || busy || draftLineup.length !== 5} onClick={lockLineup}>{lockButtonLabel}</Button></div>
          {message && <p className="inline-feedback" role="status">{message}</p>}
        </Card>
        <aside className="lineup-card card"><p className="eyebrow">YOUR LINEUP</p><h2>{lockedLineup ? 'Portfolio locked' : 'Five choices'}</h2><p className="lineup-card__copy">Shared pairs are compared between teammates. Every shared pair counts equally.</p>
          <ol className="lineup-list">{(lockedLineup || draftLineup).map((id, index) => <li key={id}><span>{String(index + 1).padStart(2, '0')}</span><strong>{lobby?.pairs.find(pair => pair.id === id)?.displayName || id}</strong><span aria-hidden="true">{lockedLineup ? '✓' : '×'}</span></li>)}{Array.from({ length: Math.max(0, 5 - (lockedLineup?.length ?? draftLineup.length)) }, (_, index) => <li key={'empty-' + index} className="lineup-list__empty"><span>{String((lockedLineup?.length ?? draftLineup.length) + index + 1).padStart(2, '0')}</span><strong>Choose a pair</strong><span aria-hidden="true">+</span></li>)}</ol>
          <div className="lineup-total"><span>Selected</span><strong>{lockedLineup?.length ?? draftLineup.length} / 5</strong></div>
        </aside>
      </div>
    </>
  </>;
}

function MatchPage({ lobby, liveMatch, wallet, busy, message, onEnterMatch, onChooseRoom, onRestart, navigate }: { lobby: LobbySnapshot | null; liveMatch: LiveMatchSnapshot | null; wallet: string | null; busy: boolean; message: string; onEnterMatch: () => void; onChooseRoom: (roomId: string) => void; onRestart: () => void; navigate: (path: string) => void }) {
  const [clockNow, setClockNow] = useState(Date.now());
  const lockedCount = lobby ? Object.keys(lobby.lineups).length : 0;
  const match = liveMatch?.match;
  const inMatch = Boolean(wallet && liveMatch?.entrants.some(player => player.wallet === wallet));
  const phaseLabel = match?.phase === 'round-1' || match?.phase === 'round-2' ? `ROUND ${match.round} OF 2` : match?.phase === 'final' ? 'MATCH COMPLETE' : match?.phase === 'cancelled' ? 'MATCH CANCELLED' : 'MATCHMAKING';
  useEffect(() => {
    const timer = window.setInterval(() => setClockNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, []);
  const deadline = match?.deadlineMs ? Math.max(0, Math.ceil((match.deadlineMs - clockNow) / 1000)) : null;
  const countdownLabel = deadline == null ? '—' : `${Math.floor(deadline / 60)}:${String(deadline % 60).padStart(2, '0')}`;
  return <>
    <PageIntro eyebrow="MATCH / LIVE STATUS" title={match?.phase === 'round-1' || match?.phase === 'round-2' ? 'Find your people.' : 'The portal call.'} description="Join the live coordinator, commit to one room, and let the fair door lottery decide overcrowded rooms." />
    <figure className="scene-card scene-card--portal">
      <img src={portalArtwork} alt="A glowing portal chamber with violet and cyan gateways" />
      <div className="scene-card__topline"><span>MATCH STATUS / {match?.phase?.toUpperCase() || 'FORMING'}</span><span>{phaseLabel}</span></div>
      <figcaption className="scene-card__caption"><strong>{match?.calledSize ? `Mingle calls ${match.calledSize}.` : 'Every round starts with a call.'}</strong><span>{match?.calledSize ? 'Choose one room before the doors close.' : 'Enter the match when your lineup is locked.'}</span></figcaption>
    </figure>
    <Card className="match-status-card"><div className="match-status-card__icon" aria-hidden="true"><svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="25" /><circle cx="22" cy="25" r="7" /><circle cx="42" cy="25" r="7" /><circle cx="32" cy="41" r="7" /></svg></div><div><p className="eyebrow">{phaseLabel}</p><h2>{!match ? 'Ready to enter?' : match.phase === 'entry' ? 'Waiting for players.' : match.phase === 'final' ? 'The winning room is locked.' : match.phase === 'cancelled' ? 'This match was cancelled.' : `Choose a room of ${match.calledSize}.`}</h2>{(match?.phase === 'round-1' || match?.phase === 'round-2') && <div className={'match-countdown' + (deadline !== null && deadline <= 10 ? ' match-countdown--urgent' : '')} role="timer" aria-label={`${countdownLabel} remaining`}><span className="match-countdown__label">DOORS CLOSE IN</span><strong>{countdownLabel}</strong><span className="match-countdown__hint">Commit one room before the clock hits zero.</span></div>}<p>{!match ? (lobby ? `${lockedCount} of ${lobby.players.length} lobby players have locked a lineup.` : 'Loading current lobby state…') : match.phase === 'entry' ? `${liveMatch?.entrants.length || 0} players are entered. The match starts when the minimum roster is reached.` : match.phase === 'final' ? `Winner room: ${match.result?.winnerRoomId || '—'} · ${match.result?.pot || 0} Points distributed.` : match.phase === 'cancelled' ? 'Points have been returned to the players in this match.' : `${liveMatch?.entrants.length || 0} eligible players · ${liveMatch?.requests.length || 0} choices locked · room occupancy stays hidden until resolution.`}</p>{(match?.phase === 'round-1' || match?.phase === 'round-2') && <div className="room-choice-grid">{['A', 'B', 'C', 'D'].map(room => <button key={room} type="button" className={'room-choice' + (liveMatch?.myRequest === room ? ' room-choice--selected' : '')} disabled={busy || Boolean(liveMatch?.myRequest)} onClick={() => onChooseRoom(room)}>{liveMatch?.myRequest === room ? `Room ${room} locked` : `Room ${room}`}<span>Commit once</span></button>)}</div>}<div className="match-status-card__actions">{!match && <Button disabled={busy || !wallet} onClick={onEnterMatch}>{wallet ? 'Enter live match' : 'Connect wallet to enter'} <span aria-hidden="true">→</span></Button>}{(match?.phase === 'final' || match?.phase === 'cancelled') && <Button disabled={busy || !wallet} onClick={onRestart}>Start a new game <span aria-hidden="true">→</span></Button>}{match?.phase === 'entry' && !inMatch && <Button disabled={busy || !wallet} onClick={onEnterMatch}>Enter live match <span aria-hidden="true">→</span></Button>}<Button tone="secondary" onClick={() => navigate('/lobby')}>View lobby</Button><Button tone="secondary" onClick={() => navigate('/portfolio')}>Open portfolio</Button></div>{message && <p className="inline-feedback" role="status">{message}</p>}</div></Card>
    <div className="match-rules"><div><span>ROUND 1 / 2</span><strong>Survive the call</strong><p>Choose a room before the deadline. Choices stay hidden until the doors close.</p></div><div><span>ROUND 2 / 2</span><strong>Choose again</strong><p>Exact-size rooms advance. Overcrowded rooms draw survivors; underfilled rooms are eliminated.</p></div><div><span>THE WIN</span><strong>Shared pairs win</strong><p>Final teams rank by portfolio overlap. Every shared pair counts equally.</p></div></div>
  </>;
}

function ResultsPage({ navigate }: { navigate: (path: string) => void }) {
  return <>
    <PageIntro eyebrow="RESULTS / YOUR RECORD" title="The final reveal." description="Completed match outcomes belong here, including the winning team and its shared-pair score." />
    <div className="results-showcase">
      <figure className="scene-card scene-card--results">
        <img src={finalRevealArtwork} alt="Players celebrate beneath a glowing trophy in the Mingle arena" />
        <div className="scene-card__topline"><span>RESULTS / MATCH HISTORY</span><span>VERIFIABLE OUTCOMES</span></div>
        <figcaption className="scene-card__caption"><strong>Play together. Win together.</strong><span>Every result will show how the winning team was chosen.</span></figcaption>
      </figure>
      <Card className="results-empty-card"><EmptyState title="No completed matches yet" description="There is no match result to show for this account. Join the live lobby to start preparing your lineup." action={<Button onClick={() => navigate('/lobby')}>Enter the lobby <span aria-hidden="true">↗</span></Button>} /></Card>
    </div>
  </>;
}
