import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { StakeConfig } from './stake.js';
import { catalogSnapshot, validateCanonicalLineup, type PairDefinition } from '../src/game/pairs.js';

export type LobbyPhase = 'open' | 'portfolio-lock';
export interface LobbyPlayer { wallet: string; ready: boolean; joinedAtMs: number; depositSignature: string }
export interface LobbyState {
  version: number;
  phase: LobbyPhase;
  players: LobbyPlayer[];
  eliminatedWallets: string[];
  usedDepositSignatures: string[];
  lineups: Record<string, readonly string[]>;
}
export interface LobbySnapshot extends LobbyState {
  capacity: number;
  minPlayers: number;
  stake: StakeConfig;
  pairs: readonly PairDefinition[];
}

export class LobbyError extends Error {
  constructor(public readonly code: string, message: string) {
    super(message);
    this.name = 'LobbyError';
  }
}

const freshState = (): LobbyState => ({ version: 0, phase: 'open', players: [], eliminatedWallets: [], usedDepositSignatures: [], lineups: {} });

export class LobbyStore {
  private state: LobbyState;
  private queue: Promise<unknown> = Promise.resolve();
  private listeners = new Set<(snapshot: LobbySnapshot) => void>();

  private constructor(
    private readonly file: string,
    private readonly capacity: number,
    private readonly minPlayers: number,
    private readonly stake: StakeConfig,
    state: LobbyState,
  ) { this.state = state; }

