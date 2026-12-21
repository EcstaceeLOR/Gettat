import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';
import { FileGroupingPersistence } from '../server/rollup.js';
import {
  createGroupingState,
  EphemeralGroupingCoordinator,
  type CommittedGrouping,
  type EphemeralRollupTransport,
  type GroupingState,
} from '../src/game/rollup.js';

class FakeRollup implements EphemeralRollupTransport {
  readonly delegated: string[] = [];
  readonly committed: CommittedGrouping[] = [];
  async delegate() { this.delegated.push('delegate-tx'); return { delegationTx: 'delegate-tx', sessionId: 'session-1' }; }
  async commitAndUndelegate(state: CommittedGrouping) { this.committed.push(state); return { commitTx: 'commit-tx', undelegationTx: 'undelegate-tx' }; }
}

class MemoryPersistence {
  saved: GroupingState[] = [];
  async save(state: GroupingState): Promise<void> { this.saved.push(state); }
  async load(): Promise<GroupingState | null> { return this.saved.at(-1) || null; }
}

function makeCoordinator() {
  const transport = new FakeRollup();
  const persistence = new MemoryPersistence();
  const initial = createGroupingState('match-1', 1, 2, ['alice', 'bob', 'cara', 'dave'], 300);
  return { coordinator: new EphemeralGroupingCoordinator(initial, transport, persistence), transport, persistence };
}

test('delegation records the ER session and reconnect returns the same state', async () => {
  const { coordinator, transport, persistence } = makeCoordinator();
  let state = await coordinator.delegate('roster-hash', 0);
  assert.equal(state.phase, 'grouping');
  assert.equal(state.delegationTx, 'delegate-tx');
  assert.equal(state.sessionId, 'session-1');
  assert.equal(transport.delegated.length, 1);
  assert.deepEqual(coordinator.reconnect(), state);
  assert.equal(persistence.saved.length, 1);
  const resumed = await EphemeralGroupingCoordinator.resume(createGroupingState('fallback', 1, 2, ['x', 'y'], 500), transport, persistence);
  assert.deepEqual(resumed.snapshot(), state);
});

test('serialized joins are atomic and never overfill a room', async () => {
  const { coordinator } = makeCoordinator();
  let state = await coordinator.delegate('roster-hash', 0);
  state = await coordinator.openRoom('alice', 'room-a', state.version, 10);
  const results = await Promise.allSettled([
    coordinator.joinRoom('bob', 'room-a', state.version, 11),
    coordinator.joinRoom('cara', 'room-a', state.version, 11),
  ]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(results.filter(result => result.status === 'rejected').length, 1);
  const room = coordinator.snapshot().rooms[0]!;
  assert.equal(room.members.length, 2);
  assert.deepEqual(room.members, ['alice', 'bob']);
});

test('multiple rooms and deadline boundaries are enforced', async () => {
  const { coordinator } = makeCoordinator();
  let state = await coordinator.delegate('roster-hash', 0);
  state = await coordinator.openRoom('alice', 'room-a', state.version, 10);
  await assert.rejects(() => coordinator.openRoom('alice', 'room-b', state.version, 11), { code: 'ALREADY_GROUPED' });
  await assert.rejects(() => coordinator.joinRoom('bob', 'room-a', state.version, 300), { code: 'DEADLINE_PASSED' });
  await assert.rejects(() => coordinator.closeRound(state.version, 299), { code: 'TOO_EARLY' });
});

test('only complete rooms survive and final grouping is committed before settlement', async () => {
  const { coordinator, transport } = makeCoordinator();
  let state = await coordinator.delegate('roster-hash', 0);
  state = await coordinator.openRoom('alice', 'room-a', state.version, 10);
  state = await coordinator.joinRoom('bob', 'room-a', state.version, 11);
  state = await coordinator.openRoom('cara', 'room-b', state.version, 12);
  state = await coordinator.closeRound(state.version, 300);
  assert.equal(state.phase, 'closed');
  assert.deepEqual(state.rooms.map(room => room.members), [['alice', 'bob']]);
  assert.deepEqual(state.ungrouped, ['cara', 'dave']);
  state = await coordinator.commitAndUndelegate(state.version);
  assert.equal(state.phase, 'committed');
  assert.deepEqual(state.committedRooms, state.rooms);
  assert.deepEqual(state.committedUngrouped, ['cara', 'dave']);
  assert.equal(state.commitTx, 'commit-tx');
  assert.equal(state.undelegationTx, 'undelegate-tx');
  assert.equal(transport.committed[0]?.stateHash.length, 16);
});

test('a failed commit leaves the closed state retryable and never self-reports survival', async () => {
  const transport: EphemeralRollupTransport = {
    async delegate() { return { delegationTx: 'delegate-tx', sessionId: 'session-1' }; },
    async commitAndUndelegate() { throw new Error('ER unavailable'); },
  };
  const coordinator = new EphemeralGroupingCoordinator(createGroupingState('match-1', 2, 3, ['alice', 'bob', 'cara', 'dave', 'erin', 'finn'], 300), transport);
  let state = await coordinator.delegate('roster-hash', 0);
  state = await coordinator.openRoom('alice', 'room-a', state.version, 10);
  state = await coordinator.joinRoom('bob', 'room-a', state.version, 11);
  state = await coordinator.joinRoom('cara', 'room-a', state.version, 12);
  state = await coordinator.closeRound(state.version, 300);
  await assert.rejects(() => coordinator.commitAndUndelegate(state.version), /ER unavailable/);
  assert.equal(coordinator.snapshot().phase, 'closed');
  assert.deepEqual(coordinator.snapshot().rooms[0]?.members, ['alice', 'bob', 'cara']);
});

test('file persistence restores the same grouping membership after a process reload', async () => {
  const directory = await mkdtemp(resolve('data/test-rollup-'));
  try {
    const persistence = new FileGroupingPersistence(resolve(directory, 'grouping.json'));
    const original = createGroupingState('match-persisted', 1, 2, ['alice', 'bob'], 300);
    await persistence.save(original);
    assert.deepEqual(await persistence.load(), original);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
