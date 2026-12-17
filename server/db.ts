// Database access. In production DATABASE_URL points at Postgres (Neon, Supabase, ...).
// Without it (local dev) an embedded Postgres (PGlite) stores data in ./.data/pglite.

export type Row = Record<string, unknown>;
export interface Db {
  q<T = Row>(text: string, params?: unknown[]): Promise<T[]>;
}

const SCHEMA = `
create table if not exists tasks (
  id          text primary key,
  title       text not null,
  subject     text not null default '',
  due         text,                       -- YYYY-MM-DD in the user's local calendar
  remind_at   timestamptz,
  est         integer not null default 30,
  status      text not null default 'later' check (status in ('later','today','done')),
  ord         double precision not null default 0,
  steps       jsonb not null default '[]'::jsonb,
  reminded    boolean not null default false,
  created_at  timestamptz not null default now(),
  done_at     timestamptz
);
alter table tasks add column if not exists notes text not null default '';
alter table tasks add column if not exists kind text not null default 'study';   -- study | exam | placement | deadline
alter table tasks add column if not exists link text not null default '';
alter table tasks add column if not exists repeat text not null default '';      -- '' | daily | weekdays | weekly
alter table tasks add column if not exists folder text not null default '';      -- a plan/folder inside the subject, e.g. "Viva"

create table if not exists subjects (
  id          text primary key,
  name        text not null unique,
  kind        text not null default 'course',   -- course | exam | placement
  exam_date   text,                             -- YYYY-MM-DD
  topics      jsonb not null default '[]'::jsonb,
  file_name   text not null default '',
  created_at  timestamptz not null default now()
);
create index if not exists tasks_remind_idx on tasks (remind_at) where reminded = false;

create table if not exists focus_log (
  day      text primary key,              -- YYYY-MM-DD local
  minutes  integer not null default 0
);

create table if not exists push_subs (
  endpoint    text primary key,
  sub         jsonb not null,
  created_at  timestamptz not null default now()
);

create table if not exists jobs (
  id          text primary key,              -- hash of the job's link (or title+company), so re-posts update instead of duplicating
  title       text not null,
  company     text not null default '',
  location    text not null default '',
  url         text not null default '',
  source      text not null default '',      -- where the finder found it, e.g. "LinkedIn"
  salary      text not null default '',
  posted      text not null default '',      -- as the source shows it, e.g. "2 days ago"
  apply_by    text,                          -- YYYY-MM-DD
  summary     text not null default '',
  tags        jsonb not null default '[]'::jsonb,
  match       integer,                       -- 0-100, the finder's fit score
  status      text not null default 'new',   -- new | saved | applied | hidden
  found_at    timestamptz not null default now(),
  seen_at     timestamptz not null default now()
);
create index if not exists jobs_found_idx on jobs (found_at desc);

-- Repair lists that an older version stored as JSON text ("[...]" as a string) instead of a real list.
update tasks    set steps  = (steps  #>> '{}')::jsonb where jsonb_typeof(steps)  = 'string';
update subjects set topics = (topics #>> '{}')::jsonb where jsonb_typeof(topics) = 'string';
update jobs     set tags   = (tags   #>> '{}')::jsonb where jsonb_typeof(tags)   = 'string';

create table if not exists alarms (
  id      text primary key,
  at      timestamptz not null,
  title   text not null,
  body    text not null default '',
  sent    boolean not null default false
);
`;

let opening: Promise<Db> | null = null;
export function db(): Promise<Db> {
  opening ??= open().catch((e) => {
    opening = null;
    throw e;
  });
  return opening;
}

async function open(): Promise<Db> {
  const url = process.env.DATABASE_URL;
  let d: Db;
  if (url) {
    const { default: postgres } = await import('postgres');
    // prepare:false keeps it compatible with transaction-mode poolers (Neon/Supabase).
    const sql = postgres(url, { max: 1, prepare: false, idle_timeout: 20, onnotice: () => {} });
    d = { q: async (text, params = []) => (await sql.unsafe(text, params as never[])) as never };
    await sql.unsafe(SCHEMA);
  } else {
    if (process.env.VERCEL) throw new Error('DATABASE_URL is not set');
    const { PGlite } = await import('@electric-sql/pglite');
    (await import('node:fs')).mkdirSync('./.data', { recursive: true });
    const pg = new PGlite('./.data/pglite');
    await pg.exec(SCHEMA);
    d = { q: async (text, params = []) => (await pg.query(text, params)).rows as never };
    console.log('[db] using embedded PGlite at ./.data/pglite');
  }
  return d;
}
