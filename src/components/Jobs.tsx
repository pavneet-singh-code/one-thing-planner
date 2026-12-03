import { useEffect, useMemo, useState } from 'react';
import { api, type Job, type JobStatus } from '../api';
import { daysBetween, fmtShort, today } from '../dates';
import { toast, type Store } from '../store';
import { Icon } from './Icon';

const FILTERS: { id: JobStatus | 'all'; label: string }[] = [
  { id: 'new', label: 'New' },
  { id: 'saved', label: 'Saved' },
  { id: 'applied', label: 'Applied' },
  { id: 'all', label: 'All' },
  { id: 'hidden', label: 'Hidden' },
];

const ago = (iso: string) => {
  const days = daysBetween(iso.slice(0, 10), today());
  return days <= 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`;
};

export function JobsPanel({ store }: { store: Store }) {
  const [jobs, setJobs] = useState<Job[] | null>(null);
  const [filter, setFilter] = useState<JobStatus | 'all'>(() => ((store.state?.newJobs ?? 0) > 0 ? 'new' : 'all'));
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(false);

  const load = async () => {
    setLoading(true);
    try { setJobs(await api.jobs()); } catch (e) { toast((e as Error).message); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // keep the "new" badge on the tab in step with what's on screen
  useEffect(() => { if (jobs) store.setNewJobs(jobs.filter((j) => j.status === 'new').length); }, [jobs]); // eslint-disable-line react-hooks/exhaustive-deps

  const counts = useMemo(() => {
    const c: Record<string, number> = { new: 0, saved: 0, applied: 0, hidden: 0, all: 0 };
    for (const j of jobs ?? []) { c[j.status]++; if (j.status !== 'hidden') c.all++; }
    return c;
  }, [jobs]);

  const shown = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return (jobs ?? [])
      .filter((j) => (filter === 'all' ? j.status !== 'hidden' : j.status === filter))
      .filter((j) => {
        if (!words.length) return true;
        const hay = [j.title, j.company, j.location, j.source, j.summary, ...j.tags].join(' ').toLowerCase();
        return words.every((w) => hay.includes(w));
      });
  }, [jobs, filter, q]);

  const setStatus = async (j: Job, status: JobStatus) => {
    const prev = j.status;
    setJobs((list) => list && list.map((x) => (x.id === j.id ? { ...x, status } : x)));
    try { await api.setJobStatus(j.id, status); }
    catch (e) {
      toast((e as Error).message);
      setJobs((list) => list && list.map((x) => (x.id === j.id ? { ...x, status: prev } : x)));
    }
  };
  const remove = async (j: Job) => {
    setJobs((list) => list && list.filter((x) => x.id !== j.id));
    try { await api.deleteJob(j.id); } catch (e) { toast((e as Error).message); load(); }
  };
  const addTask = async (j: Job) => {
    await store.actions.add([{
      title: `Apply: ${j.title}${j.company ? ` at ${j.company}` : ''}`.slice(0, 140),
      kind: 'placement', link: j.url, due: j.applyBy, est: 45,
      notes: [j.location, j.salary, j.summary].filter(Boolean).join('\n').slice(0, 2000),
    }]);
    if (j.status === 'new') setStatus(j, 'saved');
    toast(j.applyBy ? `Added a task due ${fmtShort(j.applyBy)}.` : 'Added a task to Later.');
  };

  return (
    <div className="page">
      <div className="card">
        <div className="jobs-head">
          <h2><Icon name="briefcase" /> Jobs</h2>
          <button className="soft" onClick={load} disabled={loading}>{loading ? 'Loading…' : 'Refresh'}</button>
        </div>
        <div className="pills">
          {FILTERS.map((f) => (
            <button key={f.id} className={'pill' + (filter === f.id ? ' on' : '')} onClick={() => setFilter(f.id)}>
              {f.label}{counts[f.id] > 0 && <span className="muted-n">{counts[f.id]}</span>}
            </button>
          ))}
        </div>
        {(jobs?.length ?? 0) > 0 && (
          <div className="quick"><Icon name="search" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search title, company, place, skill…" aria-label="Search jobs" /></div>
        )}
      </div>

      {jobs === null ? <div className="loader" aria-label="Loading" /> :
        jobs.length === 0 ? <ConnectHelp ready={!!store.state?.jobsKey} /> :
        shown.length === 0 ? <p className="empty" style={{ textAlign: 'center' }}>{q ? 'No jobs match that search.' : `No ${filter === 'all' ? '' : filter + ' '}jobs.`}</p> : (
          <div className="jobs">
            {shown.map((j) => {
              const left = j.applyBy ? daysBetween(today(), j.applyBy) : null;
              return (
                <article key={j.id} className={'card job' + (j.status === 'new' ? ' is-new' : '')}>
                  <div className="job-top">
                    <div style={{ minWidth: 0 }}>
                      <h3>{j.url ? <a href={j.url} target="_blank" rel="noopener noreferrer">{j.title}</a> : j.title}</h3>
                      <p className="muted small">{[j.company, j.location].filter(Boolean).join(' · ')}</p>
                    </div>
                    {j.match != null && <span className={'match' + (j.match >= 75 ? ' hi' : j.match >= 50 ? ' mid' : '')} title="Fit score from the job finder">{j.match}%</span>}
                  </div>
                  <div className="meta">
                    {j.status === 'new' && <span className="tag k-placement">New</span>}
                    {j.status === 'applied' && <span className="tag k-exam">Applied</span>}
                    {j.salary && <span className="chip">{j.salary}</span>}
                    {left != null && <span className={'chip' + (left < 0 ? '' : left <= 2 ? ' due-over' : left <= 7 ? ' due-today' : '')}>
                      <Icon name="clock" size={13} />{left < 0 ? 'Closed ' : 'Apply by '}{fmtShort(j.applyBy!)}</span>}
                    {j.posted && <span className="chip">Posted {j.posted}</span>}
                    <span className="chip">Found {ago(j.foundAt)}{j.source ? ` on ${j.source}` : ''}</span>
                  </div>
                  {j.summary && <p className="job-sum">{j.summary}</p>}
                  {j.tags.length > 0 && <div className="job-tags">{j.tags.map((t) => <span key={t}>{t}</span>)}</div>}
                  <div className="job-actions">
                    {j.url && <a className="primary-link" href={j.url} target="_blank" rel="noopener noreferrer"><Icon name="link" size={15} /> Open</a>}
                    {j.status !== 'saved' && j.status !== 'applied' && <button className="soft" onClick={() => setStatus(j, 'saved')}>Save</button>}
                    {j.status !== 'applied'
                      ? <button className="soft" onClick={() => setStatus(j, 'applied')}><Icon name="check" size={15} /> Applied</button>
                      : <button className="soft" onClick={() => setStatus(j, 'saved')}>Not applied</button>}
                    <button className="soft" onClick={() => addTask(j)}><Icon name="plus" size={15} /> Task</button>
                    {j.status === 'hidden'
                      ? <><button className="soft" onClick={() => setStatus(j, 'saved')}>Unhide</button>
                          <button className="soft" aria-label="Delete job" onClick={() => remove(j)}><Icon name="trash" size={15} /></button></>
                      : <button className="soft" aria-label="Hide job" title="Hide" onClick={() => setStatus(j, 'hidden')}><Icon name="x" size={15} /></button>}
                  </div>
                </article>
              );
            })}
          </div>
        )}
    </div>
  );
}

function ConnectHelp({ ready }: { ready: boolean }) {
  return (
    <div className="card">
      <h2>No jobs yet</h2>
      {ready
        ? <p className="muted">The job finder is set up. Run it and the jobs it posts will show up here, with a notification for new ones.</p>
        : <p className="muted">To connect your job finder, add a <b>JOBS_KEY</b> environment variable on the server (any long random string), then redeploy.</p>}
      <p className="muted small" style={{ margin: 0 }}>The job finder posts to <code>{location.origin}/api/jobs/ingest</code> with <code>Authorization: Bearer &lt;JOBS_KEY&gt;</code>. See <code>docs/JOB_FINDER.md</code> in the app’s folder.</p>
    </div>
  );
}
