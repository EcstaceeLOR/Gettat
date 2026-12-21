/** Pure, deterministic Mingle match rules. No clock, network, or chain calls occur here. */

export const LINEUP_SIZE = 5;
export const GROUP_SIZES = [2, 3, 4] as const;
export const GROUPING_DURATION_MS = 3 * 60 * 1_000;

export type GroupSize = (typeof GROUP_SIZES)[number];
export type Phase =
  | 'lobby'
  | 'portfolio-lock'
  | 'first-call'
  | 'first-grouping'
  | 'first-result'
  | 'second-call'
  | 'second-grouping'
  | 'final-result'
  | 'cancelled'
  | 'settled'
  | 'refunded';

export type CancelReason = 'NO_FEASIBLE_FIRST_CALL' | 'NO_FEASIBLE_SECOND_CALL' | 'NO_COMPLETE_FINAL_TEAM';

export class RuleError extends Error {
  constructor(public readonly code: string, message: string) {
    super(message);
    this.name = 'RuleError';
  }
}

export interface GroupCall {
  readonly size: GroupSize;
  readonly eligibleSizes: readonly GroupSize[];
  /** Decimal representation of the 256-bit VRF output. */
  readonly vrfValue: string;
  readonly revealedAtMs: number;
  /** MagicBlock request/callback evidence. Unit tests may omit these fields; production callbacks must persist them. */
  readonly requestId?: string;
  readonly requestTx?: string;
  readonly callbackTx?: string;
  readonly proof?: string;
}

export interface Room {
  readonly id: string;
  readonly members: readonly string[];
  readonly completedAtMs: number | null;
}

export interface TeamScore {
  readonly roomId: string;
  readonly members: readonly string[];
  /** Sum of all pairwise intersection counts. */
  readonly totalSharedPairs: number;
  /** Number of teammate comparisons, C(k, 2). */
  readonly comparisons: number;
  readonly averageOverlap: number;
  readonly completedAtMs: number;
}

export interface MatchState {
  readonly id: string;
  readonly version: number;
  readonly phase: Phase;
  readonly entrants: readonly string[];
  readonly lineups: Readonly<Record<string, readonly string[]>>;
  readonly activePlayers: readonly string[];
  readonly pendingEligibleSizes: readonly GroupSize[];
  readonly firstCall: GroupCall | null;
  readonly secondCall: GroupCall | null;
  readonly currentRooms: readonly Room[];
  readonly firstRoundRooms: readonly Room[];
  readonly secondRoundRooms: readonly Room[];
  readonly firstRoundUngrouped: readonly string[];
  readonly secondRoundUngrouped: readonly string[];
  readonly deadlineMs: number | null;
  readonly lastEventAtMs: number | null;
  readonly winner: TeamScore | null;
  readonly cancellationReason: CancelReason | null;
  readonly settlementTx: string | null;
  readonly refundTx: string | null;
}

type Versioned = { readonly expectedVersion: number };
export type MatchAction = Versioned & (
  | { readonly type: 'JOIN_LOBBY'; readonly playerId: string }
  | { readonly type: 'START_PORTFOLIO_LOCK' }
  | { readonly type: 'LOCK_LINEUP'; readonly playerId: string; readonly pairIds: readonly string[] }
  | { readonly type: 'REQUEST_FIRST_CALL' }
  | { readonly type: 'REVEAL_FIRST_CALL'; readonly vrfValue: bigint; readonly nowMs: number; readonly requestId?: string; readonly requestTx?: string; readonly callbackTx?: string; readonly proof?: string }
  | { readonly type: 'OPEN_ROOM'; readonly playerId: string; readonly roomId: string; readonly nowMs: number }
  | { readonly type: 'JOIN_ROOM'; readonly playerId: string; readonly roomId: string; readonly nowMs: number }
  | { readonly type: 'LEAVE_ROOM'; readonly playerId: string; readonly nowMs: number }
  | { readonly type: 'CLOSE_FIRST_ROUND'; readonly nowMs: number }
  | { readonly type: 'REQUEST_SECOND_CALL' }
  | { readonly type: 'REVEAL_SECOND_CALL'; readonly vrfValue: bigint; readonly nowMs: number; readonly requestId?: string; readonly requestTx?: string; readonly callbackTx?: string; readonly proof?: string }
  | { readonly type: 'CLOSE_SECOND_ROUND'; readonly nowMs: number }
  | { readonly type: 'RECORD_SETTLEMENT'; readonly transactionId: string }
  | { readonly type: 'RECORD_REFUND'; readonly transactionId: string }
);

