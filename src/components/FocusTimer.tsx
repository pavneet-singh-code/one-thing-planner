import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { mmss } from '../dates';
import { toast } from '../store';
import { Icon } from './Icon';
import { NumberField } from './NumberField';

const LS = 'onething.timer';
const LS_LEN = 'onething.timerlen';
const FOCUS_PRESETS = [15, 25, 30, 45, 60, 90];
const BREAK_PRESETS = [5, 10, 15];

/** Session lengths in minutes, chosen by the user and kept on this device. */
interface Lengths { focus: number; brk: number }
const loadLen = (): Lengths => {
  try {
    const v = JSON.parse(localStorage.getItem(LS_LEN) ?? '{}');
    return { focus: Math.min(180, Math.max(1, Number(v.focus) || 25)), brk: Math.min(60, Math.max(1, Number(v.brk) || 5)) };
  } catch { return { focus: 25, brk: 5 }; }
};
const saveLen = (l: Lengths) => { try { localStorage.setItem(LS_LEN, JSON.stringify(l)); } catch { /* ignore */ } };

interface TimerState { mode: 'focus' | 'break'; left: number; total: number; endsAt: number | null; taskId: string | null }
const fresh = (l = loadLen()): TimerState => ({ mode: 'focus', left: l.focus * 60, total: l.focus * 60, endsAt: null, taskId: null });
const load = (): TimerState => {
  try {
    const v = JSON.parse(localStorage.getItem(LS) ?? '{}');
    const s = { ...fresh(), ...v };
    if (!v.total) s.total = Math.max(s.left, v.mode === 'break' ? 5 * 60 : 25 * 60); // saved by the older 25/5-only timer
    return s;
  } catch { return fresh(); }
};
const save = (s: TimerState) => { try { localStorage.setItem(LS, JSON.stringify(s)); } catch { /* ignore */ } };

let actx: AudioContext | undefined;
export function chime(freq = 880) {
  try {
    actx ??= new AudioContext();
    const o = actx.createOscillator(), g = actx.createGain();
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, actx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.25, actx.currentTime + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, actx.currentTime + 0.6);
    o.connect(g).connect(actx.destination);
    o.start(); o.stop(actx.currentTime + 0.65);
  } catch { /* no audio */ }
}

/**
 * Focus timer (25/5 by default; lengths are adjustable). The end time is stored, so it survives the app being closed;
 * the server also gets an "alarm" so the phone is notified when a session ends.
 */
