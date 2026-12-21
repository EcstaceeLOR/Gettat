import { useEffect, useMemo, useState } from 'react';
import { rankStrategyTeams, type StrategyTeamReview } from '../game/strategy.js';
import { Button, ImpactBalloon, PlayerToken, RoundBadge, type MomentKey } from './components.js';

type StrategyStatus = 'grouping' | 'result';
type StrategyRoom = { id: string; label: string; members: string[]; completedAtMs: number | null };

const survivors = [
  { id: 'you', initials: 'YO', name: 'You', tone: 'blue' as const },
  { id: 'nia', initials: 'NI', name: 'Nia', tone: 'ink' as const },
  { id: 'kai', initials: 'KA', name: 'Kai', tone: 'lilac' as const },
  { id: 'rey', initials: 'RY', name: 'Rey', tone: 'blue' as const },
  { id: 'mel', initials: 'ME', name: 'Mel', tone: 'ink' as const },
  { id: 'jo', initials: 'JO', name: 'Jo', tone: 'lilac' as const },
];

const lockedLineups: Record<string, readonly string[]> = {
  you: ['sol-usdc', 'btc-usdc', 'eth-usdc', 'jup-sol', 'bonk-sol'],
  nia: ['sol-usdc', 'btc-usdc', 'eth-usdc', 'ray-sol', 'sigma-sol'],
  kai: ['sol-usdc', 'btc-usdc', 'pyth-usdc', 'ray-sol', 'sigma-sol'],
  rey: ['trump-usdt', 'bonk-sol', 'pyth-usdc', 'ray-sol', 'sigma-sol'],
  mel: ['sol-usdc', 'btc-usdc', 'eth-usdc', 'jup-sol', 'bonk-sol'],
  jo: ['trump-usdt', 'bonk-sol', 'pyth-usdc', 'ray-sol', 'sigma-sol'],
};

const initialRooms: StrategyRoom[] = [
  { id: 'strategy-a', label: 'ROOM A', members: ['nia'], completedAtMs: null },
  { id: 'strategy-b', label: 'ROOM B', members: ['rey'], completedAtMs: null },
  { id: 'strategy-c', label: 'ROOM C', members: ['mel', 'jo'], completedAtMs: 12 },
];

const previousTeams = [
  ['you', 'nia', 'kai'],
  ['rey', 'mel', 'jo'],
];

function formatTime(totalSeconds: number): string {
  return `${Math.floor(totalSeconds / 60).toString().padStart(2, '0')}:${(totalSeconds % 60).toString().padStart(2, '0')}`;
}

function displayName(id: string): string {
  return survivors.find(player => player.id === id)?.name ?? id;
}

