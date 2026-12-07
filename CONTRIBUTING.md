# Contributing to WebScore

WebScore is a local-first browser notation editor. Contributions should keep it
usable with no account, no backend and no network, and should keep the notation
math deterministic. This document covers setup, checks, conventions and the
invariants that are easy to break.

By contributing, you agree that your contribution is licensed under the
project's [GNU Affero General Public License, version 3](LICENSE).

## Prerequisites

- **Bun** is the declared package manager (`devEngines` pins `1.3.14`; Vite+
  can fetch it if it is missing).
- **Vite+ (`vp`)** comes from the project's `vite-plus` dependency and pin. Use
  the `vp` that `vp install` resolves rather than a globally different version.
- **Playwright's Chromium** is needed for the end-to-end test:
  `bunx playwright install --with-deps chromium`.

The project does not pin Node separately; follow whatever Vite+ resolves. A
modern Chromium is also the practical target for manual testing because Web MIDI
is Chromium-only.

## Setup and running

```sh
vp install
vp dev
```

`vp dev` starts the development server. `vp preview` serves a production build.
There is no router; the app is a single shell.

## Checks

Run these before opening a pull request:

| Command | What it covers |
| --- | --- |
| `vp check` | Format check, lint and type check |
| `vp check --fix` | Apply formatting and safe lint fixes |
| `vp test run` | Unit tests (the `test` script runs exactly this) |
| `vp run build` | TypeScript project build plus production build |
| `vp run test:e2e` | Playwright paths through the real app |

`vp build` alone is Vite+'s built-in production build and skips the
`vue-tsc -b` step. Use `vp run build` for the gated build, which is what CI and
deploy use. `vp test` without `run` is the interactive/watch form; CI uses the
one-shot form.

The Playwright config starts its own dev server on `127.0.0.1:4173`, with
`VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` forced empty. The browser tests
are local-first by design and must not require an account, backend or network.

Artifacts:

- `dist/` — production build (ignored).
- `playwright-report/` — HTML report, uploaded by CI on failure (ignored).
- `test-results/` — traces/screenshots, kept on failure (ignored).

## Code style

The formatter configuration in `vite.config.ts` is the source of truth:

- Tabs for indentation.
- Double quotes.
- 80-column print width.
- Imports sorted.
- Markdown is excluded, so prose wrapping is up to the author.

Lint is type-aware. Use `<script setup lang="ts">` for Vue components, Pinia
stores for shared state, and keep browser-only work out of module top level when
it can be deferred (the local store and image export are good examples).

Comments should explain intent — why a boundary exists, why a value is measured
rather than chosen, why a workaround is necessary. Do not narrate what the code
already says. The existing codebase is unusually good at this; match it.

### No drift between UI surfaces

The command palette, keyboard layer, rail and keyboard map must agree:

- Put an action in `src/composables/useCommands.ts` with an id, active-voice
  title, hint, section, keywords and `run`.
- If it needs a direct key, add the branch in
  `src/composables/useEditorKeys.ts` and make it execute the registry entry.
- If it is a context-sensitive writing key (a letter, digit, drum shortcut,
  fret), it may call the store directly, but the registry should still describe
  the command and the keyboard map should label it.
- Read shared duration/time-signature data from `useCommands.ts`; do not create
  a second list in a component.
- If a command becomes user-facing enough, update `docs/user-guide.md` and the
  keyboard map.

The known exception is the part row's `Alt+↑/↓`: the row handles it and stops
propagation so the global arrow handler does not transpose the selected note.
Keep that behaviour explicit if you touch either side.

## Testing expectations

- Add unit tests next to the module (`src/**/*.test.ts`). There are 241 tests
  across 29 files. They cover arrangement/quantization, WAV planning, bars and
  rests, chord parsing, form order, page planning, mix rules, range selection
  and paste adaptation, the undo byte budget, selection prompts, cloud versions,
  help search, the text score view, palette contrast, diagnostics consent and
  redaction, `.webscore` round-trip (including older fallbacks), MusicXML staves,
  voices, transposition, lyrics, tuning/capo, drums, expression, harmony, pickup
  and form, performance padding, ties/velocities, articulation, SMF tempo, the
  template shelf, transposition, the voice cursor, loop mapping and speed,
  library metadata, fatal-error behaviour, practice preferences, and
  undo/storage identity. Extend the nearest suite rather than building a
  parallel one.
- Test model, format and store changes at the unit level. `.webscore` changes
  should include a round-trip with every optional field they touch and, where
  the shape changed, an older fixture that still opens. MusicXML and SMF
  changes should include a fixture or a representative in-memory case; a
  two-staff part must keep both staff lanes, and voices must stay in their own
  `<voice>` lanes, then merge for playback/MIDI.