export function FocusTimer({ taskId, taskTitle, onFocusDone }: { taskId: string; taskTitle: string; onFocusDone: (min: number) => void }) {
  const [t, setT] = useState<TimerState>(load);
  const [len, setLen] = useState<Lengths>(loadLen);
  const [picking, setPicking] = useState(false);
  const [, tick] = useState(0);
  const doneRef = useRef(onFocusDone);
  doneRef.current = onFocusDone;

  const update = (s: TimerState) => { save(s); setT(s); };
  const running = t.endsAt != null;
  const left = running ? Math.max(0, Math.round((t.endsAt! - Date.now()) / 1000)) : t.left;

  // Tick while running; handle the end (also when coming back after the app was closed).
  useEffect(() => {
    if (!running) return;
    const finish = () => {
      if (t.endsAt == null || Date.now() < t.endsAt) return false;
      chime(660); setTimeout(() => chime(880), 250);
      const l = loadLen();
      if (t.mode === 'focus') {
        const min = Math.round(t.total / 60);
        doneRef.current(min);
        toast(`${min} minutes done. Take a ${l.brk} minute break.`);
        update({ ...t, mode: 'break', left: l.brk * 60, total: l.brk * 60, endsAt: null });
      } else {
        toast('Break over. Back to your one thing.');
        update({ ...t, mode: 'focus', left: l.focus * 60, total: l.focus * 60, endsAt: null });
      }
      return true;
    };
    if (finish()) return;
    const h = setInterval(() => { if (!finish()) tick((n) => n + 1); }, 500);
    return () => clearInterval(h);
  }, [running, t]);

  // A different task became "now" while idle: reset.
  useEffect(() => {
    if (!running && t.taskId && t.taskId !== taskId) update(fresh());
  }, [taskId]); // eslint-disable-line react-hooks/exhaustive-deps

  const start = () => {
    const endsAt = Date.now() + left * 1000;
    update({ ...t, endsAt, taskId });
    api.setAlarm({
      id: 'timer', at: new Date(endsAt).toISOString(),
      title: t.mode === 'focus' ? 'Focus session done' : 'Break over',
      body: t.mode === 'focus' ? `Take a ${len.brk} minute break. You were on: ${taskTitle}` : `Back to: ${taskTitle}`,
    }).catch(() => {});
  };
  const pause = () => { update({ ...t, left, endsAt: null }); api.clearAlarm('timer').catch(() => {}); };
  const reset = () => { update(fresh(len)); api.clearAlarm('timer').catch(() => {}); };

  // Lengths can be changed while the current session hasn't started yet.
  const untouched = !running && left === t.total;
  const setLengths = (l: Lengths) => {
    setLen(l); saveLen(l);
    if (untouched) update({ ...t, left: (t.mode === 'focus' ? l.focus : l.brk) * 60, total: (t.mode === 'focus' ? l.focus : l.brk) * 60 });
  };

  const total = t.total || 1;
  const pct = 1 - left / total;
  const R = 34, C = 2 * Math.PI * R;
  const mins = Math.round(total / 60);
  const label = running ? 'Pause' : t.mode === 'break' ? 'Start break' : left < total ? 'Resume' : 'Start focus';
  return (
    <div className={'timer-row' + (t.mode === 'break' ? ' break' : '')}>
      <div className="ring" role="timer" aria-label={`${t.mode === 'break' ? 'Break' : 'Focus'} ${mmss(left)} left`}>
        <svg viewBox="0 0 80 80" aria-hidden="true">
          <circle cx="40" cy="40" r={R} className="ring-bg" />
          <circle cx="40" cy="40" r={R} className="ring-fg" strokeDasharray={C} strokeDashoffset={C * (1 - pct)} />
        </svg>
        <span>{mmss(left)}</span>
      </div>
      <div className="timer-side">
        <div className="label">
          {t.mode === 'break' ? `${mins} min break` : `${mins} min focus`}
          {untouched && <button type="button" className="soft sm timer-len" onClick={() => setPicking(!picking)} aria-expanded={picking}>
            <Icon name="clock" size={13} />{picking ? 'Done' : 'Change'}</button>}
        </div>
        <div className="actions">
          <button className="primary" onClick={() => { setPicking(false); (running ? pause : start)(); }}><Icon name={running ? 'pause' : 'play'} size={16} />{label}</button>
          {(running || left !== t.total || t.mode === 'break') && <button className="soft" onClick={reset}>Reset</button>}
        </div>
        {picking && untouched && (
          <div className="timer-pick">
            <div className="seg" role="group" aria-label="Focus minutes">
              <span className="muted small">Focus</span>
              {FOCUS_PRESETS.map((m) => <button type="button" key={m} className={len.focus === m ? 'on' : ''} onClick={() => setLengths({ ...len, focus: m })}>{m}</button>)}
              <NumberField aria-label="Custom focus minutes" min={1} max={180} value={len.focus} onChange={(n) => setLengths({ ...len, focus: n })} />
            </div>
            <div className="seg" role="group" aria-label="Break minutes">
              <span className="muted small">Break</span>
              {BREAK_PRESETS.map((m) => <button type="button" key={m} className={len.brk === m ? 'on' : ''} onClick={() => setLengths({ ...len, brk: m })}>{m}</button>)}
              <NumberField aria-label="Custom break minutes" min={1} max={60} value={len.brk} onChange={(n) => setLengths({ ...len, brk: n })} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
