# Backlog

Operational follow-ups that are not product roadmap work.

## Remote cleanup

- [x] **Delete the deployed `arrange-score` Supabase Edge Function.**
  Done: the WebScore app/project was removed from Supabase entirely, so the
  unauthenticated hosted AI endpoint is gone with it.

- [ ] **Remove or replace the Supabase environment in deployed builds.**
  `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` may still be set in the
  GitHub Actions secrets or the deploy environment that pointed at the deleted
  project. An unconfigured build is supported — it keeps every local feature
  and shows “cloud sync is not configured” — but stale values make the site
  offer a sign-in that cannot work. Remove the two secrets (or point them at a
  new project), then rebuild and redeploy.

- [ ] **Check the local `.env` for the same stale values.**
  The file is ignored and untracked; do not commit it. Delete the two
  `VITE_SUPABASE_*` lines, or point them at a new project if cloud is wanted
  again.

- [ ] **If cloud is wanted again, recreate it deliberately.**
  Create a new Supabase project, apply the SQL in `supabase/migrations/`,
  configure Google OAuth, and set the two `VITE_SUPABASE_*` secrets. The
  optional cloud code stays in the repository for this; no new sync work is
  planned in the current horizon.
