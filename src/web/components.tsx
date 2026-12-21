import { useEffect, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import logoUrl from '../../docs/design/gettat-logo.svg?url';

export type PairPreview = {
  id: string;
  label: string;
  change: string;
};

export type MomentKey = 'survival' | 'grouped' | 'strategy' | 'eliminated';

export const moments: Record<MomentKey, {
  eyebrow: string;
  title: string;
  description: string;
  round: 1 | 2;
}> = {
  survival: {
    eyebrow: 'FIRST ROUND / 1 OF 2',
    title: 'Survival',
    description: 'FIND A COMPLETE GROUP BEFORE TIME RUNS OUT',
    round: 1,
  },
  grouped: {
    eyebrow: 'FIRST ROUND / GROUP COMPLETE',
    title: 'Get in jhoor!!!',
    description: 'YOU SURVIVED THE FIRST CALL',
    round: 1,
  },
  strategy: {
    eyebrow: 'SECOND ROUND / 2 OF 2',
    title: 'Strategy',
    description: 'FIND YOUR MATCH. ONE TEAM TAKES THE POT.',
    round: 2,
  },
  eliminated: {
    eyebrow: 'FIRST ROUND / NO ROOM FOUND',
    title: 'Gettat !!!',
    description: 'THE TIMER ENDED. YOU ARE OUT.',
    round: 1,
  },
};

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  tone?: 'primary' | 'outline' | 'quiet';
};

export function Button({ tone = 'primary', className = '', type = 'button', ...props }: ButtonProps) {
  return <button type={type} className={`button button--${tone} ${className}`.trim()} {...props} />;
}

export function BrandLogo({ className = '' }: { className?: string }) {
  return <img className={`brand-logo ${className}`.trim()} src={logoUrl} alt="Gettat!!!" />;
}

export function SoundToggle() {
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    setEnabled(window.localStorage.getItem('gettat-sound') === 'on');
  }, []);

  function toggle() {
    const next = !enabled;
    setEnabled(next);
    window.localStorage.setItem('gettat-sound', next ? 'on' : 'off');
    if (!next || !window.AudioContext) return;
    const context = new window.AudioContext();
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.frequency.value = 520;
    gain.gain.setValueAtTime(0.04, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + 0.12);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start();
    oscillator.stop(context.currentTime + 0.12);
    oscillator.addEventListener('ended', () => { void context.close(); }, { once: true });
  }

  return <button className="sound-toggle" type="button" aria-pressed={enabled} aria-label={`${enabled ? 'Disable' : 'Enable'} demo sound`} onClick={toggle}>
    <span aria-hidden="true">{enabled ? '◖)))' : '◖·)'}</span> {enabled ? 'Sound on' : 'Sound off'}
  </button>;
}

export function AppShell({ children }: { children: ReactNode }) {
  const stageLabel = (import.meta.env.VITE_APP_STAGE || 'interface-preview').replaceAll('-', ' ');
  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">Skip to content</a>
      <header className="site-header">
        <div className="site-header__inner page-width">
          <a className="brand-link" href="#top" aria-label="Gettat!!! home"><BrandLogo /></a>
          <nav className="site-nav" aria-label="Main navigation">
            <a href="#lobby">Lobby</a>
            <a href="#how-it-works">How it works</a>
            <a href="#interface">Interface</a>
            <a href="#moments">The moments</a>
          </nav>
          <div className="site-header__tools">
            <SoundToggle />
            <span className="header-status"><span className="status-dot" /> {stageLabel}</span>
          </div>
        </div>
      </header>
      <main id="main-content">{children}</main>
      <footer className="site-footer">
        <div className="page-width site-footer__inner">
          <BrandLogo />
          <p>Two rounds. New teams. One winning match.</p>
          <span>Built for Solana Blitz</span>
        </div>
      </footer>
    </div>
  );
}

export function RoundBadge({ round }: { round: 1 | 2 }) {
  return <span className={`round-badge round-badge--${round}`}>{round === 1 ? 'FIRST' : 'SECOND'} ROUND · {round} OF 2</span>;
}

export function PairCard({ pair, selected, disabled, onToggle }: {
  pair: PairPreview;
  selected: boolean;
  disabled?: boolean;
  onToggle: (id: string) => void;
}) {
  return (
    <button
      className={`pair-card${selected ? ' pair-card--selected' : ''}`}
      type="button"
      aria-pressed={selected}
      aria-label={`${selected ? 'Remove' : 'Add'} ${pair.label}${disabled ? ', first remove a pair' : ''}`}
      disabled={disabled}
      onClick={() => onToggle(pair.id)}
    >
      <span className="pair-card__name">{pair.label}</span>
      <span className="pair-card__change">{pair.change}</span>
      <span className="pair-card__icon" aria-hidden="true">{selected ? '−' : '+'}</span>
    </button>
  );
}

export function PlayerToken({ initials, name, tone = 'blue', className = '' }: {
  initials: string;
  name: string;
  tone?: 'blue' | 'ink' | 'lilac';
  className?: string;
}) {
  return (
    <span className={`player-token player-token--${tone} ${className}`.trim()} title={name} role="img" aria-label={name}>
      {initials}
    </span>
  );
}

function explosionPath(): string {
  const cx = 500;
  const cy = 310;
  const rx = 370;
  const ry = 230;
  const spikes = 22;
  const points: string[] = [];
  for (let index = 0; index < spikes * 2; index++) {
    const angle = (2 * Math.PI * index) / (spikes * 2) + 0.02;
    const radius = index % 2 ? 0.84 : 1 + (index % 10 === 0 ? 0.09 : index % 6 === 0 ? 0.025 : 0);
    const x = cx + rx * radius * Math.cos(angle);
    const y = cy + ry * radius * Math.sin(angle);
    points.push(`${index ? 'L' : 'M'} ${x.toFixed(2)} ${y.toFixed(2)}`);
  }
  return `${points.join(' ')} Z`;
}

const burstPath = explosionPath();

export function ImpactBalloon({ moment }: { moment: MomentKey }) {
  const copy = moments[moment];
  return (
    <div className={`impact-balloon impact-balloon--${moment}`} role="status" aria-live="polite">
      <svg className="impact-balloon__shape" viewBox="0 0 1000 640" aria-hidden="true" focusable="false">
        <path className="impact-balloon__shadow" d={burstPath} transform="translate(13 13)" />
        <path className="impact-balloon__face" d={burstPath} />
      </svg>
      <div className="impact-balloon__copy">
        <span className="impact-balloon__eyebrow">{copy.eyebrow}</span>
        <strong className="impact-balloon__title">{copy.title}</strong>
        <span className="impact-balloon__description">{copy.description}</span>
      </div>
    </div>
  );
}
