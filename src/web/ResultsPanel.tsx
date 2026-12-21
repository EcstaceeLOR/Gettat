import { useMemo, useState } from 'react';
import { commitRefund, commitSettlement, createEscrow, recordPayout, recordPayoutFailure, recordRefund, type EscrowState } from '../game/escrow.js';
import { buildWinnerPayoutReview, settlementDisplayState, type SettlementDisplayState } from '../game/results.js';
import type { PriceSnapshot } from '../game/prices.js';
import { Button, RoundBadge } from './components.js';

const winnerMembers = ['alice', 'bob'] as const;
const winnerNames: Record<string, string> = { alice: 'Alice', bob: 'Bob' };
const lineups: Readonly<Record<string, readonly string[]>> = {
  alice: ['sol-usdc', 'btc-usdc', 'eth-usdc', 'jup-sol', 'bonk-sol'],
  bob: ['sol-usdc', 'btc-usdc', 'eth-usdc', 'ray-sol', 'sigma-sol'],
};
const pairIds = [...new Set(Object.values(lineups).flat())];

function snapshot(capturedAtMs: number, source: string, prices: Record<string, string>): PriceSnapshot {
  return {
    capturedAtMs,
    source,
    records: Object.fromEntries(pairIds.map(pairId => [pairId, {
      pairId,
      price: prices[pairId] ?? '100.000000',
      source,
      observedAtMs: capturedAtMs,
      precision: 6,
    }])),
  };
}

const startSnapshot = snapshot(1_700_000_000_000, 'demo-price-oracle', Object.fromEntries(pairIds.map(pairId => [pairId, '100.000000'])));
const endSnapshot = snapshot(1_700_000_180_000, 'demo-price-oracle', {
  'sol-usdc': '112.000000', 'btc-usdc': '108.000000', 'eth-usdc': '104.000000',
  'jup-sol': '130.000000', 'bonk-sol': '125.000000', 'ray-sol': '95.000000', 'sigma-sol': '118.000000',
});

type VrflCall = { label: string; size: string; eligible: string; request: string; callback: string; proof: string };
const vrfCalls: VrflCall[] = [
  { label: 'FIRST CALL · SURVIVAL', size: '03', eligible: '02 · 03', request: 'request-r1-demo', callback: 'callback-r1-demo', proof: 'proof-r1-demo' },
  { label: 'SECOND CALL · STRATEGY', size: '02', eligible: '02 · 04', request: 'request-r2-demo', callback: 'callback-r2-demo', proof: 'proof-r2-demo' },
];

const statusCopy: Record<SettlementDisplayState, { label: string; message: string }> = {
  pending: { label: 'PENDING', message: 'The score is locked; payout transactions are still awaiting confirmation.' },
  failed: { label: 'FAILED', message: 'A transfer failed. This match is not presented as paid, and can be retried or refunded.' },
  refunded: { label: 'REFUNDED', message: 'The match was cancelled and every deposited stake was returned.' },
  settled: { label: 'SETTLED', message: 'Every recorded test-token payout is confirmed on devnet.' },
};

function demoEscrowStates(): Record<SettlementDisplayState, EscrowState> {
  const base = () => {
    let state = createEscrow('gettat-demo-11', 'gettat-authority', 'usdc-devnet', '1500000');
    state = { ...state, deposits: [
      { wallet: 'alice', signature: 'deposit-alice-demo', amountBaseUnits: '1500000', depositedAtMs: 1_699_999_990_000 },
      { wallet: 'bob', signature: 'deposit-bob-demo', amountBaseUnits: '1500000', depositedAtMs: 1_699_999_990_001 },
    ], potBaseUnits: '3000000' };
    return state;
  };
  const committed = commitSettlement(base(), 'gettat-authority', 'settlement-demo', 'score-demo', winnerMembers, ['1500000', '1500000']);
  const failed = recordPayoutFailure(committed, 'alice', 'tx-failed-demo', 'demo transfer failure');
  const settled = recordPayout(recordPayout(committed, 'alice', 'tx-alice-demo'), 'bob', 'tx-bob-demo');
  const refundPending = commitRefund(base(), 'gettat-authority', 'refund-demo');
  const refunded = recordRefund(recordRefund(refundPending, 'alice', 'tx-refund-alice-demo'), 'bob', 'tx-refund-bob-demo');
  return { pending: committed, failed, settled, refunded };
}

function formatBaseUnits(value: string): string {
  const raw = BigInt(value);
  const whole = raw / 1_000_000n;
  const fraction = (raw % 1_000_000n).toString().padStart(6, '0').replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : whole.toString();
}

function explorerUrl(value: string): string {
  return `https://explorer.solana.com/tx/${value}?cluster=devnet`;
}

function EvidenceLink({ label, value }: { label: string; value: string }) {
  return <a className="results-link" href={explorerUrl(value)} target="_blank" rel="noreferrer">{label} ↗</a>;
}

