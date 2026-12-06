# Backlog

Operational follow-ups that are not product roadmap work.

## Remote cleanup

- [ ] **Delete the deployed `arrange-score` Supabase Edge Function.**
  Its source and deploy docs were removed with M1/N6, but the function is still
  live in the project. Delete it with:

  ```sh
  bunx supabase functions delete arrange-score --project-ref <your-project-ref>
  ```

  Then confirm it is gone from the Supabase dashboard. Until this is done, an
  unauthenticated hosted AI endpoint remains reachable even though the repo no
  longer contains its code.
