import assert from 'node:assert/strict';
import test from 'node:test';
import { MagicBlockVrfCoordinator, VrfError, type MagicBlockVrfTransport } from '../src/game/vrf.js';

const input = {
  requestId: 'request-first-1', matchId: 'match-1', round: 'first' as const,
  eligibleSizes: [4, 2, 3] as const, rosterHash: 'sha256:roster', callerSeed: '00'.repeat(32),
  oracleQueue: 'Cuj97ggrhhidhbu39TijNVqE74xvKJ69gDervRUXAxGh', callbackProgramId: 'GettatVrf111111111111111111111111111111111', callbackDiscriminator: 'callback_group_size',
};

test('MagicBlock VRF lifecycle persists candidates, proof links and deterministic selection', async () => {
  const transport: MagicBlockVrfTransport = { requestRandomness: async payload => ({ requestTx: `tx-${payload.requestId}` }) };
  const coordinator = new MagicBlockVrfCoordinator(transport);
  const pending = await coordinator.request(input, 1000);
  assert.equal(pending.status, 'pending');
  assert.equal(pending.requestTx, 'tx-request-first-1');
  assert.deepEqual(pending.eligibleSizes, [2, 3, 4]);
  await assert.rejects(() => coordinator.request({ ...input, requestId: 'request-first-2' }, 1001), { code: 'REQUEST_PENDING' });
  const fulfilled = coordinator.fulfill(input.requestId, '00'.repeat(32), 'callback-tx-1', 'proof-1');
  assert.equal(fulfilled.status, 'fulfilled');
  assert.equal(fulfilled.selectedSize, 2);
  assert.equal(fulfilled.proof, 'proof-1');
  assert.throws(() => coordinator.fulfill(input.requestId, '00'.repeat(32), 'callback-tx-2', 'proof-2'), { code: 'REQUEST_CLOSED' });
});

test('failed MagicBlock requests retry with a new request and reject malformed callbacks', async () => {
  let attempts = 0;
  const transport: MagicBlockVrfTransport = { requestRandomness: async () => {
    attempts++;
    if (attempts === 1) throw new Error('oracle queue unavailable');
    return { requestTx: 'tx-retry' };
  } };
  const coordinator = new MagicBlockVrfCoordinator(transport);
  await assert.rejects(() => coordinator.request(input, 1000), { code: 'REQUEST_FAILED' });
  assert.equal(coordinator.get(input.requestId)?.status, 'failed');
  const retried = await coordinator.retry(input.requestId, 'request-first-retry', 2000);
  assert.equal(retried.status, 'pending');
  assert.equal(retried.requestTx, 'tx-retry');
  assert.throws(() => coordinator.fulfill(retried.requestId, '00', 'callback', 'proof'), VrfError);
  assert.throws(() => coordinator.fulfill(retried.requestId, 'ff'.repeat(32), 'callback', 'proof'), { code: 'VRF_RETRY_REQUIRED' });
});
