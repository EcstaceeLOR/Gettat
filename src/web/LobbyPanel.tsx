import { useEffect, useState } from 'react';
import bs58 from 'bs58';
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
  stake: { mode: 'demo'; amount: '0'; token: 'test USDC' };
};
type Balance = { sol: string; testUsdc: string; network: 'devnet' };

async function api<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(path, { credentials: 'same-origin', ...options });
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
  const [balance, setBalance] = useState<Balance | null>(null);
  const [balanceStatus, setBalanceStatus] = useState<'loading' | 'ready' | 'unavailable'>('loading');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('Loading lobby…');

  useEffect(() => {
    let cancelled = false;
    Promise.all([api<{ wallet: string | null }>('/api/me'), api<LobbySnapshot>('/api/lobby')])
      .then(([session, snapshot]) => { if (!cancelled) {
        setWallet(session.wallet); setLobby(snapshot);
        setMessage(session.wallet ? 'Wallet session restored.' : '');
      } })
      .catch(() => { if (!cancelled) setMessage('Lobby is unavailable. Start the API server and refresh.'); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!wallet) { setBalance(null); return; }
    setBalanceStatus('loading');
    api<Balance>('/api/balance')
      .then(value => { setBalance(value); setBalanceStatus('ready'); })
      .catch(() => { setBalance(null); setBalanceStatus('unavailable'); });
    const events = new EventSource('/api/lobby/events');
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
      await api('/api/session', { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ wallet: address, signature: bs58.encode(signature) }) });
      setProvider(injected); setWallet(address); setMessage('Wallet connected. You can join the demo lobby.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Wallet connection was declined.'); }
    finally { setBusy(false); }
  }

  async function disconnect() {
    setBusy(true);
    try {
      await api('/api/logout', { method: 'POST' });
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
      setLobby(snapshot); setMessage(path === 'join' ? 'You joined the demo lobby.' : ready ? 'You are ready.' : 'Ready state removed.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Lobby action failed.');
      api<LobbySnapshot>('/api/lobby').then(setLobby).catch(() => undefined);
    } finally { setBusy(false); }
  }

  const ownPlayer = lobby?.players.find(player => player.wallet === wallet);
  const locked = lobby?.phase === 'portfolio-lock';

  return (
    <section className="lobby-section section-pad" id="lobby" aria-labelledby="lobby-title">
      <div className="page-width">
        <div className="section-heading">
          <div><span className="eyebrow">LIVE LOBBY / DEVNET</span><h2 id="lobby-title">Enter the circle.</h2>
            <p>Connect a wallet, join the demo lobby, and see other players arrive in real time.</p></div>
          <span className="count-pill">{lobby?.players.length ?? 0} / {lobby?.capacity ?? 11} PLAYERS</span>
        </div>
        <div className="lobby-layout">
          <div className="lobby-card panel">
            <span className="eyebrow">YOUR WALLET</span>
            {wallet ? (
              <>
                <strong className="lobby-card__address" title={wallet}>{shortWallet(wallet)}</strong>
                <div className="lobby-balances"><span>DEVNET SOL <b>{balance?.sol ?? '—'}</b></span>
                  <span>TEST USDC <b>{balance?.testUsdc ?? '—'}</b></span></div>
                <span className="lobby-card__balance-status">{balanceStatus === 'loading' ? 'Loading devnet balances…' :
                  balanceStatus === 'unavailable' ? 'Devnet balances are unavailable right now.' : 'Devnet balances refreshed.'}</span>
                <p className="lobby-card__note">Demo stake: <b>0 test USDC</b>. Paid joins open only after onchain escrow is implemented.</p>
                {!ownPlayer && !locked && <Button disabled={busy || !lobby} onClick={() => action('join')}>Join demo lobby</Button>}
                {ownPlayer && !locked && <Button disabled={busy} tone={ownPlayer.ready ? 'outline' : 'primary'} onClick={() => action('ready', !ownPlayer.ready)}>
                  {ownPlayer.ready ? 'Cancel ready' : 'I’m ready'}</Button>}
                {ownPlayer && locked && <span className="lobby-card__locked">Lobby locked · portfolio selection is next</span>}
                <Button tone="quiet" disabled={busy} onClick={disconnect}>Disconnect wallet</Button>
              </>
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
              {lobby?.players.map((player, index) => (
                <li key={player.wallet}><span className="roster-list__number">{String(index + 1).padStart(2, '0')}</span>
                  <PlayerToken initials={player.wallet.slice(0, 2).toUpperCase()} name={player.wallet} tone={player.wallet === wallet ? 'blue' : 'ink'} />
                  <span className="roster-list__wallet" title={player.wallet}>{player.wallet === wallet ? 'YOU' : shortWallet(player.wallet)}</span>
                  <span className={`roster-list__ready${player.ready ? ' roster-list__ready--yes' : ''}`}>{player.ready ? 'READY' : 'WAITING'}</span>
                </li>
              ))}
              {!lobby?.players.length && <li className="roster-list__empty">No players yet. Be first in the circle.</li>}
            </ol>
          </div>
        </div>
      </div>
    </section>
  );
}