function fail(code: string, message: string): never {
  throw new RuleError(code, message);
}

function requirePhase(state: MatchState, phase: Phase): void {
  if (state.phase !== phase) fail('INVALID_PHASE', `Expected ${phase}; found ${state.phase}`);
}

function requireId(value: string, kind: string): void {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(value)) fail('INVALID_ID', `${kind} must be a nonempty stable ID`);
}

function requireTimestamp(value: number): void {
  if (!Number.isSafeInteger(value) || value < 0 ||
      !Number.isSafeInteger(value + GROUPING_DURATION_MS)) {
    fail('INVALID_TIME', 'Expected a nonnegative millisecond timestamp with room for the deadline');
  }
}

function vrfEvidence(action: { requestId?: string; requestTx?: string; callbackTx?: string; proof?: string }): Pick<GroupCall, 'requestId' | 'requestTx' | 'callbackTx' | 'proof'> {
  const values = [action.requestId, action.requestTx, action.callbackTx, action.proof];
  if (values.some(value => value !== undefined && (!value || value.trim() !== value))) fail('INVALID_VRF_EVIDENCE', 'VRF evidence fields must be nonempty when supplied');
  if (values.some(value => value !== undefined) && values.some(value => value === undefined)) fail('INVALID_VRF_EVIDENCE', 'VRF request, callback and proof evidence must be complete');
  const evidence: { requestId?: string; requestTx?: string; callbackTx?: string; proof?: string } = {};
  if (action.requestId !== undefined) evidence.requestId = action.requestId;
  if (action.requestTx !== undefined) evidence.requestTx = action.requestTx;
  if (action.callbackTx !== undefined) evidence.callbackTx = action.callbackTx;
  if (action.proof !== undefined) evidence.proof = action.proof;
  return evidence;
}

function requireEntrant(state: MatchState, playerId: string): void {
  if (!state.entrants.includes(playerId)) fail('NOT_ENTRANT', `${playerId} is not in this match`);
}

export function validateLineup(pairIds: readonly string[]): readonly string[] {
  if (pairIds.length !== LINEUP_SIZE) fail('INVALID_LINEUP', `A lineup needs ${LINEUP_SIZE} pairs`);
  if (pairIds.some(id => typeof id !== 'string' || id.length === 0 || id.trim() !== id)) {
    fail('INVALID_LINEUP', 'Pair IDs must be nonempty canonical strings');
  }
  if (new Set(pairIds).size !== LINEUP_SIZE) fail('INVALID_LINEUP', 'Pair IDs must be unique');
  return [...pairIds];
}

function requirePlayerCount(playerCount: number): void {
  if (!Number.isSafeInteger(playerCount) || playerCount < 0) fail('INVALID_ROSTER', 'Invalid player count');
}

export function eligibleSecondCallSizes(playerCount: number, firstCall: GroupSize): GroupSize[] {
  requirePlayerCount(playerCount);
  if (!GROUP_SIZES.includes(firstCall)) fail('INVALID_CALL', 'First call must be 2, 3, or 4');
  return GROUP_SIZES.filter(size => size !== firstCall && Math.floor(playerCount / size) >= 2);
}

export function eligibleFirstCallSizes(playerCount: number): GroupSize[] {
  requirePlayerCount(playerCount);
  return GROUP_SIZES.filter(size => {
    const possibleSurvivors = Math.floor(playerCount / size) * size;
    return Math.floor(playerCount / size) >= 2 && eligibleSecondCallSizes(possibleSurvivors, size).length > 0;
  });
}