export function SecondRoundPanel() {
  const [rooms, setRooms] = useState<StrategyRoom[]>(initialRooms.map(room => ({ ...room, members: [...room.members] })));
  const [secondsLeft, setSecondsLeft] = useState(180);
  const [status, setStatus] = useState<StrategyStatus>('grouping');
  const [announcementSkipped, setAnnouncementSkipped] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReducedMotion(query.matches);
    update();
    query.addEventListener?.('change', update);
    return () => query.removeEventListener?.('change', update);
  }, []);

  useEffect(() => {
    if (status !== 'grouping') return undefined;
    const timer = window.setInterval(() => {
      setSecondsLeft(current => {
        if (current <= 1) {
          setStatus('result');
          return 0;
        }
        return current - 1;
      });
    }, 1_000);
    return () => window.clearInterval(timer);
  }, [status]);

  const completeRooms = useMemo(() => rooms.filter(room => room.members.length === 2 && room.completedAtMs !== null), [rooms]);
  const reviews: StrategyTeamReview[] = useMemo(() => rankStrategyTeams(completeRooms, lockedLineups), [completeRooms]);
  const winner = reviews[0];
  const ownRoom = rooms.find(room => room.members.includes('you'));
  const ungrouped = survivors.filter(player => !completeRooms.some(room => room.members.includes(player.id)));
  const moment: MomentKey = status === 'result' ? 'grouped' : 'strategy';
  const announcementVisible = !announcementSkipped || reducedMotion;

  const joinRoom = (roomId: string) => {
    if (status !== 'grouping' || ownRoom) return;
    setRooms(current => current.map(room => room.id === roomId && room.members.length < 2
      ? { ...room, members: [...room.members, 'you'], completedAtMs: Math.max(1, 180 - secondsLeft) }
      : room));
  };

  const revealResult = () => {
    if (status !== 'grouping') return;
    setRooms(current => current.map(room => room.members.length === 2 && room.completedAtMs === null ? { ...room, completedAtMs: Math.max(1, 180 - secondsLeft) } : room));
    setSecondsLeft(0);
    setStatus('result');
  };

  const reset = () => {
    setRooms(initialRooms.map(room => ({ ...room, members: [...room.members] })));
    setSecondsLeft(180);
    setStatus('grouping');
    setAnnouncementSkipped(false);
  };

  return (
    <section className={`second-round section-pad${reducedMotion || announcementSkipped ? ' second-round--reduced' : ''}`} id="second-round" aria-labelledby="second-round-title">
      <div className="page-width">
        <div className="section-heading second-round__heading">
          <div>
            <span className="eyebrow">LIVE ROUND / REGROUPING</span>
            <h2 id="second-round-title">Strategy changes the circle.</h2>
            <p>The first teams dissolved. MagicBlock VRF called <strong>02</strong> — a different, feasible size. Now overlap decides the winner.</p>
          </div>
          <RoundBadge round={2} />
        </div>
        <div className="strategy-record panel">
          <span className="eyebrow">MATCH RECORD / VRF EVIDENCE</span>
          <div className="strategy-record__calls">
            <div><strong>03</strong><span>FIRST CALL · SURVIVAL</span><em>callback-r1-demo · proof recorded</em></div>
            <span className="strategy-record__arrow">→</span>
            <div className="strategy-record__call--active"><strong>02</strong><span>SECOND CALL · STRATEGY</span><em>callback-r2-demo · proof recorded</em></div>
          </div>
        </div>
        <div className="second-round__layout">
          <div className="second-round__arena panel">
            <div className="second-round__arena-top">
              <div><span className="eyebrow">SECOND ROUND / 2 OF 2</span><strong>VRF CALL · 02 PER ROOM</strong></div>
              <div className={`round-timer${secondsLeft <= 30 ? ' round-timer--urgent' : ''}`} role="timer" aria-label={`${formatTime(secondsLeft)} remaining`}>{formatTime(secondsLeft)}</div>
            </div>
            <fieldset className="strategy-survivors">
              <legend className="sr-only">Players who survived the first round</legend>
              {survivors.map(player => <div key={player.id} className={`strategy-survivor${player.id === 'you' ? ' strategy-survivor--you' : ''}`}><PlayerToken {...player} /><span>{player.name}</span></div>)}
            </fieldset>
            <div className="dissolved-teams">
              <span className="eyebrow">OLD TEAMS / DISSOLVED</span>
              <div>{previousTeams.map(team => <span key={team.join('-')} className="dissolved-team">{team.map(displayName).join(' + ')}</span>)}</div>
            </div>
            <div className="second-round__arena-footer"><span>{completeRooms.length} ranked {completeRooms.length === 1 ? 'team' : 'teams'} ready</span><span>{ungrouped.length} ungrouped if timer stops now</span></div>
          </div>
          <div className="second-round__side">
            <section className="strategy-impact panel" aria-label="Second round announcement">
              {announcementVisible ? <ImpactBalloon moment={moment} /> : <div className="impact-panel__skipped"><span className="eyebrow">ANNOUNCEMENT READY</span><strong>Strategy</strong><span>Motion reduced. The call remains visible.</span></div>}
              {status === 'grouping' && <Button tone="quiet" className="impact-panel__skip" onClick={() => setAnnouncementSkipped(current => !current)}>{announcementSkipped ? 'Show motion' : 'Reduce motion'}</Button>}
            </section>
            <div className="strategy-result panel" role="status" aria-live="polite">
              <span className="eyebrow">{status === 'grouping' ? 'STRATEGY / OVERLAP WINS' : 'FINAL TEAM / SCORE LOCKED'}</span>
              <strong>{status === 'grouping' ? 'Find your match.' : winner ? 'Winner takes the pot.' : 'No complete team.'}</strong>
              <p>{status === 'grouping' ? 'Reform with a new teammate. The best average overlap wins.' : winner ? `${winner.members.map(displayName).join(' + ')} ranked first with ${winner.averageOverlap.toFixed(2)} shared pairs per teammate comparison.` : 'The match follows the documented cancellation path.'}</p>
              {status === 'grouping' ? <Button tone="outline" onClick={revealResult}>Reveal strategy result</Button> : <Button tone="outline" onClick={reset}>Replay Strategy</Button>}
            </div>
          </div>
        </div>
        <div className="strategy-rooms">
          <div className="section-heading strategy-rooms__heading">
            <div><span className="eyebrow">NEW ROOMS / OVERLAP PREVIEW</span><h3>Choose your teammate.</h3></div>
            <span className="count-pill">GROUP SIZE · 02</span>
          </div>
          <div className="room-grid">
            {rooms.map(room => {
              const full = room.members.length === 2;
              const review = reviews.find(item => item.roomId === room.id);
              return <article key={room.id} className={`room-card panel strategy-room${ownRoom?.id === room.id ? ' room-card--own' : ''}`}>
                <div className="room-card__heading"><span className="eyebrow">{room.label}</span><span className={`room-card__state${full ? ' room-card__state--full' : ''}`}>{full ? 'READY TO SCORE' : 'OPEN'}</span></div>
                <div className="room-card__members">{room.members.map(member => { const player = survivors.find(candidate => candidate.id === member); return player ? <PlayerToken key={member} initials={player.initials} name={player.name} tone={player.tone} /> : null; })}{['a', 'b'].slice(room.members.length).map(slot => <span className="room-card__empty" key={`${room.id}-empty-${slot}`}>+</span>)}</div>
                {review ? <div className="strategy-room__score"><strong>{review.averageOverlap.toFixed(2)}</strong><span>AVG OVERLAP</span><small>{review.sharedPairs.length ? `Shared: ${review.sharedPairs.join(' · ')}` : 'No pair shared by everyone'}</small></div> : <p>{room.members.length}/2 spots claimed · Pick a new teammate</p>}
                <Button tone={ownRoom || full || status !== 'grouping' ? 'outline' : 'primary'} disabled={Boolean(ownRoom) || full || status !== 'grouping'} onClick={() => joinRoom(room.id)}>{ownRoom?.id === room.id ? 'You are in' : full ? 'Team ready' : 'Join room'}</Button>
              </article>;
            })}
          </div>
          {status === 'result' && winner && <div className="winner-review panel"><div><span className="eyebrow">WHY THIS TEAM WON</span><h3>{winner.members.map(displayName).join(' + ')}</h3><p>Average pair overlap is the ranking score. Higher overlap wins; completion time breaks a tie.</p></div><div className="winner-review__pairs"><span className="eyebrow">SHARED PAIRS / EQUAL VALUE</span><strong>{winner.sharedPairs.length ? winner.sharedPairs.join(' · ') : 'No universal shared pair'}</strong></div></div>}
        </div>
      </div>
    </section>
  );
}