- The Playwright paths are deliberately a short list, not a second pyramid:
  type notes → undo → redo → export/import MusicXML; import a two-staff piano
  score and write on either hand; write voice 2 without disturbing voice 1;
  mark a repeat and ending, set a pickup, then export and re-import; print a
  score onto real pages; start from a first-run template; open the full
  template shelf; render a real WAV; loop a bar and mute a part; write a chord
  and open the chart; check library metadata; advertise the installable
  manifest; select/copy/paste and loop a range; open the AI selection preview;
  search help, walk the tour and load the sample; reach the score by keyboard
  and read it as text; opt in to diagnostics; and render a 96-bar score in a
  window. If you change the shell, focus handling, first-run gate, staves,
  voices, form, practice, mix, chords, selection, AI, export or file flow, keep
  those working. Do not add live AI, network or credentials to them.
- For UI changes, include a screenshot or a short description of what you
  checked in the pull request. Test keyboard-only paths, since the editor is
  keyboard-first.
- `vp check` covers formatting, lint and types; a passing test run does not
  replace it.

## Local-first invariants

- **The score is plain JSON.** `Score` may contain only serializable data.
  Never put an `AudioBuffer`, `Date`, DOM node or class instance in it. The
  transcription recording is session-only and lives outside the score.
- **One local write path.** Autosave, `Ctrl/Cmd+S` and the library all go
  through `saveStoreToLocal()` in `useAutosave.ts`. Do not add a second local
  writer that can race the debounce or fork a record. Cloud save is the one
  separate, explicit writer (`saveToCloud()`) and must never run from the
  autosave watcher.
- **Keep the dirty state honest.** Edits mark the score unsaved; a successful
  write marks it saved only if the score has not changed during the write.
  Do not mark saved optimistically.
- **Respect local and cloud identity.** `localId` is the IndexedDB record;
  `cloudId` is the Supabase row and `cloudVersion` is the row version this
  device last saw. They are not interchangeable. Opening a score resets the
  local pointer and stores the cloud version so the next save is optimistic.
  Undo entries carry all three; keep that behaviour when touching history.
  Never update a cloud row without naming its expected version.
- **Selection stays in one lane.** Range maths lives in `core/selection.ts`.
  Every structural edit clamps or clears the range, and copy/cut/paste/
  duplicate/AI replacement takes one snapshot. Use the clipboard for cross-part
  movement rather than pretending two staves are one timeline.
- **Diagnostics are opt-in and local.** Add event names, counts and short enums,
  never free text. Use the redactor in `lib/diagnostics.ts`; no default endpoint
  and no automatic send.
- **Clean close and crash are different.** The clean-close flag is set only on
  an unload with no unsaved work and no pending recovery. Do not clear a
  recovery record just because the banner was shown.
- **Schema discipline.** `.webscore` is at `schemaVersion` 4 and has a strict
  validator. A model change that alters meaning needs a version bump, a
  migration and round-trip tests. The reader must keep opening v1, v2 and v3
  files: a v1 `part.events` becomes staff 0, a v2 staff keeps its voices, a v3
  file keeps its expression/form/layout, and the current fields default
  cleanly. Legacy local and cloud records go through `normalizeScore()` in
  `core/migrate.ts`; that reader is total. Never reintroduce `part.events` or
  any second flat event path: a part's events live on `Part.staves[n].events`
  (voice 1) and `Part.staves[n].voices` (voices 2+). A malformed file must
  produce a readable error, not a half-loaded score.
- **Playback and MIDI share one performance path.** Both consume
  `performanceNotesForPart()` from `core/performance.ts`, which reads
  `core/form.ts` for order and `core/sequence.ts` for timed notes. Do not merge
  ties, apply dynamics or expand repeats separately in `playback.ts` or
  `smf.ts`; a difference between what is heard and what is exported is a bug in
  the shared reading, not a place to patch one destination.
- **Nothing is lost on a crash.** If you add state that belongs to the piece,
  it must be in the score and therefore autosaved and exported. If it is a
  preference, it belongs in `settings.ts` and `localStorage`.

## AI security

- **BYOK only.** Every AI path uses the user's own key, sent straight from the
  page to the provider they configured. Do not add a hosted key, a server-side
  proxy, an unauthenticated function, or a fallback that spends the project's
  money.
