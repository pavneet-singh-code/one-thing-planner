export type Status = 'later' | 'today' | 'done';
export type Kind = 'study' | 'exam' | 'placement' | 'deadline' | 'other';
export type Repeat = '' | 'daily' | 'weekdays' | 'weekly' | `days:${string}`;
export type SubjectKind = 'course' | 'exam' | 'placement' | 'project' | 'other';
export interface Topic { title: string; done: boolean }
export interface Subject { id: string; name: string; kind: SubjectKind; examDate: string | null; topics: Topic[]; fileName: string }
export interface Step { text: string; done: boolean }
export interface Task {
  id: string;
  title: string;
  subject: string;
  folder: string;
  notes: string;
  kind: Kind;
  link: string;
  repeat: Repeat;
  due: string | null;
  remindAt: string | null;
  est: number;
  status: Status;
  ord: number;
  steps: Step[];
  reminded: boolean;
  createdAt: string;
  doneAt: string | null;
}
export interface FocusDay { day: string; minutes: number }
export type JobStatus = 'new' | 'saved' | 'applied' | 'hidden';
export interface Job {
  id: string; title: string; company: string; location: string; url: string; source: string; salary: string; posted: string;
  applyBy: string | null; summary: string; tags: string[]; match: number | null; status: JobStatus; foundAt: string; seenAt: string;
}
export interface AppState {
  tasks: Task[]; focus: FocusDay[]; subjects: Subject[]; newJobs: number; jobsKey: boolean; ai: boolean; push: boolean; vapidPublicKey: string;
}

const KEY = 'onething.key';
export const getKey = () => { try { return localStorage.getItem(KEY) ?? ''; } catch { return ''; } };
export const setKey = (k: string) => { try { localStorage.setItem(KEY, k); } catch { /* private mode */ } };

