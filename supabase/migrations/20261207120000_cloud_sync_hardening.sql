-- Harden cloud sync v2.
--
-- Three gaps in 20261207000000_cloud_sync_v2.sql are closed here rather than by
-- editing that already-applied migration:
--
--   1. the INSERT policy checked only the row's user_id, so any authenticated
--      account could occupy another score's (score_id, version) slot;
--   2. a collision was resolved with `do nothing`, so the owner's snapshot was
--      discarded without an error while the save still advanced;
--   3. nothing bounded retained history or stored score size.

-- 1. A version row must reference a score the caller owns. The archive trigger
--    is SECURITY DEFINER, so this policy governs direct PostgREST inserts only.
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

-- 2. Archive the pre-image, refuse a foreign occupant of the slot, and prune
--    the oldest pre-images so one score cannot retain an unbounded history.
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

-- 3. The same 2 MB ceiling the client applies before sending. `octet_length`
--    on the text form is immutable enough for a CHECK and counts the stored
--    document rather than a JavaScript string. `not valid` avoids failing the
--    migration on an older oversized row while still enforcing new writes.
alter table public.scores
	drop constraint if exists scores_data_size_check;
alter table public.scores
	add constraint scores_data_size_check
	check (octet_length(data::text) <= 2 * 1024 * 1024) not valid;
