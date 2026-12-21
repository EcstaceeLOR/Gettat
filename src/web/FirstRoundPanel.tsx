import { useEffect, useMemo, useState } from 'react';
import { Button, ImpactBalloon, PlayerToken, RoundBadge, type MomentKey } from './components.js';

type RoundStatus = 'grouping' | 'grouped' | 'eliminated';
type DemoRoom = { id: string; label: string; members: string[] };

const players = [
  { id: 'you', initials: 'YO', name: 'You', tone: 'blue' as const },
  { id: 'nia', initials: 'NI', name: 'Nia', tone: 'ink' as const },
  { id: 'kai', initials: 'KA', name: 'Kai', tone: 'lilac' as const },
  { id: 'rey', initials: 'RY', name: 'Rey', tone: 'blue' as const },
  { id: 'mel', initials: 'ME', name: 'Mel', tone: 'ink' as const },
  { id: 'jo', initials: 'JO', name: 'Jo', tone: 'lilac' as const },
  { id: 'alex', initials: 'AL', name: 'Alex', tone: 'blue' as const },
  { id: 'tee', initials: 'TE', name: 'Tee', tone: 'ink' as const },
];

const initialRooms: DemoRoom[] = [
  { id: 'room-a', label: 'ROOM A', members: ['nia', 'kai'] },
  { id: 'room-b', label: 'ROOM B', members: ['rey'] },
  { id: 'room-c', label: 'ROOM C', members: [] },
];

function formatTime(totalSeconds: number): string {
  return `${Math.floor(totalSeconds / 60).toString().padStart(2, '0')}:${(totalSeconds % 60).toString().padStart(2, '0')}`;
}

