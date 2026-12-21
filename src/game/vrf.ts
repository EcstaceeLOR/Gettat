import { selectGroupSize, type GroupSize } from './rules.js';

export type VrfRound = 'first' | 'second';
export type VrfStatus = 'pending' | 'fulfilled' | 'failed';

export interface MagicBlockVrfPayload {
  readonly requestId: string;
  readonly matchId: string;
  readonly round: VrfRound;
  readonly eligibleSizes: readonly GroupSize[];
  readonly rosterHash: string;
  /** 32-byte caller seed, serialized as lowercase hex for the onchain request. */
  readonly callerSeed: string;
  readonly oracleQueue: string;
  readonly callbackProgramId: string;
  readonly callbackDiscriminator: string;
}

export interface MagicBlockVrfTransport {
  requestRandomness(payload: MagicBlockVrfPayload): Promise<{ requestTx: string }>;
}

export interface VrfRequest {
  readonly requestId: string;
  readonly matchId: string;
  readonly round: VrfRound;
  readonly eligibleSizes: readonly GroupSize[];
  readonly rosterHash: string;
  readonly callerSeed: string;
  readonly oracleQueue: string;
  readonly callbackProgramId: string;
  readonly callbackDiscriminator: string;
  readonly requestedAtMs: number;
  readonly status: VrfStatus;
  readonly requestTx: string | null;
  readonly callbackTx: string | null;
  readonly proof: string | null;
  readonly randomnessHex: string | null;
  readonly selectedSize: GroupSize | null;
  readonly failure: string | null;
}

export class VrfError extends Error {
  constructor(public readonly code: string, message: string) {
    super(message);
    this.name = 'VrfError';
  }
}

function requireText(value: string, kind: string): void {
  if (typeof value !== 'string' || !value || value.trim() !== value) throw new VrfError('INVALID_VRF_REQUEST', `${kind} must be a nonempty stable string`);
}

function requireSeed(seed: string): void {
  if (!/^[0-9a-f]{64}$/i.test(seed)) throw new VrfError('INVALID_VRF_REQUEST', 'Caller seed must be exactly 32 bytes of hex');
}

function requireSizes(sizes: readonly GroupSize[]): GroupSize[] {
  const normalized = [...sizes].sort((a, b) => a - b);
  if (!normalized.length || new Set(normalized).size !== normalized.length || normalized.some(size => size !== 2 && size !== 3 && size !== 4)) {
    throw new VrfError('INVALID_VRF_REQUEST', 'VRF candidates must be a unique subset of 2, 3, and 4');
  }
  return normalized;
}

function validateRequestInput(input: Omit<MagicBlockVrfPayload, 'requestId'> & { requestId: string }): MagicBlockVrfPayload {
  requireText(input.requestId, 'Request ID');
  requireText(input.matchId, 'Match ID');
  requireText(input.rosterHash, 'Roster hash');
  requireText(input.oracleQueue, 'Oracle queue');
  requireText(input.callbackProgramId, 'Callback program ID');
  requireText(input.callbackDiscriminator, 'Callback discriminator');
  requireSeed(input.callerSeed);
  return { ...input, eligibleSizes: requireSizes(input.eligibleSizes) };
}

function parseRandomness(randomnessHex: string): bigint {
  if (!/^[0-9a-f]{64}$/i.test(randomnessHex)) throw new VrfError('INVALID_VRF_CALLBACK', 'VRF randomness must be exactly 32 bytes of hex');
  return BigInt(`0x${randomnessHex}`);
}

export class MagicBlockVrfCoordinator {
  private readonly requests = new Map<string, VrfRequest>();

  constructor(private readonly transport: MagicBlockVrfTransport) {}

  get(requestId: string): VrfRequest | null { return this.requests.get(requestId) || null; }

  async request(input: Omit<MagicBlockVrfPayload, 'requestId'> & { requestId: string }, requestedAtMs: number): Promise<VrfRequest> {
    if (!Number.isSafeInteger(requestedAtMs) || requestedAtMs < 0) throw new VrfError('INVALID_VRF_REQUEST', 'Request timestamp must be nonnegative');
    const payload = validateRequestInput(input);
    for (const request of this.requests.values()) {
      if (request.matchId === payload.matchId && request.round === payload.round && request.status === 'pending') {
        throw new VrfError('REQUEST_PENDING', `A ${payload.round} round request is already pending`);
      }
    }
    const pending: VrfRequest = {
      ...payload, requestedAtMs, status: 'pending', requestTx: null, callbackTx: null, proof: null,
      randomnessHex: null, selectedSize: null, failure: null,
    };
    this.requests.set(payload.requestId, pending);
    try {
      const result = await this.transport.requestRandomness(payload);
      requireText(result.requestTx, 'Request transaction');
      const fulfilledTransport: VrfRequest = { ...pending, requestTx: result.requestTx };
      this.requests.set(payload.requestId, fulfilledTransport);
      return fulfilledTransport;
    } catch (error) {
      const failed: VrfRequest = { ...pending, status: 'failed', failure: error instanceof Error ? error.message : 'MagicBlock request failed' };
      this.requests.set(payload.requestId, failed);
      throw new VrfError('REQUEST_FAILED', failed.failure ?? 'MagicBlock request failed');
    }
  }

  fulfill(requestId: string, randomnessHex: string, callbackTx: string, proof: string): VrfRequest {
    const current = this.requests.get(requestId);
    if (!current) throw new VrfError('UNKNOWN_REQUEST', 'VRF request does not exist');
    if (current.status !== 'pending') throw new VrfError('REQUEST_CLOSED', 'VRF request has already completed');
    requireText(callbackTx, 'Callback transaction');
    requireText(proof, 'VRF proof');
    const randomness = parseRandomness(randomnessHex);
    let selectedSize: GroupSize;
    try { selectedSize = selectGroupSize(current.eligibleSizes, randomness); }
    catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'VRF_RETRY_REQUIRED') {
        throw new VrfError('VRF_RETRY_REQUIRED', 'MagicBlock returned a rejection-tail value; request a fresh callback');
      }
      throw error;
    }
    const fulfilled: VrfRequest = { ...current, status: 'fulfilled', callbackTx, proof, randomnessHex: randomnessHex.toLowerCase(), selectedSize, failure: null };
    this.requests.set(requestId, fulfilled);
    return fulfilled;
  }

  fail(requestId: string, reason: string): VrfRequest {
    const current = this.requests.get(requestId);
    if (!current) throw new VrfError('UNKNOWN_REQUEST', 'VRF request does not exist');
    if (current.status !== 'pending') throw new VrfError('REQUEST_CLOSED', 'VRF request has already completed');
    requireText(reason, 'Failure reason');
    const failed: VrfRequest = { ...current, status: 'failed', failure: reason };
    this.requests.set(requestId, failed);
    return failed;
  }

  async retry(requestId: string, replacementRequestId: string, requestedAtMs: number): Promise<VrfRequest> {
    const previous = this.requests.get(requestId);
    if (!previous) throw new VrfError('UNKNOWN_REQUEST', 'VRF request does not exist');
    if (previous.status !== 'failed') throw new VrfError('REQUEST_NOT_RETRYABLE', 'Only failed VRF requests can be retried');
    return this.request({
      requestId: replacementRequestId, matchId: previous.matchId, round: previous.round,
      eligibleSizes: previous.eligibleSizes, rosterHash: previous.rosterHash, callerSeed: previous.callerSeed,
      oracleQueue: previous.oracleQueue, callbackProgramId: previous.callbackProgramId,
      callbackDiscriminator: previous.callbackDiscriminator,
    }, requestedAtMs);
  }
}
