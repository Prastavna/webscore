-- Cloud score persistence: one row per saved score, whole Score stored as jsonb.
create table if not exists public.scores (
	id uuid primary key default gen_random_uuid(),
	user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
	title text not null default 'Untitled Score',
	data jsonb not null,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now()
);

create index if not exists scores_user_updated_idx
	on public.scores (user_id, updated_at desc);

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