export function FirstRoundPanel() {
  const [rooms, setRooms] = useState<DemoRoom[]>(initialRooms);
  const [secondsLeft, setSecondsLeft] = useState(180);
  const [status, setStatus] = useState<RoundStatus>('grouping');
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
          setStatus('eliminated');
          return 0;
        }
        return current - 1;
      });
    }, 1_000);
    return () => window.clearInterval(timer);
  }, [status]);

  const ownRoom = rooms.find(room => room.members.includes('you'));
  const moment: MomentKey = status === 'grouped' ? 'grouped' : status === 'eliminated' ? 'eliminated' : 'survival';
  const announcementVisible = !announcementSkipped || reducedMotion;
  const completeRoomCount = rooms.filter(room => room.members.length === 3).length;

  const joinRoom = (roomId: string) => {
    if (status !== 'grouping' || ownRoom) return;
    setRooms(current => current.map(room => {
      if (room.id !== roomId || room.members.length >= 3) return room;
      const members = [...room.members, 'you'];
      if (members.length === 3) setStatus('grouped');
      return { ...room, members };
    }));
  };

  const reset = () => {
    setRooms(initialRooms.map(room => ({ ...room, members: [...room.members] })));
    setSecondsLeft(180);
    setStatus('grouping');
    setAnnouncementSkipped(false);
  };

  const simulateDeadline = () => {
    if (status === 'grouping') {
      setSecondsLeft(0);
      setStatus('eliminated');
    }
  };

  const outcomeCopy = useMemo(() => status === 'grouped'
    ? 'You are in a complete team. First-round survivors regroup next.'
    : status === 'eliminated' ? 'No complete room before the deadline. You are out this match.'
      : 'Join one complete room before the timer expires. Every complete team survives.', [status]);

  return (
    <section className={`first-round section-pad${reducedMotion || announcementSkipped ? ' first-round--reduced' : ''}`} id="first-round" aria-labelledby="first-round-title">
      <div className="page-width">
        <div className="section-heading first-round__heading">
          <div>
            <span className="eyebrow">LIVE ROUND / MAGICBLOCK GROUPING</span>
            <h2 id="first-round-title">Survival is a group project.</h2>
            <p>MagicBlock VRF called <strong>03</strong>. Find two teammates, lock a room, and survive the first call.</p>
          </div>
          <RoundBadge round={1} />
        </div>
        <div className="first-round__layout">
          <div className="first-round__arena panel">
            <div className="first-round__arena-top">
              <div><span className="eyebrow">FIRST ROUND / 1 OF 2</span><strong>VRF CALL · 03 PER ROOM</strong></div>
              <div className={`round-timer${secondsLeft <= 30 ? ' round-timer--urgent' : ''}`} role="timer" aria-label={`${formatTime(secondsLeft)} remaining`}>{formatTime(secondsLeft)}</div>
            </div>
            <fieldset className="first-round__ring">
              <legend className="sr-only">Eight players arranged around the first-round call</legend>
              <div className="first-round__orbit" aria-hidden="true" />
              {players.map((player, index) => <PlayerToken key={player.id} {...player} className={`first-round__player first-round__player--${index + 1}${player.id === 'you' ? ' first-round__player--you' : ''}`} />)}
              <div className="first-round__call"><span>ROOM SIZE</span><strong>03</strong><span>VRF VERIFIED</span></div>
            </fieldset>
            <div className="first-round__arena-footer">
              <span>{completeRoomCount} complete {completeRoomCount === 1 ? 'room' : 'rooms'} survive</span>
              <span>{players.length - rooms.reduce((count, room) => count + room.members.length, 0)} waiting to group</span>
            </div>
          </div>
          <div className="first-round__side">
            <section className="impact-panel panel" aria-label="First round announcement">
              {announcementVisible ? <ImpactBalloon moment={moment} /> : <div className="impact-panel__skipped"><span className="eyebrow">ANNOUNCEMENT READY</span><strong>Survival</strong><span>Motion reduced. The call remains visible.</span></div>}
              {status === 'grouping' && <Button tone="quiet" className="impact-panel__skip" onClick={() => setAnnouncementSkipped(current => !current)}>{announcementSkipped ? 'Show motion' : 'Reduce motion'}</Button>}
            </section>
            <div className="first-round__outcome panel" role="status" aria-live="polite">
              <span className="eyebrow">ROUND STATUS</span>
              <strong>{status === 'grouping' ? 'Find a room.' : status === 'grouped' ? 'Get in jhoor!!!' : 'Gettat !!!'}</strong>
              <p>{outcomeCopy}</p>
              {status !== 'grouping' && <Button tone="outline" onClick={reset}>Replay Survival</Button>}
            </div>
          </div>
        </div>
        <div className="first-round__rooms">
          <div className="section-heading first-round__rooms-heading">
            <div><span className="eyebrow">ROOMS / ATOMIC JOINING</span><h3>Choose your circle.</h3></div>
            <Button tone="quiet" onClick={simulateDeadline} disabled={status !== 'grouping'}>Simulate deadline</Button>
          </div>
          <div className="room-grid">
            {rooms.map(room => {
              const full = room.members.length === 3;
              return <article key={room.id} className={`room-card panel${ownRoom?.id === room.id ? ' room-card--own' : ''}`}>
                <div className="room-card__heading"><span className="eyebrow">{room.label}</span><span className={`room-card__state${full ? ' room-card__state--full' : ''}`}>{full ? 'COMPLETE' : 'OPEN'}</span></div>
                <div className="room-card__members">{room.members.map(member => { const player = players.find(candidate => candidate.id === member); return player ? <PlayerToken key={member} initials={player.initials} name={player.name} tone={player.tone} /> : null; })}{['a', 'b', 'c'].slice(room.members.length).map(slot => <span className="room-card__empty" key={`${room.id}-empty-${slot}`}>+</span>)}</div>
                <p>{room.members.length}/3 spots claimed · {full ? 'Team survives Round 1' : 'Waiting for a teammate'}</p>
                <Button tone={ownRoom || full || status !== 'grouping' ? 'outline' : 'primary'} disabled={Boolean(ownRoom) || full || status !== 'grouping'} onClick={() => joinRoom(room.id)}>{ownRoom?.id === room.id ? 'You are in' : full ? 'Room full' : 'Join room'}</Button>
              </article>;
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
