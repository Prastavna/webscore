-- Harden function access.
--
-- Trigger functions do not need EXECUTE grants for the triggers to fire.
-- Remove them from the API roles so they cannot be called through
-- /rest/v1/rpc. `delete_my_account` stays callable by signed-in users only.

alter function public.set_updated_at() set search_path = public;

revoke all on function public.set_updated_at()
	from public, anon, authenticated;
revoke all on function public.archive_score_version()
	from public, anon, authenticated;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
