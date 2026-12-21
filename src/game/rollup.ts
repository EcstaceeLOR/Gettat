/**
 * Authoritative live-grouping coordinator for a MagicBlock Ephemeral Rollup.
 *
 * The coordinator is transport-agnostic: the browser can submit signed
 * transactions through Magic Router, while the server remains the only actor
 * allowed to close a deadline and commit the final grouping state.
 */

export type GroupingRound = 1 | 2;
export type RollupPhase = 'ready' | 'delegating' | 'grouping' | 'closed' | 'committed';
export type GroupingSize = 2 | 3 | 4;

export interface RollupRoom {
  readonly id: string;
  readonly members: readonly string[];
  readonly completedAtMs: number | null;
}

export interface GroupingState {
  readonly matchId: string;
  readonly round: GroupingRound;
  readonly calledSize: GroupingSize;
  readonly activePlayers: readonly string[];
  readonly deadlineMs: number;
  readonly version: number;
  readonly phase: RollupPhase;
  readonly rooms: readonly RollupRoom[];
  readonly ungrouped: readonly string[];
  readonly committedRooms: readonly RollupRoom[];
  readonly committedUngrouped: readonly string[];
  readonly delegationTx: string | null;
  readonly sessionId: string | null;
  readonly commitTx: string | null;
  readonly undelegationTx: string | null;
}

export interface DelegationRequest {
  readonly matchId: string;
  readonly round: GroupingRound;
  readonly rosterHash: string;
  readonly calledSize: GroupingSize;
  readonly activePlayers: readonly string[];
}

export interface CommittedGrouping {
  readonly matchId: string;
  readonly round: GroupingRound;
  readonly calledSize: GroupingSize;
  readonly activePlayers: readonly string[];
  readonly deadlineMs: number;
  readonly rooms: readonly RollupRoom[];
  readonly ungrouped: readonly string[];
  readonly stateHash: string;
}

export interface EphemeralRollupTransport {
  delegate(request: DelegationRequest): Promise<{ delegationTx: string; sessionId: string }>;
  commitAndUndelegate(state: CommittedGrouping): Promise<{ commitTx: string; undelegationTx: string }>;
}

export interface GroupingPersistence {
  save(state: GroupingState): Promise<void>;
  load?(): Promise<GroupingState | null>;
}

export class RollupError extends Error {
  constructor(public readonly code: string, message: string) {
    super(message);
    this.name = 'RollupError';
  }
}

const NOOP_PERSISTENCE: GroupingPersistence = { save: async () => undefined };

function requireText(value: string, kind: string): void {
  if (typeof value !== 'string' || !value || value.trim() !== value) throw new RollupError('INVALID_GROUPING_INPUT', `${kind} must be a nonempty stable string`);
}

function requireTimestamp(value: number, kind: string): void {
  if (!Number.isSafeInteger(value) || value < 0) throw new RollupError('INVALID_GROUPING_INPUT', `${kind} must be a nonnegative safe integer`);
}

function cloneRoom(room: RollupRoom): RollupRoom {
  return { id: room.id, members: [...room.members], completedAtMs: room.completedAtMs };
}

function cloneState(state: GroupingState): GroupingState {
  return {
    ...state,
    activePlayers: [...state.activePlayers],
    rooms: state.rooms.map(cloneRoom),
    ungrouped: [...state.ungrouped],
    committedRooms: state.committedRooms.map(cloneRoom),
    committedUngrouped: [...state.committedUngrouped],
  };
}

function stableHash(value: string): string {
  let hash = 1469598103934665603n;
  for (let index = 0; index < value.length; index++) {
    hash ^= BigInt(value.charCodeAt(index));
    hash = BigInt.asUintN(64, hash * 1099511628211n);
  }
  return hash.toString(16).padStart(16, '0');
}

