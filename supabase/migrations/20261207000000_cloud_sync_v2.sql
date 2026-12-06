-- Cloud sync v2: per-score opt-in, optimistic versions and restorable history.
--
-- The browser sends the version it last saw with every save. The version
-- trigger archives the previous row and increments, so a second save that
-- still names the old version touches no row and becomes a conflict the UI can
-- resolve instead of silently overwriting someone else's edit.

alter table public.scores
	add column if not exists version integer not null default 1;

alter table public.scores
	add column if not exists sync_enabled boolean not null default false;

create table if not exists public.score_versions (
	id uuid primary key default gen_random_uuid(),
	score_id uuid not null references public.scores (id) on delete cascade,
	user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
	version integer not null,
	title text not null default 'Untitled Score',
	data jsonb not null,
	created_at timestamptz not null default now(),
	unique (score_id, version)
);

create index if not exists score_versions_score_version_idx
	on public.score_versions (score_id, version desc);

alter table public.score_versions enable row level security;

drop policy if exists "select own score versions" on public.score_versions;
create policy "select own score versions" on public.score_versions
	for select using (auth.uid() = user_id);

drop policy if exists "insert own score versions" on public.score_versions;
create policy "insert own score versions" on public.score_versions
	for insert with check (auth.uid() = user_id);

drop policy if exists "delete own score versions" on public.score_versions;
create policy "delete own score versions" on public.score_versions
	for delete using (auth.uid() = user_id);

-- Archive the row that is about to be replaced, then advance its version.
-- The insert is idempotent so a retried update cannot duplicate a version.
create or replace function public.archive_score_version()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
	insert into public.score_versions (score_id, user_id, version, title, data)
	values (old.id, old.user_id, old.version, old.title, old.data)
	on conflict (score_id, version) do nothing;
	new.version := old.version + 1;
	return new;
end;
$$;

drop trigger if exists scores_archive_version on public.scores;
create trigger scores_archive_version
	before update on public.scores
	for each row execute function public.archive_score_version();

-- Account deletion for the signed-in person only. The anon key cannot delete
-- from auth.users; a security-definer function can, while auth.uid() keeps it
-- scoped to the caller. Cascades remove scores and versions.
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
begin
	delete from auth.users where id = auth.uid();
end;
$$;

revoke all on function public.delete_my_account() from public;
grant execute on function public.delete_my_account() to authenticated;