export function ResultsPanel() {
  const [selectedStatus, setSelectedStatus] = useState<SettlementDisplayState>('settled');
  const escrows = useMemo(() => demoEscrowStates(), []);
  const escrow = escrows[selectedStatus];
  const status = settlementDisplayState(escrow);
  const payouts = useMemo(() => buildWinnerPayoutReview(winnerMembers, lineups, startSnapshot, endSnapshot, 3_000_000n), []);
  const sharedPairs = (lineups.alice ?? []).filter(pairId => (lineups.bob ?? []).includes(pairId));
  const confirmed = escrow.payouts.filter(transfer => transfer.status === 'confirmed').length;

  return (
    <section className="results-section section-pad" id="results" aria-labelledby="results-title">
      <div className="page-width">
        <div className="section-heading results-header">
          <div>
            <span className="eyebrow">05 / 05 FINAL RESULT · PROOF SCREEN</span>
            <h2 id="results-title">Every claim has a receipt.</h2>
            <p>See why the team won, how the pot split, and which chain evidence is still pending.</p>
          </div>
          <RoundBadge round={2} />
        </div>

        <div className="results-warning" role="note">
          <strong>DEVNET TEST TOKENS · NOT REAL USDC</strong>
          <span>This screen is an auditable demo surface. Explorer links and payout statuses become live when the match is wired to production transactions.</span>
        </div>

        <div className="results-statusbar panel">
          <div><span className="eyebrow">SETTLEMENT STATUS</span><strong className={`results-status results-status--${status}`}>{statusCopy[status].label}</strong><p>{statusCopy[status].message}</p></div>
          <fieldset className="results-status-tabs">
            <legend className="sr-only">Preview settlement state</legend>
            {(Object.keys(statusCopy) as SettlementDisplayState[]).map(state => <Button key={state} tone={selectedStatus === state ? 'primary' : 'outline'} aria-pressed={selectedStatus === state} onClick={() => setSelectedStatus(state)}>{statusCopy[state].label}</Button>)}
          </fieldset>
        </div>

        <div className="results-grid">
          <section className="results-card results-card--winner panel" aria-labelledby="winner-proof-title">
            <div className="results-card__heading"><div><span className="eyebrow">WHY THE WINNER WAS CHOSEN</span><h3 id="winner-proof-title">Alice + Bob</h3></div><span className="results-rank">#01</span></div>
            <p className="results-lede">Round two ranks complete teams by pair overlap. Payout performance is evaluated only after this winner is locked.</p>
            <div className="results-metrics"><div><strong>{sharedPairs.length}</strong><span>SHARED PAIRS</span></div><div><strong>3.00</strong><span>AVG OVERLAP</span></div><div><strong>02</strong><span>TEAM SIZE</span></div></div>
            <div className="results-pair-list"><span className="eyebrow">OVERLAPPING PAIRS · EQUAL VALUE</span><strong>{sharedPairs.join(' · ')}</strong></div>
            <div className="results-outcomes"><span className="eyebrow">PLAYER OUTCOMES</span><div><strong>Survived → winner</strong><span>Alice · Bob / Round 1 + Round 2</span></div><div><strong>Eliminated</strong><span>Three players / no complete Round 2 team</span></div></div>
          </section>

          <section className="results-card panel" aria-labelledby="payout-proof-title">
            <div className="results-card__heading"><div><span className="eyebrow">HOW THE POT WAS SPLIT</span><h3 id="payout-proof-title">{formatBaseUnits(escrow.potBaseUnits)} test USDC</h3></div><span className="results-card__tag">{confirmed}/{escrow.payouts.length || escrow.refunds.length || 2} CONFIRMED</span></div>
            <p className="results-lede">Each winner receives a share proportional to virtual lineup growth. The split is separate from team selection.</p>
            <div className="results-payout-list">{payouts.map(payout => <div className="results-payout" key={payout.wallet}><div><strong>{winnerNames[payout.wallet] ?? payout.wallet}</strong><span>{payout.wallet} · {payout.growthFactor.toFixed(3)}× growth</span></div><div><strong>{formatBaseUnits(payout.payoutBaseUnits)}</strong><span>{payout.sharePercent.toFixed(1)}% share</span></div></div>)}</div>
          </section>
        </div>

        <div className="results-grid results-grid--proof">
          <section className="results-card panel" aria-labelledby="price-proof-title">
            <div className="results-card__heading"><div><span className="eyebrow">PRICE PROOF</span><h3 id="price-proof-title">Start → end snapshots</h3></div><span className="results-card__tag">{Object.keys(startSnapshot.records).length} PAIRS</span></div>
            <div className="results-proof-table"><div><span>START</span><strong>{new Date(startSnapshot.capturedAtMs).toISOString()}</strong><em>{startSnapshot.source}</em></div><span className="results-proof-arrow">→</span><div><span>END</span><strong>{new Date(endSnapshot.capturedAtMs).toISOString()}</strong><em>{endSnapshot.source}</em></div></div>
            <p className="results-footnote">Growth is calculated from these immutable decimal price records; no client-side price claim decides the winner.</p>
          </section>
          <section className="results-card panel" aria-labelledby="vrf-proof-title">
            <div className="results-card__heading"><div><span className="eyebrow">MAGICBLOCK VRF PROOF</span><h3 id="vrf-proof-title">Two calls, two rounds</h3></div><span className="results-card__tag">RECORDED</span></div>
            <div className="results-vrf-list">{vrfCalls.map(call => <div className="results-vrf" key={call.label}><div className="results-vrf__number">{call.size}</div><div><strong>{call.label}</strong><span>Eligible: {call.eligible} · {call.request}</span><small><EvidenceLink label="callback" value={call.callback} /> <EvidenceLink label="proof" value={call.proof} /></small></div></div>)}</div>
          </section>
        </div>

        <div className="results-settlement panel">
          <div><span className="eyebrow">CUSTODY RECEIPT</span><h3>{statusCopy[status].label} / match-results-demo</h3><p>Pot: {formatBaseUnits(escrow.potBaseUnits)} test USDC · mint: {escrow.mint}</p></div>
          <div className="results-settlement__links">{escrow.settlementId ? <EvidenceLink label="Settlement transaction" value="settlement-demo" /> : null}{escrow.refundId ? <EvidenceLink label="Refund transaction" value="refund-demo" /> : null}<span className="results-settlement__id">{status === 'failed' ? 'Transfer failure recorded; no paid claim.' : 'State is derived from the escrow transfer ledger.'}</span></div>
        </div>
      </div>
    </section>
  );
}

