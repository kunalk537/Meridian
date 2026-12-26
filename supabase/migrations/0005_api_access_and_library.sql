-- Supabase no longer exposes new tables to its Data API automatically, so each
-- role needs explicit grants. Row-level security still decides which rows.
grant usage on schema public to anon, authenticated, service_role;

revoke all on
  public.profiles, public.saved_parts, public.search_history, public.projects,
  public.bom_lines, public.provider_prefs, public.mcp_api_keys,
  public.mcp_oauth_clients, public.mcp_oauth_authz_requests,
  public.mcp_oauth_codes, public.mcp_oauth_grants
from anon, authenticated;

grant select, insert, update, delete on
  public.profiles, public.saved_parts, public.search_history, public.projects,
  public.bom_lines, public.provider_prefs, public.mcp_api_keys
to authenticated;

grant all on
  public.profiles, public.saved_parts, public.search_history, public.projects,
  public.bom_lines, public.provider_prefs, public.mcp_api_keys,
  public.mcp_oauth_clients, public.mcp_oauth_authz_requests,
  public.mcp_oauth_codes, public.mcp_oauth_grants
to service_role;

-- Editing a BOM counts as editing its project, so lists sort by last change.
-- Security definer because deleting an account cascades here as the auth role,
-- which has no access to public tables.
create or replace function public.touch_project()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.projects set updated_at = now()
  where id = case when tg_op = 'DELETE' then old.project_id else new.project_id end;
  return null;
end;
$$;
revoke execute on function public.touch_project() from public, anon, authenticated;

drop trigger if exists bom_lines_touch_project on public.bom_lines;
create trigger bom_lines_touch_project
  after insert or update or delete on public.bom_lines
  for each row execute function public.touch_project();

-- The shared parts library: compressed pieces of the catalogue plus index.json.
-- Private with no policies, so only the server's service role can use it.
insert into storage.buckets (id, name, public, file_size_limit)
values ('library', 'library', false, 52428800)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;