function canonicalCommit(state: Pick<GroupingState, 'matchId' | 'round' | 'calledSize' | 'activePlayers' | 'deadlineMs' | 'rooms' | 'ungrouped'>): CommittedGrouping {
  const rooms = state.rooms.map(cloneRoom).sort((left, right) => left.id.localeCompare(right.id));
  const ungrouped = [...state.ungrouped].sort();
  const payload = JSON.stringify({ matchId: state.matchId, round: state.round, calledSize: state.calledSize, activePlayers: [...state.activePlayers].sort(), deadlineMs: state.deadlineMs, rooms, ungrouped });
  return { matchId: state.matchId, round: state.round, calledSize: state.calledSize, activePlayers: [...state.activePlayers], deadlineMs: state.deadlineMs, rooms, ungrouped, stateHash: stableHash(payload) };
}

export function createGroupingState(matchId: string, round: GroupingRound, calledSize: GroupingSize, activePlayers: readonly string[], deadlineMs: number): GroupingState {
  requireText(matchId, 'Match ID');
  requireTimestamp(deadlineMs, 'Deadline');
  if (!activePlayers.length || new Set(activePlayers).size !== activePlayers.length) throw new RollupError('INVALID_ROSTER', 'Active players must be unique and nonempty');
  activePlayers.forEach(player => requireText(player, 'Player ID'));
  if (activePlayers.length < calledSize) throw new RollupError('INVALID_GROUP_SIZE', 'The active roster is smaller than the called group size');
  return {
    matchId, round, calledSize, activePlayers: [...activePlayers], deadlineMs, version: 0, phase: 'ready',
    rooms: [], ungrouped: [], committedRooms: [], committedUngrouped: [], delegationTx: null,
    sessionId: null, commitTx: null, undelegationTx: null,
  };
}

