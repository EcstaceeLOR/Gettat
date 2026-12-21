import { useState } from 'react';
import { FirstRoundPanel } from './FirstRoundPanel.js';
import { SecondRoundPanel } from './SecondRoundPanel.js';
import { ResultsPanel } from './ResultsPanel.js';
import { LobbyPanel } from './LobbyPanel.js';
import {
  AppShell,
  Button,
  ImpactBalloon,
  PairCard,
  PlayerToken,
  RoundBadge,
  moments,
  type MomentKey,
  type PairPreview,
} from './components.js';

const samplePairs: PairPreview[] = [
  { id: 'sol-usdc', label: 'SOL / USDC', change: '+2.34%' },
  { id: 'btc-usdc', label: 'BTC / USDC', change: '+0.91%' },
  { id: 'eth-usdc', label: 'ETH / USDC', change: '−0.42%' },
  { id: 'jup-sol', label: 'JUP / SOL', change: '+4.82%' },
  { id: 'trump-usdt', label: 'TRUMP / USDT', change: '+1.70%' },
  { id: 'bonk-sol', label: 'BONK / SOL', change: '+8.12%' },
  { id: 'pyth-usdc', label: 'PYTH / USDC', change: '−1.53%' },
  { id: 'ray-sol', label: 'RAY / SOL', change: '+3.64%' },
  { id: 'sigma-sol', label: 'SIGMA / SOL', change: '+5.28%' },
];

const initialSelection = samplePairs.slice(0, 5).map(pair => pair.id);
const momentOrder: MomentKey[] = ['survival', 'grouped', 'strategy', 'eliminated'];
const momentLabels: Record<MomentKey, string> = {
  survival: 'First Round',
  grouped: 'Grouped',
  strategy: 'Second Round',
  eliminated: 'Eliminated',
};

function ArenaPreview() {
  const players = [
    { initials: 'YO', name: 'You', tone: 'blue' as const },
    { initials: 'NI', name: 'Nia', tone: 'blue' as const },
    { initials: 'KA', name: 'Kai', tone: 'ink' as const },
    { initials: 'RY', name: 'Rey', tone: 'blue' as const },
    { initials: 'ME', name: 'Mel', tone: 'blue' as const },
    { initials: 'JO', name: 'Jo', tone: 'ink' as const },
    { initials: 'AL', name: 'Alex', tone: 'blue' as const },
    { initials: 'TE', name: 'Tee', tone: 'lilac' as const },
  ];

  return (
    <section className="arena-card" aria-label="Illustration of a Gettat!!! group call">
      <div className="arena-card__top">
        <span className="eyebrow">MATCH PREVIEW / SAMPLE</span>
        <RoundBadge round={1} />
      </div>
      <div className="arena-ring" aria-hidden="true">
        <div className="arena-ring__orbit" />
        {players.map((player, index) => (
          <PlayerToken key={player.initials} {...player} className={`arena-ring__player arena-ring__player--${index + 1}`} />
        ))}
        <div className="arena-ring__call">
          <span>VRF CALL</span>
          <strong>03</strong>
          <span>PER ROOM</span>
        </div>
      </div>
      <div className="arena-card__bottom">
        <div>
          <span className="eyebrow">ROOM A / OPEN</span>
          <strong>Find your people.</strong>
        </div>
        <div className="room-slots">
          <span className="sr-only">Sample room with two of three spots occupied</span>
          <PlayerToken initials="YO" name="You" tone="blue" />
          <PlayerToken initials="NI" name="Nia" tone="ink" />
          <span className="room-slots__empty" aria-hidden="true">+</span>
        </div>
      </div>
    </section>
  );
}

