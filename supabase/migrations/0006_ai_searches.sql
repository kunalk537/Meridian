-- AI part searches: what the user asked, and what was asked, answered and picked.
-- The AI runs in the user's browser with their own key, which is never stored here.
create table if not exists public.ai_searches (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  request text not null check (char_length(request) between 1 and 4000),
  context text check (char_length(context) <= 20000),
  created_at timestamptz not null default now()
);
create index if not exists ai_searches_user_idx on public.ai_searches (user_id, created_at desc);

create table if not exists public.ai_events (
  id bigint generated always as identity primary key,
  search_id uuid not null references public.ai_searches (id) on delete cascade,
  kind text not null check (kind in ('step', 'question', 'answer', 'picks', 'message', 'reply')),
  body jsonb not null check (pg_column_size(body) <= 200000),
  created_at timestamptz not null default now()
);
create index if not exists ai_events_search_idx on public.ai_events (search_id, id);

-- When each user's own assistant last called Meridian over MCP. Set by the server.
create table if not exists public.ai_connections (
  user_id uuid primary key references auth.users (id) on delete cascade,
  client text not null,
  last_seen_at timestamptz not null default now()
);

alter table public.ai_searches enable row level security;
alter table public.ai_events enable row level security;
alter table public.ai_connections enable row level security;

drop policy if exists "own ai_searches read" on public.ai_searches;
create policy "own ai_searches read" on public.ai_searches for select using (auth.uid() = user_id);
drop policy if exists "own ai_searches add" on public.ai_searches;
create policy "own ai_searches add" on public.ai_searches for insert with check (auth.uid() = user_id);
drop policy if exists "own ai_searches delete" on public.ai_searches;
create policy "own ai_searches delete" on public.ai_searches for delete using (auth.uid() = user_id);

drop policy if exists "own ai_events read" on public.ai_events;
create policy "own ai_events read" on public.ai_events for select
  using (exists (select 1 from public.ai_searches s where s.id = search_id and s.user_id = auth.uid()));
drop policy if exists "own ai_events add" on public.ai_events;
create policy "own ai_events add" on public.ai_events for insert
  with check (exists (select 1 from public.ai_searches s where s.id = search_id and s.user_id = auth.uid()));

drop policy if exists "own ai_connections read" on public.ai_connections;
create policy "own ai_connections read" on public.ai_connections for select using (auth.uid() = user_id);

revoke all on public.ai_searches, public.ai_events, public.ai_connections from anon, authenticated;
grant select, insert, delete on public.ai_searches to authenticated;
grant select, insert on public.ai_events to authenticated;
grant select on public.ai_connections to authenticated;
grant all on public.ai_searches, public.ai_events, public.ai_connections to service_role;