export class EphemeralGroupingCoordinator {
  private state: GroupingState;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    initial: GroupingState,
    private readonly transport: EphemeralRollupTransport,
    private readonly persistence: GroupingPersistence = NOOP_PERSISTENCE,
  ) { this.state = cloneState(initial); }

  static async resume(
    fallback: GroupingState,
    transport: EphemeralRollupTransport,
    persistence: GroupingPersistence,
  ): Promise<EphemeralGroupingCoordinator> {
    const saved = await persistence.load?.();
    return new EphemeralGroupingCoordinator(saved ? cloneState(saved) : fallback, transport, persistence);
  }

  snapshot(): GroupingState { return cloneState(this.state); }

  reconnect(): GroupingState {
    return this.snapshot();
  }

  private async update(expectedVersion: number, change: (state: GroupingState) => GroupingState | Promise<GroupingState>): Promise<GroupingState> {
    const run = this.queue.then(async () => {
      if (expectedVersion !== this.state.version) throw new RollupError('STALE_VERSION', 'Grouping state changed; refresh before acting');
      const next = await change(this.state);
      const versioned = { ...next, version: this.state.version + 1 };
      await this.persistence.save(cloneState(versioned));
      this.state = versioned;
      return this.snapshot();
    });
    this.queue = run.catch(() => undefined);
    return run;
  }

  async delegate(rosterHash: string, expectedVersion: number): Promise<GroupingState> {
    requireText(rosterHash, 'Roster hash');
    return this.update(expectedVersion, async state => {
      if (state.phase !== 'ready') throw new RollupError('INVALID_PHASE', 'Grouping is already delegated or closed');
      const result = await this.transport.delegate({ matchId: state.matchId, round: state.round, rosterHash, calledSize: state.calledSize, activePlayers: state.activePlayers });
      requireText(result.delegationTx, 'Delegation transaction');
      requireText(result.sessionId, 'Ephemeral session ID');
      return { ...state, phase: 'grouping', delegationTx: result.delegationTx, sessionId: result.sessionId };
    });
  }

  openRoom(playerId: string, roomId: string, expectedVersion: number, nowMs: number): Promise<GroupingState> {
    return this.update(expectedVersion, state => {
      this.requireJoinable(state, playerId, nowMs);
      requireText(roomId, 'Room ID');
      if (state.rooms.some(room => room.id === roomId)) throw new RollupError('DUPLICATE_ROOM', 'Room ID is already open');
      if (state.rooms.some(room => room.members.includes(playerId))) throw new RollupError('ALREADY_GROUPED', 'Player already belongs to a room');
      return { ...state, rooms: [...state.rooms, { id: roomId, members: [playerId], completedAtMs: null }] };
    });
  }

  joinRoom(playerId: string, roomId: string, expectedVersion: number, nowMs: number): Promise<GroupingState> {
    return this.update(expectedVersion, state => {
      this.requireJoinable(state, playerId, nowMs);
      const room = state.rooms.find(candidate => candidate.id === roomId);
      if (!room) throw new RollupError('MISSING_ROOM', 'Room does not exist');
      if (room.completedAtMs !== null || room.members.length >= state.calledSize) throw new RollupError('ROOM_FULL', 'Room is already complete');
      if (state.rooms.some(candidate => candidate.members.includes(playerId))) throw new RollupError('ALREADY_GROUPED', 'Player already belongs to a room');
      const members = [...room.members, playerId];
      return { ...state, rooms: state.rooms.map(candidate => candidate.id === roomId ? { ...candidate, members, completedAtMs: members.length === state.calledSize ? nowMs : null } : candidate) };
    });
  }

  leaveRoom(playerId: string, expectedVersion: number, nowMs: number): Promise<GroupingState> {
    return this.update(expectedVersion, state => {
      this.requireJoinable(state, playerId, nowMs);
      const room = state.rooms.find(candidate => candidate.members.includes(playerId));
      if (!room) throw new RollupError('NOT_GROUPED', 'Player is not in a room');
      if (room.completedAtMs !== null) throw new RollupError('ROOM_LOCKED', 'A complete room cannot be left');
      const rooms = state.rooms.flatMap(candidate => {
        if (candidate.id !== room.id) return [candidate];
        const members = candidate.members.filter(member => member !== playerId);
        return members.length ? [{ ...candidate, members }] : [];
      });
      return { ...state, rooms };
    });
  }

  closeRound(expectedVersion: number, nowMs: number): Promise<GroupingState> {
    return this.update(expectedVersion, state => {
      requireTimestamp(nowMs, 'Close time');
      if (state.phase !== 'grouping') throw new RollupError('INVALID_PHASE', 'Grouping is not active');
      if (nowMs < state.deadlineMs) throw new RollupError('TOO_EARLY', 'The server deadline has not passed');
      const complete = state.rooms.filter(room => room.members.length === state.calledSize && room.completedAtMs !== null).map(cloneRoom);
      const grouped = new Set(complete.flatMap(room => room.members));
      const ungrouped = state.activePlayers.filter(player => !grouped.has(player));
      return { ...state, phase: 'closed', rooms: complete, ungrouped };
    });
  }

  commitAndUndelegate(expectedVersion: number): Promise<GroupingState> {
    return this.update(expectedVersion, async state => {
      if (state.phase !== 'closed') throw new RollupError('INVALID_PHASE', 'Close the server deadline before committing');
      const committed = canonicalCommit(state);
      const result = await this.transport.commitAndUndelegate(committed);
      requireText(result.commitTx, 'Commit transaction');
      requireText(result.undelegationTx, 'Undelegation transaction');
      return { ...state, phase: 'committed', committedRooms: committed.rooms, committedUngrouped: committed.ungrouped, commitTx: result.commitTx, undelegationTx: result.undelegationTx };
    });
  }

  private requireJoinable(state: GroupingState, playerId: string, nowMs: number): void {
    requireText(playerId, 'Player ID');
    requireTimestamp(nowMs, 'Action time');
    if (state.phase !== 'grouping') throw new RollupError('INVALID_PHASE', 'Grouping is not active');
    if (nowMs >= state.deadlineMs) throw new RollupError('DEADLINE_PASSED', 'The server deadline has passed');
    if (!state.activePlayers.includes(playerId)) throw new RollupError('NOT_ACTIVE', 'Player is not active in this round');
  }
}
