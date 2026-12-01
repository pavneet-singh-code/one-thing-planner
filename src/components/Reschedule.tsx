import { useEffect, useRef, useState } from 'react';
import type { Task } from '../api';
import { addDays, daysBetween, fmtDay, today } from '../dates';
import { toast, type Store } from '../store';
import { Icon } from './Icon';

type Mode = 'spread' | 'shift' | 'deadline';

/** Open, dated, non-repeating tasks are the ones that move. */
const movable = (tasks: Task[]) => tasks.filter((t) => t.status !== 'done' && t.due && !t.repeat);

/** The group's current end date: its exam/placement/deadline task if it has one, otherwise its last task. */
export function endDateOf(tasks: Task[], fallback?: string | null) {
  const open = movable(tasks);
  const events = open.filter((t) => t.kind !== 'study').map((t) => t.due!).sort();
  return events.at(-1) ?? open.map((t) => t.due!).sort().at(-1) ?? fallback ?? null;
}

/** New date for every task that changes, for the chosen mode. */
export function planMove(tasks: Task[], oldEnd: string, newEnd: string, mode: Mode): Map<string, string> {
  const out = new Map<string, string>();
  const open = movable(tasks);
  if (!open.length || oldEnd === newEnd && mode !== 'spread') return out;
  const td = today();
  const isEvent = (t: Task) => t.kind !== 'study' || (!open.some((x) => x.kind !== 'study') && t.due === oldEnd);

  if (mode === 'shift') {
    const delta = daysBetween(oldEnd, newEnd);
    for (const t of open) out.set(t.id, addDays(t.due!, delta));
  } else if (mode === 'deadline') {
    for (const t of open) if (isEvent(t) && t.due === oldEnd) out.set(t.id, newEnd);
  } else {
    // spread: keep the order and relative gaps, squeeze/stretch into [start, newEnd]; overdue work restarts from today
    const first = open.map((t) => t.due!).sort()[0];
    const start = first < td ? td : first;
    const span = Math.max(1, daysBetween(first, oldEnd));
    const room = daysBetween(start, newEnd);
    const hasEvent = open.some(isEvent);
    for (const t of open) {
      if (isEvent(t) && t.due === oldEnd) { out.set(t.id, newEnd); continue; }
      let d = addDays(start, Math.round((daysBetween(first, t.due!) / span) * Math.max(0, room)));
      if (hasEvent && d >= newEnd && room >= 1) d = addDays(newEnd, -1); // study work finishes before the exam / viva
      if (d < start) d = start;
      out.set(t.id, d);
    }
  }
  for (const t of open) if (out.get(t.id) === t.due) out.delete(t.id);
  return out;
}