export class ApiError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${getKey()}` },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError('Can’t reach the server. Check your connection.', 0);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError((data as { error?: string }).error || `Request failed (${res.status})`, res.status);
  return data as T;
}

export const api = {
  state: async () => normalizeState(await call<AppState>('GET', '/state')),
  createTasks: async (tasks: Partial<Task>[]) => ({ tasks: arr<Task>((await call<{ tasks: Task[] }>('POST', '/tasks', { tasks })).tasks).filter(isTask).map(normalizeTask) }),
  updateTask: async (id: string, patch: Partial<Task>) => ({ task: normalizeTask((await call<{ task: Task }>('PATCH', `/tasks/${encodeURIComponent(id)}`, patch)).task) }),
  deleteTask: (id: string) => call('DELETE', `/tasks/${encodeURIComponent(id)}`),
  logFocus: (day: string, minutes: number) => call<FocusDay>('POST', '/focus', { day, minutes }),
  setAlarm: (a: { id: string; at: string; title: string; body: string }) => call('POST', '/alarms', a),
  clearAlarm: (id: string) => call('DELETE', `/alarms/${encodeURIComponent(id)}`),
  subscribe: (subscription: PushSubscriptionJSON) => call('POST', '/push/subscribe', { subscription }),
  unsubscribe: (endpoint: string) => call('POST', '/push/unsubscribe', { endpoint }),
  testPush: () => call<{ sent: number; devices: number }>('POST', '/push/test'),
  planGoal: (b: { goal: string; deadline: string; hoursPerDay: number; today: string; pdf?: string }) =>
    call<{ summary: string; rules?: string[]; docNotes?: string; tasks: { title: string; date: string; minutes: number; kind?: string }[] }>('POST', '/ai/plan-goal', b),
  refinePlan: (b: { instruction: string; tasks: { title: string; date: string; minutes: number; kind: string }[]; today: string; deadline: string | null; hoursPerDay: number | null; context: string; history: string[] }) =>
    call<{ summary: string; rules?: string[]; tasks: { title: string; date: string; minutes: number; kind?: string }[] }>('POST', '/ai/refine-plan', b),
  planDay: (b: { hours: number; today: string }) => call<{ pick: { id: string; why: string }[]; advice: string }>('POST', '/ai/plan-day', b),
  saveSubject: async (s: Subject) => ({ subject: normalizeSubject((await call<{ subject: Subject }>('PUT', `/subjects/${encodeURIComponent(s.id)}`, s)).subject) }),
  deleteSubject: (id: string) => call('DELETE', `/subjects/${encodeURIComponent(id)}`),
  readSyllabus: (b: { pdf?: string; text?: string; subject: string; kind: SubjectKind; examDate: string | null; hoursPerDay: number; today: string; plan: boolean }) =>
    call<{ topics: string[]; summary: string; tasks: { title: string; date: string; minutes: number; kind?: string }[] }>('POST', '/ai/syllabus', b),
  breakDown: (taskId: string) => call<{ steps: string[] }>('POST', '/ai/breakdown', { taskId }),
  jobs: async () => arr<Job>((await call<{ jobs: Job[] }>('GET', '/jobs')).jobs).filter((j) => j && typeof j.id === 'string')
    .map((j) => ({ ...j, tags: arr<string>(j.tags).map(String), match: j.match == null ? null : Number(j.match), foundAt: String(j.foundAt), seenAt: String(j.seenAt) })),
  setJobStatus: (id: string, status: JobStatus) => call<{ job: Job }>('PATCH', `/jobs/${encodeURIComponent(id)}`, { status }),
  deleteJob: (id: string) => call('DELETE', `/jobs/${encodeURIComponent(id)}`),
};

export const newId = () => 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

/* Old or odd data from the server must never crash the screen: fill in safe defaults. */
/** A list, or [] for anything else. A list saved as JSON text (an old server bug) is read back as the list. */
const arr = <T,>(v: unknown): T[] => {
  if (typeof v === 'string' && v.trimStart().startsWith('[')) { try { v = JSON.parse(v); } catch { /* not JSON */ } }
  return Array.isArray(v) ? (v as T[]) : [];
};
const isTask = (t: Task) => !!t && typeof t.id === 'string';
const txt = (v: unknown) => (typeof v === 'string' ? v : '');
function normalizeTask(t: Task): Task {
  return {
    ...t,
    title: txt(t.title) || '(untitled)', subject: txt(t.subject), folder: txt(t.folder), notes: txt(t.notes), link: txt(t.link),
    kind: (['study', 'exam', 'placement', 'deadline', 'other'].includes(t.kind) ? t.kind : 'study') as Kind,
    repeat: (typeof t.repeat === 'string' ? t.repeat : '') as Repeat,
    status: (['later', 'today', 'done'].includes(t.status) ? t.status : 'later') as Status,
    due: typeof t.due === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(t.due) ? t.due : null,
    remindAt: t.remindAt ? String(t.remindAt) : null,
    doneAt: t.doneAt ? String(t.doneAt) : null,
    createdAt: t.createdAt ? String(t.createdAt) : new Date(0).toISOString(),
    est: Number(t.est) || 30, ord: Number(t.ord) || 0,
    steps: arr<Step>(t.steps).filter((x) => x && typeof x.text === 'string'),
    reminded: !!t.reminded,
  };
}
function normalizeSubject(x: Subject): Subject {
  return {
    ...x, topics: arr<Topic>(x.topics).filter((t) => t && typeof t.title === 'string'), fileName: txt(x.fileName),
    examDate: typeof x.examDate === 'string' ? x.examDate : null,
    kind: (['course', 'exam', 'placement', 'project', 'other'].includes(x.kind) ? x.kind : 'course') as SubjectKind,
  };
}
function normalizeState(s: AppState): AppState {
  const tasks = arr<Task>(s?.tasks).filter(isTask).map(normalizeTask);
  const subjects = arr<Subject>(s?.subjects).filter((x) => x && typeof x.name === 'string').map(normalizeSubject);
  const focus = arr<FocusDay>(s?.focus).filter((f) => f && typeof f.day === 'string').map((f) => ({ day: f.day, minutes: Number(f.minutes) || 0 }));
  return { ...s, tasks, subjects, focus, newJobs: Number(s?.newJobs) || 0, jobsKey: !!s?.jobsKey, ai: !!s?.ai, push: !!s?.push, vapidPublicKey: txt(s?.vapidPublicKey) };
}