function LineupPreview() {
  const [selected, setSelected] = useState<string[]>(initialSelection);
  const selectedPairs = selected
    .map(id => samplePairs.find(pair => pair.id === id))
    .filter((pair): pair is PairPreview => pair !== undefined);

  function togglePair(id: string) {
    setSelected(current => current.includes(id)
      ? current.filter(pairId => pairId !== id)
      : current.length < 5 ? [...current, id] : current);
  }

  return (
    <section className="interface-section section-pad" id="interface" aria-labelledby="interface-title">
      <div className="page-width">
        <div className="section-heading">
          <div>
            <span className="eyebrow">01 / 05 PAIRS · INTERFACE PREVIEW</span>
            <h2 id="interface-title">Pick your portfolio.</h2>
            <p>Five virtual pairs. Equal weight. Every shared pair has equal value.</p>
          </div>
          <span className="count-pill">{String(selected.length).padStart(2, '0')} / 05 SELECTED</span>
        </div>
        <div className="portfolio-layout">
          <div className="pair-library panel">
            <div className="panel-heading">
              <span className="eyebrow">PAIR LIBRARY</span>
              <span className="panel-heading__note">Illustrative pairs and price moves</span>
            </div>
            <div className="pair-grid">
              {samplePairs.map(pair => (
                <PairCard
                  key={pair.id}
                  pair={pair}
                  selected={selected.includes(pair.id)}
                  disabled={selected.length === 5 && !selected.includes(pair.id)}
                  onToggle={togglePair}
                />
              ))}
            </div>
          </div>
          <aside className="lineup-panel panel" aria-label="Selected virtual lineup">
            <div className="panel-heading">
              <span className="eyebrow">YOUR FIVE</span>
              <span className="lineup-panel__fraction">{selected.length}/5</span>
            </div>
            <ol className="lineup-list">
              {selectedPairs.map((pair, index) => (
                <li key={pair.id}>
                  <span>{String(index + 1).padStart(2, '0')}</span>
                  <strong>{pair.label}</strong>
                  <button type="button" aria-label={`Remove ${pair.label}`} onClick={() => togglePair(pair.id)}>×</button>
                </li>
              ))}
            </ol>
            <p className="lineup-panel__hint">This is a visual catalog preview. The live lobby below saves and locks your canonical five-pair lineup.</p>
            <Button tone="outline" className="lineup-panel__reset" onClick={() => setSelected(initialSelection)}>
              Reset sample lineup
            </Button>
          </aside>
        </div>
      </div>
    </section>
  );
}

const demoSteps = [
  { number: '01', label: 'Lock five pairs', detail: 'Choose a virtual, equal-weight lineup. No selected asset is purchased.', target: '#interface', action: 'See the pair picker' },
  { number: '02', label: 'Survive the call', detail: 'MagicBlock VRF calls 03. Join any complete room before the timer closes.', target: '#first-round', action: 'Play Round 1' },
  { number: '03', label: 'Find your match', detail: 'Teams dissolve. A different VRF call asks survivors to regroup for overlap.', target: '#second-round', action: 'Play Round 2' },
  { number: '04', label: 'Verify the receipt', detail: 'Inspect shared pairs, price snapshots, VRF proof, and the virtual result record.', target: '#results', action: 'Open proof screen' },
];

function DemoGuide() {
  return (
    <section className="demo-guide section-pad" id="demo-guide" aria-labelledby="demo-guide-title">
      <div className="page-width">
        <div className="section-heading demo-guide__heading">
          <div><span className="eyebrow">JUDGE WALKTHROUGH / 90 SECONDS</span><h2 id="demo-guide-title">Follow one complete match.</h2><p>Start here if this is your first time seeing Gettat!!!. The scripted surfaces are safe to explore without a wallet.</p></div>
          <span className="count-pill">DEMO READY</span>
        </div>
        <ol className="demo-guide__steps">
          {demoSteps.map(step => <li key={step.number} className="demo-guide__step panel"><span className="demo-guide__number">{step.number}</span><div><h3>{step.label}</h3><p>{step.detail}</p><a href={step.target}>{step.action} <span aria-hidden="true">↗</span></a></div></li>)}
        </ol>
        <div className="demo-guide__note"><strong>LIVE PATH</strong><span>The lobby uses a Solana wallet only for identity. Joining and portfolio locking are free; the round panels and proof screen remain available as a seeded walkthrough.</span><a href="#architecture">See the architecture</a></div>
      </div>
    </section>
  );
}