- **Provider-agnostic.** The protocol, preset list and model resolution live in
  `lib/ai-provider.ts`; feature code only calls `requestJson()`. Add a provider
  as a preset, not as a second request path or a vendor SDK call in a feature.
- **No secrets in the repository.** Never commit `.env`, `client_secret_*.json`
  (already ignored), a Supabase service-role key, or any Google OAuth client
  secret. Only the Supabase anon key is allowed in the browser build.
- The provider settings live in `stores/ai-key.ts`: `localStorage` by default,
  `sessionStorage` when the user chooses session-only. Do not move the key into
  a cookie, URL, log, error report or score file. Changing provider must clear
  the key rather than carry it across.
- AI output is untrusted input. It goes through `core/ai-notation.ts` (or the
  arrangement validator), which must stay total and warning-based. Do not let a
  model response write ticks, bypass range folding, or throw into the renderer.
- The transcription path never sends the recording. It sends detector output as
  text. Keep it that way.
- If you add a custom endpoint or a new protocol, keep the key handling
  client-side and document it in the user guide/privacy note.

## Optional Supabase setup

Cloud is optional. The app must build and work with no Supabase environment.

1. Create a Supabase project and a Google OAuth client.
2. Apply the SQL in `supabase/migrations/` through your normal Supabase
   workflow (dashboard SQL editor or the Supabase CLI). The repository does not
   define a package script for this.
3. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in a local `.env` (never
   commit it) or in the repository secrets used by the deploy workflow.
4. Configure the Google provider and the authorised redirect URL in Supabase.
   The app computes its return URL from `BASE_URL`, so a project site under
   `/webscore/` returns there.
5. Verify the `scores` table has RLS enabled and the four own-row policies from
   the migration. Never use a service-role key in the client.

The deploy workflow on `main` already reads the two `VITE_SUPABASE_*` secrets.
An unconfigured build should continue to show the “not configured” copy rather
than failing to boot.

## Commits and pull requests

- Write commit subjects in the imperative, describing the behaviour:
  “Keep each undo on the record it came from”, not “fixed undo”.
- Keep a commit focused. A commit that changes the model should include its
  migration/validation and tests; a command change should include the registry
  entry and any keyboard branch.
- In the pull request, say what changed, why, and how you verified it. List the
  commands you ran. Call out anything you could not verify — real MIDI hardware
  and Safari/Firefox gaps are legitimate unknowns, not things to paper over.
- Do not commit `dist/`, Playwright reports, test results, `.env` or editor
  files.
- Update the docs when behaviour changes:
  - `docs/user-guide.md` for anything a player can do or see.
  - `docs/architecture.md` for a boundary, format, persistence or pipeline
    change.
  - `README.md` for a changed product claim.
  - `ROADMAP.md` only when the roadmap itself changes.
- If a change introduces a new limitation (for example, a file format that does
  not round-trip a field), document the limitation next to the feature rather
  than leaving the old promise in place.

## Where to look first

- The command registry: `src/composables/useCommands.ts`.
- The keyboard layer: `src/composables/useEditorKeys.ts`.
- The score store and history: `src/stores/score.ts`.
- Autosave and recovery: `src/composables/useAutosave.ts` and
  `src/lib/local-store.ts`.
- The model, tick helpers and voices: `src/core/model.ts`.
- Legacy-score normalization and staff creation: `src/core/migrate.ts`.
- Bars, rests and mark shifting: `src/core/bars.ts`.
- Ties, dynamics and articulations to timed notes: `src/core/sequence.ts`.
- Repeats, endings and jumps: `src/core/form.ts`.
- Loop ranges and speed: `src/core/practice.ts` and `src/stores/practice.ts`.
- Mute, solo and levels: `src/core/mix.ts`.
- Chord symbols: `src/core/chord-symbol.ts`.
- Performance-order notes: `src/core/performance.ts`.
- The shared synth and offline WAV renderer: `src/core/synth.ts`,
  `src/core/audio-export.ts`.
- The offline shell: `public/sw.js`, `public/manifest.webmanifest` and
  `src/main.ts`.
- Page geometry and the print sheet: `src/core/layout.ts`,
  `src/lib/print-sheet.ts`.
- Starter scores: `src/core/templates.ts`.
- The native file: `src/core/webscore.ts`.
- MusicXML staves, voices, transposition, lyrics, tuning and drums:
  `src/core/musicxml.ts`.
- The AI boundary: `src/lib/ai-score.ts` and `src/core/ai-notation.ts`.
- The renderer: `src/components/editor/ScoreCanvas.vue`.
- The shell and error handling: `src/App.vue`, `src/main.ts`, `src/lib/fatal.ts`.
