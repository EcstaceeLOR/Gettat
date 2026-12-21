import { useMemo } from 'react';
import { growthForLineup, type PriceSnapshot } from '../game/prices.js';
import { RoundBadge } from './components.js';

const winnerMembers = ['alice', 'bob'] as const;
const winnerNames: Record<string, string> = { alice: 'Alice', bob: 'Bob' };
const lineups: Readonly<Record<string, readonly string[]>> = {
  alice: ['sol-usdc', 'btc-usdc', 'eth-usdc', 'jup-sol', 'bonk-sol'],
  bob: ['sol-usdc', 'btc-usdc', 'eth-usdc', 'ray-sol', 'sigma-sol'],
};
const pairIds = [...new Set(Object.values(lineups).flat())];

function snapshot(capturedAtMs: number, source: string, prices: Record<string, string>): PriceSnapshot {
  return { capturedAtMs, source, records: Object.fromEntries(pairIds.map(pairId => [pairId, { pairId, price: prices[pairId] ?? '100.000000', source, observedAtMs: capturedAtMs, precision: 6 }])) };
}

const startSnapshot = snapshot(1_700_000_000_000, 'demo-price-oracle', Object.fromEntries(pairIds.map(pairId => [pairId, '100.000000'])));
const endSnapshot = snapshot(1_700_000_180_000, 'demo-price-oracle', {
  'sol-usdc': '112.000000', 'btc-usdc': '108.000000', 'eth-usdc': '104.000000', 'jup-sol': '130.000000', 'bonk-sol': '125.000000', 'ray-sol': '95.000000', 'sigma-sol': '118.000000',
});
type VrflCall = { label: string; size: string; eligible: string; request: string; callback: string; proof: string };
const vrfCalls: VrflCall[] = [
  { label: 'FIRST CALL · SURVIVAL', size: '03', eligible: '02 · 03', request: 'request-r1-demo', callback: 'callback-r1-demo', proof: 'proof-r1-demo' },
  { label: 'SECOND CALL · STRATEGY', size: '02', eligible: '02 · 04', request: 'request-r2-demo', callback: 'callback-r2-demo', proof: 'proof-r2-demo' },
];
function explorerUrl(value: string): string { return `https://explorer.solana.com/tx/${value}?cluster=devnet`; }
function EvidenceLink({ label, value }: { label: string; value: string }) { return <a className="results-link" href={explorerUrl(value)} target="_blank" rel="noreferrer">{label} ↗</a>; }

export function ResultsPanel() {
  const sharedPairs = (lineups.alice ?? []).filter(pairId => (lineups.bob ?? []).includes(pairId));
  const growth = useMemo(() => winnerMembers.map(wallet => ({ wallet, factor: growthForLineup(lineups[wallet] ?? [], startSnapshot, endSnapshot) })), []);
  return (
    <section className="results-section section-pad" id="results" aria-labelledby="results-title"><div className="page-width">
      <div className="section-heading results-header"><div><span className="eyebrow">05 / 05 FINAL RESULT · PROOF SCREEN</span><h2 id="results-title">Every claim has a receipt.</h2><p>See why the team won and which verifiable records support the virtual result.</p></div><RoundBadge round={2} /></div>
      <div className="results-warning" role="note"><strong>FREE-ENTRY VIRTUAL MATCH</strong><span>No player funds, test tokens, escrow wallet, or payout transaction is required. Any external prize is handled separately from the game state.</span></div>
      <div className="results-grid">
        <section className="results-card results-card--winner panel" aria-labelledby="winner-proof-title"><div className="results-card__heading"><div><span className="eyebrow">WHY THE WINNER WAS CHOSEN</span><h3 id="winner-proof-title">Alice + Bob</h3></div><span className="results-rank">#01</span></div><p className="results-lede">Round two ranks complete teams by pair overlap. Equal-weight virtual lineups decide the winner; no asset is purchased or held.</p><div className="results-metrics"><div><strong>{sharedPairs.length}</strong><span>SHARED PAIRS</span></div><div><strong>3.00</strong><span>AVG OVERLAP</span></div><div><strong>02</strong><span>TEAM SIZE</span></div></div><div className="results-pair-list"><span className="eyebrow">OVERLAPPING PAIRS · EQUAL VALUE</span><strong>{sharedPairs.join(' · ')}</strong></div><div className="results-outcomes"><span className="eyebrow">PLAYER OUTCOMES</span><div><strong>Survived → winner</strong><span>Alice · Bob / Round 1 + Round 2</span></div><div><strong>Eliminated</strong><span>Three players / no complete Round 2 team</span></div></div></section>
        <section className="results-card panel" aria-labelledby="performance-proof-title"><div className="results-card__heading"><div><span className="eyebrow">VIRTUAL PERFORMANCE</span><h3 id="performance-proof-title">Lineup growth</h3></div><span className="results-card__tag">NO PAYOUT</span></div><p className="results-lede">Price snapshots show how each virtual lineup performed. This is an informational score, not a transfer or claim on funds.</p><div className="results-payout-list">{growth.map(item => <div className="results-payout" key={item.wallet}><div><strong>{winnerNames[item.wallet] ?? item.wallet}</strong><span>{item.wallet} · virtual lineup</span></div><div><strong>{item.factor.n.toString()} / {item.factor.d.toString()}</strong><span>growth ratio</span></div></div>)}</div></section>
      </div>
      <div className="results-grid results-grid--proof">
        <section className="results-card panel" aria-labelledby="price-proof-title"><div className="results-card__heading"><div><span className="eyebrow">PRICE PROOF</span><h3 id="price-proof-title">Start → end snapshots</h3></div><span className="results-card__tag">{Object.keys(startSnapshot.records).length} PAIRS</span></div><div className="results-proof-table"><div><span>START</span><strong>{new Date(startSnapshot.capturedAtMs).toISOString()}</strong><em>{startSnapshot.source}</em></div><span className="results-proof-arrow">→</span><div><span>END</span><strong>{new Date(endSnapshot.capturedAtMs).toISOString()}</strong><em>{endSnapshot.source}</em></div></div><p className="results-footnote">Growth is calculated from immutable decimal price records; no client-side price claim decides the winner.</p></section>
        <section className="results-card panel" aria-labelledby="vrf-proof-title"><div className="results-card__heading"><div><span className="eyebrow">MAGICBLOCK VRF PROOF</span><h3 id="vrf-proof-title">Two calls, two rounds</h3></div><span className="results-card__tag">RECORDED</span></div><div className="results-vrf-list">{vrfCalls.map(call => <div className="results-vrf" key={call.label}><div className="results-vrf__number">{call.size}</div><div><strong>{call.label}</strong><span>Eligible: {call.eligible} · {call.request}</span><small><EvidenceLink label="callback" value={call.callback} /> <EvidenceLink label="proof" value={call.proof} /></small></div></div>)}</div></section>
      </div>
      <div className="results-settlement panel"><div><span className="eyebrow">MATCH RECEIPT</span><h3>Virtual result / match-results-demo</h3><p>Winner: Alice + Bob · overlap score: 3.00 · entry: free</p></div><div className="results-settlement__links"><span className="results-settlement__id">State is derived from the recorded lineup, overlap, price, and VRF evidence.</span></div></div>
    </div></section>
  );
}
