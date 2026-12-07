-- Initial cloud schema: one row per saved score, optimistic versions and
-- restorable history.
--
-- Consolidated form of the earlier scores, cloud sync v2 and hardening
-- migrations. The target project is empty, so the final shape is created
-- directly instead of altering a table that does not exist yet.

create table if not exists public.scores (
	id uuid primary key default gen_random_uuid(),
	user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
	title text not null default 'Untitled Score',
	data jsonb not null,
	version integer not null default 1,
	sync_enabled boolean not null default false,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now()
);

create index if not exists scores_user_updated_idx
	on public.scores (user_id, updated_at desc);

-- The same 2 MB ceiling the client applies before sending. `octet_length` on
-- the text form is immutable enough for a CHECK and counts the stored document
-- rather than a JavaScript string.
alter table public.scores
	drop constraint if exists scores_data_size_check;
alter table public.scores
	add constraint scores_data_size_check
	check (octet_length(data::text) <= 2 * 1024 * 1024);

alter table public.scores enable row level security;

drop policy if exists "select own scores" on public.scores;
create policy "select own scores" on public.scores
	for select using (auth.uid() = user_id);

drop policy if exists "insert own scores" on public.scores;
create policy "insert own scores" on public.scores
	for insert with check (auth.uid() = user_id);

drop policy if exists "update own scores" on public.scores;
create policy "update own scores" on public.scores
	for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "delete own scores" on public.scores;
create policy "delete own scores" on public.scores
	for delete using (auth.uid() = user_id);

create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
	new.updated_at = now();
	return new;
end;
$$;

drop trigger if exists scores_set_updated_at on public.scores;
create trigger scores_set_updated_at
	before update on public.scores
	for each row execute function public.set_updated_at();

-- Version history. The browser sends the version it last saw with every save.
-- The archive trigger stores the previous row and increments, so a second save
-- that still names the old version touches no row and becomes a conflict the
-- UI can resolve instead of silently overwriting someone else's edit.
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

-- A version row must reference a score the caller owns. The archive trigger is
-- SECURITY DEFINER, so this policy governs direct PostgREST inserts only.
drop policy if exists "insert own score versions" on public.score_versions;
create policy "insert own score versions" on public.score_versions
	for insert with check (
		auth.uid() = user_id
		and exists (
			select 1
			from public.scores s
			where s.id = score_id and s.user_id = auth.uid()
		)
	);

drop policy if exists "delete own score versions" on public.score_versions;
create policy "delete own score versions" on public.score_versions
	for delete using (auth.uid() = user_id);

-- Archive the pre-image, refuse a foreign occupant of the slot, and prune the
-- oldest pre-images so one score cannot retain an unbounded history.
create or replace function public.archive_score_version()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
	max_versions constant integer := 200;
begin
	insert into public.score_versions (score_id, user_id, version, title, data)
	values (old.id, old.user_id, old.version, old.title, old.data)
	on conflict (score_id, version) do nothing;

	if not found then
		-- A retry of the same version is harmless. A row owned by someone else
		-- is not: the owner's snapshot would be silently lost.
		if not exists (
			select 1
			from public.score_versions
			where score_id = old.id
				and version = old.version
				and user_id = old.user_id
		) then
			raise exception
				'Version % of score % is already occupied', old.version, old.id
				using errcode = 'unique_violation';
		end if;
	end if;

	delete from public.score_versions
	where score_id = old.id
		and version <= old.version - max_versions;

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