/** Unbiased mapping from a 256-bit VRF value. A value in the tiny rejection tail requires a fresh draw. */
export function selectGroupSize(eligibleSizes: readonly GroupSize[], vrfValue: bigint): GroupSize {
  const candidates = [...eligibleSizes].sort((a, b) => a - b);
  if (!candidates.length || new Set(candidates).size !== candidates.length ||
      candidates.some(size => !GROUP_SIZES.includes(size))) fail('INVALID_CALL', 'Invalid eligible size set');
  const range = 1n << 256n;
  if (vrfValue < 0n || vrfValue >= range) fail('INVALID_VRF', 'Expected a 256-bit VRF value');
  const count = BigInt(candidates.length);
  const limit = (range / count) * count;
  if (vrfValue >= limit) fail('VRF_RETRY_REQUIRED', 'VRF value falls in the unbiased-mapping rejection tail');
  return candidates[Number(vrfValue % count)]!;
}

export function sharedPairCount(first: readonly string[], second: readonly string[]): number {
  const a = validateLineup(first);
  const b = new Set(validateLineup(second));
  return a.filter(pair => b.has(pair)).length;
}

export function scoreTeam(room: Room, lineups: Readonly<Record<string, readonly string[]>>): TeamScore {
  if (room.completedAtMs === null || room.members.length < 2 || room.members.length > 4 ||
      new Set(room.members).size !== room.members.length) fail('INVALID_TEAM', 'Expected a complete, unique team');
  let totalSharedPairs = 0;
  let comparisons = 0;
  for (let i = 0; i < room.members.length; i++) {
    for (let j = i + 1; j < room.members.length; j++) {
      const first = lineups[room.members[i]!];
      const second = lineups[room.members[j]!];
      if (!first || !second) fail('MISSING_LINEUP', 'Every team member needs a locked lineup');
      totalSharedPairs += sharedPairCount(first, second);
      comparisons++;
    }
  }
  return {
    roomId: room.id,
    members: [...room.members],
    totalSharedPairs,
    comparisons,
    averageOverlap: totalSharedPairs / comparisons,
    completedAtMs: room.completedAtMs,
  };
}

/** Highest overlap, then earliest completion, then stable room ID. Does not mutate the input. */
export function rankTeams(rooms: readonly Room[], lineups: Readonly<Record<string, readonly string[]>>): TeamScore[] {
  return rooms.map(room => scoreTeam(room, lineups)).sort((a, b) => {
    const overlapOrder = b.totalSharedPairs * a.comparisons - a.totalSharedPairs * b.comparisons;
    return overlapOrder || a.completedAtMs - b.completedAtMs ||
      (a.roomId < b.roomId ? -1 : a.roomId > b.roomId ? 1 : 0);
  });
}

export function createMatch(id: string): MatchState {
  requireId(id, 'Match ID');
  return {
    id, version: 0, phase: 'lobby', entrants: [], lineups: {}, activePlayers: [],
    pendingEligibleSizes: [], firstCall: null, secondCall: null, currentRooms: [],
    firstRoundRooms: [], secondRoundRooms: [], firstRoundUngrouped: [], secondRoundUngrouped: [],
    deadlineMs: null, lastEventAtMs: null, winner: null, cancellationReason: null,
    settlementTx: null, refundTx: null,
  };
}

function next(state: MatchState, changes: Partial<MatchState>): MatchState {
  return { ...state, ...changes, version: state.version + 1 };
}

function requireGroupingAction(state: MatchState, playerId: string, nowMs: number): GroupSize {
  if (state.phase !== 'first-grouping' && state.phase !== 'second-grouping') {
    fail('INVALID_PHASE', 'Rooms are only available during grouping');
  }
  requireTimestamp(nowMs);
  if (state.lastEventAtMs !== null && nowMs < state.lastEventAtMs) fail('STALE_TIME', 'Action time moved backward');
  if (state.deadlineMs === null || nowMs >= state.deadlineMs) fail('DEADLINE_PASSED', 'Grouping has ended');
  if (!state.activePlayers.includes(playerId)) fail('NOT_ACTIVE', `${playerId} is not active`);
  return state.phase === 'first-grouping' ? state.firstCall!.size : state.secondCall!.size;
}

function requireCloseTime(state: MatchState, nowMs: number): void {
  requireTimestamp(nowMs);
  if (state.lastEventAtMs !== null && nowMs < state.lastEventAtMs) fail('STALE_TIME', 'Action time moved backward');
  if (state.deadlineMs === null || nowMs < state.deadlineMs) fail('TOO_EARLY', 'Grouping deadline has not passed');
}