export function Reschedule({ store, title, tasks, fallbackEnd, fromEnd, initialEnd, onlyThis, onApplied, onClose }: {
  store: Store; title: string; tasks: Task[]; fallbackEnd?: string | null;
  /** the date being moved (e.g. the viva you dragged); defaults to the group's end */
  fromEnd?: string | null;
  /** pre-filled new date (e.g. the day you dropped it on) */
  initialEnd?: string;
  /** offer "just move this one" instead of the whole group */
  onlyThis?: { label: string; run: () => void };
  onApplied?: (oldEnd: string | null, newEnd: string) => void; onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const oldEnd = fromEnd ?? endDateOf(tasks, fallbackEnd);
  const [newEnd, setNewEnd] = useState(initialEnd ?? oldEnd ?? addDays(today(), 7));
  const [mode, setMode] = useState<Mode>('spread');
  useEffect(() => { const d = ref.current; if (d && !d.open) d.showModal(); }, []);
  const close = () => ref.current?.close();

  const open = movable(tasks).sort((a, b) => a.due!.localeCompare(b.due!));
  const moves = oldEnd ? planMove(tasks, oldEnd, newEnd, mode) : new Map<string, string>();
  const delta = oldEnd ? daysBetween(oldEnd, newEnd) : 0;
  const skipped = tasks.filter((t) => t.status !== 'done' && (!t.due || t.repeat)).length;

  const apply = () => {
    for (const t of open) { const d = moves.get(t.id); if (d) store.actions.moveToDay(t, d); }
    onApplied?.(oldEnd, newEnd);
    toast(moves.size ? `Moved ${moves.size} task${moves.size === 1 ? '' : 's'}. New end: ${fmtDay(newEnd)}.` : `End date set to ${fmtDay(newEnd)}.`);
    close();
  };

  return (
    <dialog ref={ref} className="sheet" onClose={onClose} onClick={(e) => { if (e.target === ref.current) close(); }}>
      <div className="sheet-body">
        <div className="sheet-head">
          <h2><Icon name="calendar" /> Change end date</h2>
          <button className="icon-btn" aria-label="Close" onClick={close}><Icon name="x" /></button>
        </div>
        <p className="muted" style={{ margin: 0 }}><b>{title}</b>{oldEnd ? <> currently ends <b>{fmtDay(oldEnd)}</b>.</> : ' has no dated tasks yet.'}</p>

        <label className="f">New end date (exam, viva or deadline day)
          <input type="date" value={newEnd} onChange={(e) => e.target.value && setNewEnd(e.target.value)} />
        </label>
        {oldEnd && delta !== 0 && <p className="note-line">{delta > 0 ? `Pushed back by ${delta} day${delta === 1 ? '' : 's'}` : `Brought forward by ${-delta} day${delta === -1 ? '' : 's'}`}</p>}

        {open.length > 0 && (
          <div className="f"><span>How should the tasks move?</span>
            <div className="modes">
              <button type="button" className={'mode' + (mode === 'spread' ? ' on' : '')} onClick={() => setMode('spread')}>
                <b>Spread to fit</b><span>Keep the order and spread the remaining work across the new time. Overdue work restarts from today.</span>
              </button>
              <button type="button" className={'mode' + (mode === 'shift' ? ' on' : '')} onClick={() => setMode('shift')}>
                <b>Shift everything</b><span>Move every task by {delta === 0 ? 'the same number of days' : `${Math.abs(delta)} day${Math.abs(delta) === 1 ? '' : 's'}`}, same gaps as now.</span>
              </button>
              <button type="button" className={'mode' + (mode === 'deadline' ? ' on' : '')} onClick={() => setMode('deadline')}>
                <b>Only move the deadline</b><span>Keep study tasks where they are; just move the exam / viva / last task.</span>
              </button>
            </div>
          </div>
        )}

        {open.length > 0 && (
          <div className="move-preview">
            <span className="label">{moves.size ? `${moves.size} of ${open.length} tasks will move` : 'Nothing moves with these settings'}</span>
            <ul>
              {open.map((t) => {
                const d = moves.get(t.id);
                return (
                  <li key={t.id} className={d ? 'moves' : ''}>
                    <span className="mp-title">{t.kind !== 'study' && <b>{t.kind === 'deadline' ? 'Deadline: ' : t.kind === 'exam' ? 'Exam: ' : 'Placement: '}</b>}{t.title}</span>
                    <span className="mp-dates">{fmtDay(t.due!)}{d && <> <Icon name="right" size={12} /> <b>{fmtDay(d)}</b></>}</span>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
        {skipped > 0 && <p className="muted small" style={{ margin: 0 }}>{skipped} repeating or undated task{skipped === 1 ? '' : 's'} won’t be moved. Finished tasks stay as they are.</p>}

        <div className="sheet-foot">
          {onlyThis ? <button className="soft" onClick={() => { onlyThis.run(); close(); }}>{onlyThis.label}</button> : <button className="soft" onClick={close}>Cancel</button>}
          <button className="primary" disabled={!oldEnd && !onApplied} onClick={apply}>{moves.size ? `Move ${moves.size} task${moves.size === 1 ? '' : 's'}` : 'Save end date'}</button>
        </div>
      </div>
    </dialog>
  );
}
