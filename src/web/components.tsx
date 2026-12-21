import type { ButtonHTMLAttributes, ReactNode } from 'react';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { tone?: 'primary' | 'secondary' | 'quiet' };

export function Button({ tone = 'primary', className = '', type = 'button', ...props }: ButtonProps) {
  return <button className={('button button--' + tone + ' ' + className).trim()} type={type} {...props} />;
}

export function BrandLogo({ className = '' }: { className?: string }) {
  return <span className={('brand ' + className).trim()} aria-label="Mingle">
    <svg className="brand__mark" viewBox="0 0 42 42" aria-hidden="true">
      <circle cx="15" cy="15" r="10" />
      <circle cx="27" cy="15" r="10" />
      <circle cx="21" cy="27" r="10" />
      <circle className="brand__center" cx="21" cy="20" r="2.6" />
    </svg>
    <span className="brand__word">Mingle</span>
  </span>;
}

export function PageIntro({ eyebrow, title, description, children }: {
  eyebrow: string;
  title: string;
  description: string;
  children?: ReactNode;
}) {
  return <div className="page-intro">
    <div><p className="eyebrow">{eyebrow}</p><h1>{title}</h1><p className="page-intro__description">{description}</p></div>
    {children && <div className="page-intro__actions">{children}</div>}
  </div>;
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={('card ' + className).trim()}>{children}</section>;
}

export function PlayerAvatar({ wallet, current = false }: { wallet: string; current?: boolean }) {
  return <span className={'player-avatar' + (current ? ' player-avatar--current' : '')} title={wallet} aria-hidden="true">
    {wallet.slice(0, 2).toUpperCase()}
  </span>;
}

export function StatusPill({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'good' | 'warm' }) {
  return <span className={'status-pill status-pill--' + tone}><span className="status-pill__dot" />{children}</span>;
}

export function EmptyState({ title, description, action }: { title: string; description: string; action?: ReactNode }) {
  return <div className="empty-state"><span className="empty-state__symbol" aria-hidden="true">○</span><h2>{title}</h2><p>{description}</p>{action}</div>;
}