function roomOf(state: MatchState, playerId: string): Room | undefined {
  return state.currentRooms.find(room => room.members.includes(playerId));
}

function completeRooms(state: MatchState, size: GroupSize): Room[] {
  return state.currentRooms.filter(room => room.members.length === size);
}

export function transition(state: MatchState, action: MatchAction): MatchState {
  if (action.expectedVersion !== state.version) fail('STALE_VERSION', 'Match version changed; refresh before acting');

  switch (action.type) {
    case 'JOIN_LOBBY': {
      requirePhase(state, 'lobby');
      requireId(action.playerId, 'Player ID');
      if (state.entrants.includes(action.playerId)) fail('DUPLICATE_PLAYER', 'Player already joined');
      const entrants = [...state.entrants, action.playerId];
      return next(state, { entrants, activePlayers: entrants });
    }
    case 'START_PORTFOLIO_LOCK': {
      requirePhase(state, 'lobby');
      if (!state.entrants.length) fail('EMPTY_LOBBY', 'Cannot lock an empty lobby');
      return next(state, { phase: 'portfolio-lock' });
    }
    case 'LOCK_LINEUP': {
      requirePhase(state, 'portfolio-lock');
      requireEntrant(state, action.playerId);
      if (state.lineups[action.playerId]) fail('DUPLICATE_LINEUP', 'Lineup is already locked');
      return next(state, { lineups: { ...state.lineups, [action.playerId]: validateLineup(action.pairIds) } });
    }
    case 'REQUEST_FIRST_CALL': {
      requirePhase(state, 'portfolio-lock');
      if (state.entrants.some(player => !state.lineups[player])) fail('UNLOCKED_LINEUP', 'All entrants must lock first');
      const eligible = eligibleFirstCallSizes(state.entrants.length);
      if (!eligible.length) return next(state, { phase: 'cancelled', cancellationReason: 'NO_FEASIBLE_FIRST_CALL' });
      return next(state, { phase: 'first-call', pendingEligibleSizes: eligible });
    }
    case 'REVEAL_FIRST_CALL': {
      requirePhase(state, 'first-call');
      requireTimestamp(action.nowMs);
      const size = selectGroupSize(state.pendingEligibleSizes, action.vrfValue);
      const evidence = vrfEvidence(action);
      return next(state, {
        phase: 'first-grouping', firstCall: {
          size, eligibleSizes: [...state.pendingEligibleSizes], vrfValue: action.vrfValue.toString(),
          revealedAtMs: action.nowMs, ...evidence,
        },
        pendingEligibleSizes: [], deadlineMs: action.nowMs + GROUPING_DURATION_MS,
        lastEventAtMs: action.nowMs, currentRooms: [],
      });
    }
    case 'OPEN_ROOM': {
      requireGroupingAction(state, action.playerId, action.nowMs);
      requireId(action.roomId, 'Room ID');
      if (state.currentRooms.some(room => room.id === action.roomId)) fail('DUPLICATE_ROOM', 'Room ID is already open');
      if (roomOf(state, action.playerId)) fail('ALREADY_GROUPED', 'Leave the incomplete room first');
      return next(state, {
        currentRooms: [...state.currentRooms, { id: action.roomId, members: [action.playerId], completedAtMs: null }],
        lastEventAtMs: action.nowMs,
      });
    }
    case 'JOIN_ROOM': {
      const size = requireGroupingAction(state, action.playerId, action.nowMs);
      if (roomOf(state, action.playerId)) fail('ALREADY_GROUPED', 'Leave the incomplete room first');
      const room = state.currentRooms.find(candidate => candidate.id === action.roomId);
      if (!room) fail('MISSING_ROOM', 'Room does not exist');
      if (room.members.length >= size) fail('ROOM_FULL', 'Room is already complete');
      const members = [...room.members, action.playerId];
      return next(state, {
        currentRooms: state.currentRooms.map(candidate => candidate.id === room.id
          ? { ...candidate, members, completedAtMs: members.length === size ? action.nowMs : null }
          : candidate),
        lastEventAtMs: action.nowMs,
      });
    }
    case 'LEAVE_ROOM': {
      requireGroupingAction(state, action.playerId, action.nowMs);
      const room = roomOf(state, action.playerId);
      if (!room) fail('NOT_GROUPED', 'Player is not in a room');
      if (room.completedAtMs !== null) fail('ROOM_LOCKED', 'A complete room cannot be left');
      return next(state, {
        currentRooms: state.currentRooms.flatMap(candidate => {
          if (candidate.id !== room.id) return [candidate];
          const members = candidate.members.filter(player => player !== action.playerId);
          return members.length ? [{ ...candidate, members }] : [];
        }),
        lastEventAtMs: action.nowMs,
      });
    }
    case 'CLOSE_FIRST_ROUND': {
      requirePhase(state, 'first-grouping');
      requireCloseTime(state, action.nowMs);
      const complete = completeRooms(state, state.firstCall!.size);
      const advancingRooms = rankTeams(complete, state.lineups).slice(0, 3);
      const activePlayers = advancingRooms.flatMap(room => room.members);
      const groupedPlayers = complete.flatMap(room => room.members);
      const firstRoundUngrouped = state.entrants.filter(player => !groupedPlayers.includes(player));
      const eligible = eligibleSecondCallSizes(activePlayers.length, state.firstCall!.size);
      return next(state, {
        phase: eligible.length ? 'first-result' : 'cancelled',
        cancellationReason: eligible.length ? null : 'NO_FEASIBLE_SECOND_CALL',
        activePlayers, firstRoundUngrouped, firstRoundRooms: state.currentRooms,
        currentRooms: [], deadlineMs: null, lastEventAtMs: action.nowMs,
      });
    }
    case 'REQUEST_SECOND_CALL': {
      requirePhase(state, 'first-result');
      const eligible = eligibleSecondCallSizes(state.activePlayers.length, state.firstCall!.size);
      if (!eligible.length) fail('NO_FEASIBLE_CALL', 'Second call is no longer feasible');
      return next(state, { phase: 'second-call', pendingEligibleSizes: eligible });
    }
    case 'REVEAL_SECOND_CALL': {
      requirePhase(state, 'second-call');
      requireTimestamp(action.nowMs);
      if (state.lastEventAtMs !== null && action.nowMs < state.lastEventAtMs) fail('STALE_TIME', 'Call time moved backward');
      const size = selectGroupSize(state.pendingEligibleSizes, action.vrfValue);
      const evidence = vrfEvidence(action);
      return next(state, {
        phase: 'second-grouping', secondCall: {
          size, eligibleSizes: [...state.pendingEligibleSizes], vrfValue: action.vrfValue.toString(),
          revealedAtMs: action.nowMs, ...evidence,
        },
        pendingEligibleSizes: [], deadlineMs: action.nowMs + GROUPING_DURATION_MS,
        lastEventAtMs: action.nowMs, currentRooms: [],
      });
    }
    case 'CLOSE_SECOND_ROUND': {
      requirePhase(state, 'second-grouping');
      requireCloseTime(state, action.nowMs);
      const complete = completeRooms(state, state.secondCall!.size);
      const grouped = complete.flatMap(room => room.members);
      const secondRoundUngrouped = state.activePlayers.filter(player => !grouped.includes(player));
      const winner = complete.length ? rankTeams(complete, state.lineups)[0]! : null;
      return next(state, {
        phase: winner ? 'final-result' : 'cancelled',
        cancellationReason: winner ? null : 'NO_COMPLETE_FINAL_TEAM',
        secondRoundUngrouped, secondRoundRooms: state.currentRooms,
        currentRooms: [], deadlineMs: null, lastEventAtMs: action.nowMs,
        activePlayers: winner ? [...winner.members] : [], winner,
      });
    }
    case 'RECORD_SETTLEMENT': {
      requirePhase(state, 'final-result');
      if (!action.transactionId.trim()) fail('INVALID_TX', 'Settlement transaction ID is required');
      return next(state, { phase: 'settled', settlementTx: action.transactionId });
    }
    case 'RECORD_REFUND': {
      requirePhase(state, 'cancelled');
      if (!action.transactionId.trim()) fail('INVALID_TX', 'Refund transaction ID is required');
      return next(state, { phase: 'refunded', refundTx: action.transactionId });
    }
  }
}