  static async open(file: string, capacity = 11, minPlayers = 6, stake: StakeConfig): Promise<LobbyStore> {
    if (!Number.isSafeInteger(capacity) || !Number.isSafeInteger(minPlayers) ||
      minPlayers < 2 || capacity < minPlayers) throw new Error('Invalid lobby capacity');
    let state = freshState();
    try {
      const parsed: unknown = JSON.parse(await readFile(file, 'utf8'));
      if (!parsed || typeof parsed !== 'object' || !('players' in parsed) || !Array.isArray(parsed.players)) {
        throw new Error('Invalid persisted lobby');
      }
      const candidate = parsed as Partial<LobbyState>;
      state = {
        version: Number.isSafeInteger(candidate.version) ? candidate.version ?? 0 : 0,
        phase: candidate.phase === 'portfolio-lock' ? 'portfolio-lock' : 'open',
        players: Array.isArray(candidate.players) ? candidate.players.map(player => ({
          wallet: player.wallet, ready: player.ready === true, joinedAtMs: player.joinedAtMs,
          depositSignature: player.depositSignature || `legacy-${player.wallet}`,
        })) : [],
        eliminatedWallets: Array.isArray(candidate.eliminatedWallets) ? candidate.eliminatedWallets : [],
        usedDepositSignatures: Array.isArray(candidate.usedDepositSignatures) ? candidate.usedDepositSignatures : [],
        lineups: candidate.lineups && typeof candidate.lineups === 'object' ? candidate.lineups : {},
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    return new LobbyStore(file, capacity, minPlayers, stake, state);
  }

  snapshot(): LobbySnapshot {
    return {
      ...this.state,
      players: this.state.players.map(player => ({ ...player })),
      eliminatedWallets: [...this.state.eliminatedWallets],
      capacity: this.capacity,
      minPlayers: this.minPlayers,
      stake: this.stake,
      pairs: catalogSnapshot(),
    };
  }

  subscribe(listener: (snapshot: LobbySnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.snapshot());
    return () => this.listeners.delete(listener);
  }

  private async update(expectedVersion: number, change: (state: LobbyState) => LobbyState): Promise<LobbySnapshot> {
    const run = this.queue.then(async () => {
      if (expectedVersion !== this.state.version) throw new LobbyError('STALE_VERSION', 'Lobby changed; refresh and try again');
      const next = change(this.state);
      next.version = this.state.version + 1;
      await mkdir(dirname(this.file), { recursive: true });
      const temp = `${this.file}.${process.pid}.tmp`;
      await writeFile(temp, JSON.stringify(next));
      await rename(temp, this.file);
      this.state = next;
      const snapshot = this.snapshot();
      for (const listener of this.listeners) {
        try { listener(snapshot); } catch { this.listeners.delete(listener); }
      }
      return snapshot;
    });
    this.queue = run.catch(() => undefined);
    return run;
  }

  join(wallet: string, expectedVersion: number, depositSignature: string, nowMs = Date.now()): Promise<LobbySnapshot> {
    return this.update(expectedVersion, state => {
      if (state.phase !== 'open') throw new LobbyError('LOBBY_LOCKED', 'Portfolio lock has started');
      if (state.eliminatedWallets.includes(wallet)) throw new LobbyError('ELIMINATED', 'Eliminated wallets cannot rejoin');
      if (state.players.some(player => player.wallet === wallet)) throw new LobbyError('ALREADY_JOINED', 'Wallet is already in the lobby');
      if (state.players.length >= this.capacity) throw new LobbyError('LOBBY_FULL', 'The lobby is full');
      if (!depositSignature) throw new LobbyError('STAKE_REQUIRED', 'A confirmed USDC deposit is required to join');
      if (state.usedDepositSignatures.includes(depositSignature)) throw new LobbyError('STAKE_REPLAY', 'That deposit has already joined a lobby');
      return {
        ...state,
        players: [...state.players, { wallet, ready: false, joinedAtMs: nowMs, depositSignature }],
        usedDepositSignatures: [...state.usedDepositSignatures, depositSignature],
      };
    });
  }

  setReady(wallet: string, ready: boolean, expectedVersion: number): Promise<LobbySnapshot> {
    return this.update(expectedVersion, state => {
      if (state.phase !== 'open') throw new LobbyError('LOBBY_LOCKED', 'Portfolio lock has started');
      if (state.eliminatedWallets.includes(wallet)) throw new LobbyError('ELIMINATED', 'Eliminated wallets cannot act');
      if (!state.players.some(player => player.wallet === wallet)) throw new LobbyError('NOT_JOINED', 'Join before marking ready');
      const players = state.players.map(player => player.wallet === wallet ? { ...player, ready } : player);
      const phase = players.length >= this.minPlayers && players.every(player => player.ready) ? 'portfolio-lock' : 'open';
      return { ...state, players, phase };
    });
  }

  lockLineup(wallet: string, pairIds: readonly string[], expectedVersion: number): Promise<LobbySnapshot> {
    return this.update(expectedVersion, state => {
      if (state.phase !== 'portfolio-lock') throw new LobbyError('INVALID_PHASE', 'The lobby must be ready before portfolios can lock');
      if (state.eliminatedWallets.includes(wallet)) throw new LobbyError('ELIMINATED', 'Eliminated wallets cannot act');
      if (!state.players.some(player => player.wallet === wallet)) throw new LobbyError('NOT_JOINED', 'Join before locking a lineup');
      if (state.lineups[wallet]) throw new LobbyError('LINEUP_LOCKED', 'Your portfolio is already locked');
      let lineup: string[];
      try { lineup = validateCanonicalLineup(pairIds); }
      catch (error) {
        if (error instanceof Error && 'code' in error) throw new LobbyError(String(error.code), error.message);
        throw error;
      }
      return { ...state, lineups: { ...state.lineups, [wallet]: lineup } };
    });
  }

  /** Called by the future authoritative match coordinator, never by a browser request. */
  markEliminated(wallet: string, expectedVersion: number): Promise<LobbySnapshot> {
    return this.update(expectedVersion, state => {
      if (!state.players.some(player => player.wallet === wallet)) throw new LobbyError('NOT_JOINED', 'Wallet is not in the match');
      if (state.eliminatedWallets.includes(wallet)) throw new LobbyError('ELIMINATED', 'Wallet was already eliminated');
      return { ...state, eliminatedWallets: [...state.eliminatedWallets, wallet] };
    });
  }
}
