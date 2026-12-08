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
  Create a new Supabase project, apply every migration in
  `supabase/migrations/` (including the M5 `cloud_sync_v2` one), configure
  Google OAuth, and set the two `VITE_SUPABASE_*` secrets. The optional cloud
  code stays in the repository; M5 added per-score opt-in, conflict versions,
  history restore and account export/delete, none of which has been exercised
  against a live project yet.

## L8–L10 follow-ups

- [ ] **Finish the touch entry on real phones and tablets.** An Android phone
  (360×712 CSS px, Brave/Chromium) passed the fretboard, keybed, tap-to-place,
  long-press selection, score scrolling, rail and touch-entry toggles, dark
  theme, install prompt and offline reload. That pass found and fixed a redraw
  that reset the score scroll and footer crowding at 360 px. Still to check:
  iOS Safari, a tablet, audible audition and launching the installed PWA.
- [ ] **Record the first real MIDI device results.** Use the in-app MIDI hardware
  check on at least one keyboard and one kit, then copy the findings into
  `docs/midi-compatibility.md`. The matrix ships empty and must not look tested
  until this is done.
- [ ] **Check the dark palette on a real display.** Contrast is unit-tested. The
  shell, score sheet, touch entry and footer were checked on an Android phone in
  dark mode; dialogs, charts, native controls and low brightness remain.

## M5 follow-ups

- [ ] **Verify cloud sync v2 against a real Supabase project.** Apply the
  migration, then exercise: version conflict from two tabs, overwrite/open/copy,
  restoring an archived version, per-score opt-out, account export and the
  `delete_my_account()` RPC. The pure version/bundle rules are unit-tested; the
  network path is not.
- [ ] **Decide on a remote diagnostics sink.** Usage events are local and
  opt-in, and no endpoint ships. If activation/retention dashboards are wanted,
  choose a privacy-respecting endpoint and document its retention. Exported
  bundles remain the fallback.
- [ ] **Validate the AI selection path against the live API.** Prompts, parsing,
  bar fitting, expression merge and cost display are unit-tested; a real
  reharmonize/simplify/fix on a piano and a drum part would confirm the model
  follows the same-bar constraint reliably.
- [ ] **Try a multi-hand selection workflow.** A range is deliberately one
  staff and voice. If real piano editing makes two-lane selection painful,
  design it rather than widening the current model opportunistically.
- [ ] **Repeat the accessibility pass with a screen reader.** The text score
  view, live cursor announcements, focus order and contrast tests cover the M5
  bar, but NVDA/VoiceOver on the score and rail has not been tested.

## M4 follow-ups

- [ ] **Validate the offline shell in Firefox and Safari.** The service worker
  and install prompt have been checked in Chromium against a production build.
  Firefox/Safari caching, install and offline reload are not guaranteed.
- [ ] **Exercise WAV export with a sampled kit.** The renderer and the built-in
  synth are covered by a real browser download; a sampled kit that is already
  cached should be rendered once on a real connection to prove the smplr
  offline path end to end.
- [ ] **Decide whether chart view should print.** It is a screen lead
  sheet/chord chart today; printing still uses the engraved score.
