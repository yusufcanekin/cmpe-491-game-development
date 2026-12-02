-- Play sessions from the GitHub Pages build. Run once in the Supabase SQL editor.
-- The page writes with the public anon/publishable key, so the table is insert-only for anon:
-- visitors can add rows but cannot read, change or delete them. Read data from the dashboard
-- (Table editor / SQL editor) or with the secret service_role key, never from the page.

create table if not exists public.play_sessions (
  id            bigint generated always as identity primary key,
  created_at    timestamptz not null default now(),
  player_id     uuid not null,                 -- random id kept in the player's browser
  session_id    uuid not null unique,          -- one row per game; retries cannot duplicate it
  client_version smallint not null,
  level         smallint not null check (level between 1 and 50),   -- 1-based, as shown in the UI
  seed          bigint not null,
  status        text not null check (status in ('won', 'lost', 'dead', 'abandoned')),
  goal          smallint not null check (goal between 0 and 1000),
  collected     smallint not null check (collected between 0 and 10000),
  move_budget   smallint not null check (move_budget between 0 and 1000),
  moves_used    smallint not null check (moves_used between 0 and 1000),
  human_moves   smallint not null check (human_moves between 0 and 1000),
  agent_moves   smallint not null check (agent_moves between 0 and 1000),
  hints         smallint not null check (hints between 0 and 1000),
  duration_ms   integer not null check (duration_ms between 0 and 86400000),
  -- [[a, b, actor, collected_after], ...]; boards are reproducible from level + seed + swaps.
  turns         jsonb not null check (jsonb_typeof(turns) = 'array' and pg_column_size(turns) < 32768)
);

create index if not exists play_sessions_level_idx on public.play_sessions (level, status);

alter table public.play_sessions enable row level security;

drop policy if exists "anon can insert sessions" on public.play_sessions;
create policy "anon can insert sessions" on public.play_sessions
  for insert to anon with check (true);

-- Explicit grants: newer projects may not expose new tables to the Data API automatically.
revoke all on public.play_sessions from anon, authenticated;
grant insert on public.play_sessions to anon;