function ArchitectureDiagram() {
  return (
    <section className="architecture-section section-pad" id="architecture" aria-labelledby="architecture-title">
      <div className="page-width">
        <div className="section-heading section-heading--stacked"><span className="eyebrow">UNDER THE HOOD / SOLANA BLITZ</span><h2 id="architecture-title">Fast rooms. Verifiable outcomes.</h2><p>Every exciting moment has a clear boundary: speed in the rollup, proof and virtual scoring on Solana.</p></div>
        <div className="architecture-map" role="img" aria-label="Architecture flow from wallet and lineup through MagicBlock VRF and Ephemeral Rollups to virtual scoring proof">
          <div className="architecture-node architecture-node--lime"><span>01</span><strong>Wallet + lineup</strong><small>Five canonical pairs<br />Equal virtual weight</small></div>
          <span className="architecture-arrow" aria-hidden="true">→</span>
          <div className="architecture-node architecture-node--lilac"><span>02</span><strong>MagicBlock VRF</strong><small>Two unbiased calls<br />Proof + callback record</small></div>
          <span className="architecture-arrow" aria-hidden="true">→</span>
          <div className="architecture-node architecture-node--blue"><span>03</span><strong>Ephemeral Rollup</strong><small>Atomic room joins<br />Fast regrouping state</small></div>
          <span className="architecture-arrow" aria-hidden="true">→</span>
          <div className="architecture-node architecture-node--ink"><span>04</span><strong>Virtual proof</strong><small>Score commitment<br />Price + overlap record</small></div>
        </div>
      </div>
    </section>
  );
}

function MomentsPreview() {
  const [activeMoment, setActiveMoment] = useState<MomentKey>('survival');

  return (
    <section className="moments-section section-pad" id="moments" aria-labelledby="moments-title">
      <div className="page-width">
        <div className="moments-section__top">
          <div className="section-heading section-heading--stacked">
            <span className="eyebrow">THE MOMENTS / COMIC IMPACT</span>
            <h2 id="moments-title">A call changes everything.</h2>
            <p>One burst for each turn of the match. The number comes from MagicBlock VRF in the live game.</p>
          </div>
          <fieldset className="moment-tabs">
            <legend className="sr-only">Preview match messages</legend>
            {momentOrder.map(key => (
              <Button
                key={key}
                aria-pressed={activeMoment === key}
                tone={activeMoment === key ? 'primary' : 'outline'}
                onClick={() => setActiveMoment(key)}
              >
                {momentLabels[key]}
              </Button>
            ))}
          </fieldset>
        </div>
        <section className="moment-stage panel" aria-label={`${momentLabels[activeMoment]} message preview`}>
          <span className="moment-stage__corner"><RoundBadge round={moments[activeMoment].round} /></span>
          <ImpactBalloon key={activeMoment} moment={activeMoment} />
          <span className="moment-stage__caption">EXPLOSION BALLOON / 700 MS MOTION</span>
        </section>
      </div>
    </section>
  );
}

export default function App() {
  return (
    <AppShell>
      <section className="hero page-width" id="top" aria-labelledby="hero-title">
        <div className="hero__copy">
          <span className="eyebrow">THE TWO-ROUND SOCIAL MARKET GAME</span>
          <h1 id="hero-title">The market <span>is social.</span></h1>
          <p>Find your people under pressure. Survive the call. Build the best match. Share the pot.</p>
          <div className="hero__actions">
            <a className="button button--primary" href="#lobby">
              Enter demo lobby
              <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M4 14 14 4M6 4h8v8" />
              </svg>
            </a>
            <a className="button button--outline" href="#demo-guide">90-sec walkthrough</a>
          </div>
          <div className="hero__facts">
            <span>5 VIRTUAL PAIRS</span><span>2 ROUNDS</span><span>1 WINNING TEAM</span>
          </div>
        </div>
        <ArenaPreview />
      </section>

      <LobbyPanel />

      <DemoGuide />

      <FirstRoundPanel />

      <SecondRoundPanel />

      <ResultsPanel />

      <ArchitectureDiagram />

      <section className="how-section section-pad" id="how-it-works" aria-labelledby="how-title">
        <div className="page-width">
          <div className="section-heading section-heading--stacked">
            <span className="eyebrow">HOW A MATCH WORKS</span>
            <h2 id="how-title">Two rounds. No fixed teams.</h2>
          </div>
          <div className="how-grid">
            <article className="how-card"><span className="how-card__number">01</span><RoundBadge round={1} /><h3>Survive the call.</h3><p>A number drops. Form any complete group before the timer runs out.</p></article>
            <article className="how-card"><span className="how-card__number">02</span><RoundBadge round={2} /><h3>Find your match.</h3><p>Regroup with new players. The team with the strongest pair overlap wins.</p></article>
            <article className="how-card"><span className="how-card__number">03</span><span className="how-card__label">THE PAYOUT</span><h3>Share the pot.</h3><p>Winning teammates split the prize by their individual virtual lineup performance.</p></article>
          </div>
        </div>
      </section>

      <LineupPreview />
      <MomentsPreview />
    </AppShell>
  );
}
