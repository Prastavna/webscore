# WebScore — Product Roadmap

**Status:** Revised for review · **Date:** December 2026 · **Owner:** Product
**Scope:** Next ~6–7 months, with a longer-horizon view.

> **Delivery status:** M1 (local-first foundation), M2 (instrument core), M3
> (credible notation), M4 (practice and output) and M5 (selection, AI on a
> selection, reach) are implemented and committed locally. L8 (mobile/touch
> entry), L9 (dark mode) and L10 (MIDI hardware validation) are implemented.
> L10 ships the in-app check and an empty compatibility matrix: no physical
> device result is recorded yet. The capability map is current; the diagnosis
> below records the starting point this plan was written from.

> **Product decisions locked in**
> - **Any musician** is the target: guitarist, bassist, drummer, pianist, wind
>   player, string player, singer, teacher — not a guitarist-only tool.
> - **Local-first** is a product principle, not just a storage choice: no
>   account required, no upload required, offline by default, cloud optional.
> - **Free + BYOK** for AI. No paid tier, billing, or monetization work in this
>   horizon. **Every AI path uses the user's key**; no hosted provider key.
> - **Instrument order:** piano (grand staff) → drums → voice/lyrics → winds,
>   strings, and transposing instruments.
> - **Distribution order:** export a file and send it. **Share links are not in
>   scope** for this horizon.
>
> **Planning assumptions:** 1–3 engineers. Effort: **S** ≤ 3 dev-days ·
> **M** 1–2 weeks · **L** 3–6 weeks · **XL** > 6 weeks.

---

## 0. Executive summary

WebScore already has the hard, differentiated parts: browser-native notation
with tab, 36 sound kits, deep Web MIDI, in-browser audio transcription, and a
disciplined AI notation contract. It is unusually well engineered for a web
notation app.

The next phase should make it **the local-first notation workspace for any
musician**, which means five shifts:

1. **Never lose work, and never require an account.** Autosave, a local score
   library, a native `.webscore` file, and an offline-capable app shell.
2. **Be credible for every instrument family.** Today it is six instruments,
   piano is a single treble staff, drums have nine voices, and there are no
   transposing instruments or voice parts.
3. **Cover notation essentials.** Ties, dynamics, articulations, multiple
   voices, bar operations, pickups, repeats/endings, and segno/coda.
4. **Finish the output loop.** Practice transport, mixes, PDF/SVG/PNG/WAV
   export, and charts (chords, lyrics, rehearsal marks) that any band can read.
5. **Make AI fully BYOK.** Composing, transcribing, and arrangement planning
   all use the user's key. The hosted, unauthenticated `arrange-score` proxy is
   retired, so a free product carries no AI bill.

**Recommended first 30 days:** local autosave + local library, native
`.webscore` save/open, dirty-state guard, Supabase-optional boot, BYOK-only AI,
CI quality gates, part rename/reorder, and first-run instrument selection.

---

## 1. Where the product stands

### 1.1 Positioning

A **browser-first, local-first notation workspace for any musician**: a fast
sketchpad, practice tool, and arrangement workspace — not a MuseScore
replacement and not an engraving house.

The wedge is: **open a tab, pick your instrument, write or play something, hear
it, practice it, and take it away as a file — with no install, no account, and
no upload.** Instrument-aware depth (tab, drums, grand staff, transposition)
plus optional AI is what makes it more than a generic staff editor.

### 1.2 Capability map

| Area | What exists today | Verdict |
| --- | --- | --- |
| Notation entry | Keyboard letter entry, durations, dots, rests, chords, triplets, grace notes, tremolo, written-pitch entry | Strong for simple textures; no tuplets beyond triplets |
| Instrument coverage | 20 instruments in seven families; guitar/bass tab; grand staff; transposing winds/brass; 16 drum voices | Covers every family; sampled kits still only for the original instruments |
| Notation depth | Up to four voices per staff; ties/slurs; dynamics/articulations; repeats/endings; pickup; bar insert/delete/split/join; chord symbols | Everyday notation and charts are covered; no nested repeats or tuplets beyond triplets |
| Sound | 36 kits for the original instruments, per-part kit choice, synth fallback, written dynamics, per-part mixer | Strong; new instruments use the built-in synth until a kit exists |
| Playback | JIT scheduling, playhead, transcription play-along, repeats/jumps, ties, dynamics, loop over a bar or selection, count-in, click, 50–120% speed | Solid practice transport; no live mixer updates or practice history |
| MIDI | Web MIDI in/out, monitoring, step entry, take recording, quantize, latency, pedal/CC bindings, `.mid` I/O, an in-app hardware check with a report | Deep and unusual; the check and matrix exist, but no hardware result is recorded yet |
| Audio import | In-browser Basic Pitch + drum onset detection, optional AI arrangement/notation | Genuinely differentiated; drum detector still reads nine voices |
| AI | BYO-key composition; selection-scoped reharmonize, simplify, continue, fix, countermelody, chord/voicing suggestions, drum variations and lyric stress; preview and cost estimate | Differentiated; still no whole-score expression marks or automatic regeneration |
| Files | Native `.webscore` v4, MusicXML, MIDI, WAV, SVG, PNG, real print pages, chart view | Strong local interchange; no MP3 or downloadable PDF |
| Persistence | Autosave, searchable local library with tags/folders/metadata, recovery, dirty-state guard, optional per-score cloud with versions | Strong local-first; cloud sync is explicit, with conflict choices and offline retry |
| Offline | Installable PWA, cached shell/chunks/fonts, offline editing | Works from a production build; Chromium validated |
| Cloud | Optional Supabase save (Google sign-in), per-score opt-in, version conflicts, history restore, account export/delete | Safe and optional; remote path needs a project to verify |
| Editing | Cursor entry, range selection, shift-click, copy/cut/paste/duplicate across parts, undo/redo with a byte cap, voices, bar operations | Everyday editing is covered; no multi-lane selection |
| Touch and mobile | Collapsible narrow-screen rail, on-screen piano/fretboard/drum pads, tap-to-place, long-press range selection, 44 px targets | Android phone checked; iOS Safari and tablet hardware still to check |
| Appearance | System, Light and Dark themes; the theme follows the device; the score sheet stays paper-white | Complete; no interface language work is planned |
| Accessibility | Skip link, live cursor announcements, text score view, AA contrast test, coarse-pointer targets, focus-trapped dialogs | Audited against the M5 bar; not a formal third-party audit |
| Quality | 306 unit tests in 35 files, 26 Playwright paths, `vp check` and build gates in CI | At the bar the plan set |

### 1.3 What is working well

- **The deterministic notation boundary** around AI is a real safety property.
- **The command registry** (`useCommands.ts`) is excellent architecture: the
  palette, shortcuts, and UI cannot drift.
- **The audio/MIDI engineering** is ahead of most browser notation tools.
- **The writing and comments** explain intent, which makes the codebase
  unusually easy to extend.

### 1.4 Who it serves

"Any musician" is a broad target, so the product should be organized around
**jobs**, not personas:

| Musician | Job to be done | What is still missing |
| --- | --- | --- |
| Guitarist / bassist | Write riffs and songs in tab; hear a band | Tab, tunings, capo, mixer and WAV exist; no chord diagrams or audio import of a guitar-only take |
| Drummer / percussionist | Write grooves and charts; practice to a click | 16 voices and a practice loop/click exist; no swing interpretation or printed drum legend |
| Pianist / keyboardist | Write two-hand music; practice | Grand staff, independent hands and practice speed exist; no automatic hand splitting or fingerings |
| Wind / string player | Write parts and etudes with phrasing | Transposition, slurs/ties, dynamics and articulations exist; no breath/bow marks or mid-piece transposition |
| Singer / songwriter | Lead sheets with chords and lyrics | Chord symbols, lyrics and a lead-sheet/chart view exist; no automatic hyphenation or chord diagrams |
| Teacher / band leader | Make readable charts to print or send | Rehearsal marks, repeats/endings, print pages, selection and local files exist; no extracted parts, multi-lane selection or share links |

The common denominator is **trustworthy local files + instrument-correct
notation + something to listen to or practice with**. That is the roadmap.

---

## 2. Diagnosis: risks and missing capabilities

### 2.1 P0 risks (fix before adding features)

| # | Risk | Why it matters | Evidence | Fix | Effort |
| --- | --- | --- | --- | --- | --- |
| R1 | **Work is lost on tab close/crash** | The core promise of a local-first editor is that it keeps your work. Save is manual and cloud-only. | Score lives only in Pinia; no autosave, no `beforeunload`, `loadScore` replaces silently | Autosave to IndexedDB + recovery prompt + local library + unload guard | M |
| R2 | **No native project file** | Users cannot back up, move, or version a score. MusicXML/MIDI lose kits, graces, triplets, tremolo, drum voices. | `useScoreActions` exports only XML/MIDI; model fields are not round-tripped | `.webscore` JSON with `schemaVersion`, validation, import/export | M |
| R3 | **App cannot boot without Supabase** | Local-first means the editor must work with no account and no backend. Today a missing env var throws at module load. | `lib/supabase.ts` throws; imported by auth/scores/App | Lazy-init or no-op client; cloud UI explains "not configured" | S |
| R4 | **Hosted AI is an open, paid proxy** | Contradicts "free + BYOK": `--no-verify-jwt`, `Access-Control-Allow-Origin: *`, no rate limit, premium model. Anyone can spend your budget. | `supabase/functions/arrange-score/index.ts` | Retire it; move arrangement planning to a client-side BYOK call; delete the deployed function and its docs | S |
| R5 | **Not credible for "any musician"** | Piano has no grand staff, no transposing instruments, drums have 9 voices, no voice/lyrics, only 6 instruments. | `instruments.ts`, `model.ts`, `ScoreCanvas.vue` | Instrument registry + staves/voices model + transposition + expanded kits/voices | L |
| R6 | **No CI quality gates** | Regressions ship silently; the ambitious core has almost no tests. | Workflow builds only; one test file; no e2e | `vp check`, `vp test`, smoke e2e on PR; deploy only `main` | S/M |
| R7 | **Single uncaught error blanks the app** | Any module/runtime failure becomes a white screen with no recovery path. | No global handler/error boundary | Global handler + recovery screen + export-draft fallback | S |
| R8 | **Cloud overwrite / no conflict detection** | Less severe once local-first, but sync must not clobber. | `updateCloudScore` unconditional; no `updated_at` check | Optional sync with optimistic concurrency + conflict prompt | M |
| R9 | **OAuth breaks on GitHub Pages subpaths** | Only matters once cloud is used; still a silent dead end. | `redirectTo: window.location.origin` drops base path | Use `origin + import.meta.env.BASE_URL` | S |
| R10 | **No account/data lifecycle** | If sync is offered, users need export/delete and a privacy page. | No settings for account deletion/export | Data export + delete account + privacy link | S/M |

### 2.2 Missing capabilities by user job

> This section preserves the starting diagnosis the plan was written from. The
> [capability map](#12-capability-map) above is the current product; the gaps
> below are the baseline that M1–M5 closed.

**Job: "Write for my instrument"**
- Only six instruments; no voice/vocals, no ukulele/mandolin/banjo, no cello/
  viola, no brass/woodwind family beyond flute, no organ/synth, no mallet or
  hand percussion.
- Piano is a single treble staff: no grand staff, no independent hands.
- No transposing instruments (Bb trumpet, Eb sax, clarinet) or concert/transposed
  view.
- No per-part clef/transposition control; no range warnings.
- Drums: 9 voices, no rimshot/cross-stick/bell, no alternate kits' voices.
- Guitar/bass: no alternate tunings, capo, 5-string bass, or chord diagrams.
- No bowing/breath/phrasing marks; no multiple voices per staff.

**Job: "Keep it local"**
- No autosave, crash recovery, or unsaved-changes prompt.
- No local score library (recent, rename, duplicate, delete, search).
- No `.webscore` file; no backup/restore; no version history.
- No PWA/offline app shell; samples are cached but the app is not installable.
- Cloud is the only save path and requires Supabase + Google.

**Job: "Edit quickly"**
- No range selection, copy/cut/paste/duplicate.
- No bar insert/delete, split/join, pickup/anacrusis.
- No ties/slurs; no multiple voices; no tuplets other than triplets.
- No dynamics, articulations, or velocity in the model.
- Cannot rename, reorder, duplicate, or change the instrument of a part; no
  mute/solo/volume.
- No zoom, page view, or fit-to-width; the whole score is one continuous SVG.
- Undo does not cover title, composer, tempo, or part metadata.

**Job: "Hear and practice"**
- No play-from-cursor, loop region, count-in, or metronome during playback.
- No speed control (slow practice) independent of the score tempo.
- No mixer (mute/solo/volume) or master volume.
- No audio export (WAV/MP3) or per-part stems.

**Job: "Print, export, and hand it over"**
- No PDF/SVG/PNG export; print has no layout controls (page size, margins,
  systems/page, page numbers, title block on every page).
- No chord chart or lead-sheet view; chords can be *named* live but not written.
- No lyrics, repeats/endings, segno/coda, or rehearsal marks.
- No native file to attach to an email or hand to a bandmate.
- No share links — deliberately deferred in favour of file export.

**Job: "Get help from AI"**
- AI writes a whole new score or rewrites a whole part; no selection-scoped
  editing, preview/diff, regenerate, or cost estimate.
- No "continue this phrase", "reharmonize these bars", "write a countermelody",
  "simplify this rhythm", "add dynamics", or "fix this transcription".
- No prompt history/favorites; no model choice; no retry policy.
- BYO key is stored in `localStorage` (documented), but no session-only option.
- The hosted arranger is the one AI path that costs the project money.

**Job: "Use it anywhere"**
- No PWA/offline; no install prompt.
- No touch note entry or on-screen piano/fretboard; keyboard-only in practice.
- No mobile layout beyond a top rail.
- Dark mode and language stores exist but are unused (`app-config.ts`).
- No in-app help/docs/tour; the command palette is powerful but undiscoverable.

**Job: "Trust the product"**
- No analytics or error reporting; roadmap decisions are anecdotal.
- No e2e tests for critical paths (type → undo → save → import → export).
- No real-hardware validation for MIDI (the README admits this).
- No accessibility audit.

---

## 3. Strategy: five bets

### Bet 1 — "Local-first, no lock-in" (trust)
**Outcome:** The editor works with no account, no network, and no backend; work
survives crashes; the native file is the source of truth; cloud is optional sync.
**Why now:** This is the product principle and the biggest current risk.

### Bet 2 — "Correct for my instrument" (breadth)
**Outcome:** A musician of any common family can open the app, pick their
instrument, and get the right clef, range, transposition, staff layout, and
entry model — starting with piano grand staff, drum voices, and a voice part.
**Why now:** "Any musician" fails today on piano alone. Piano → drums → voice is
the order; winds, strings, and transposition follow.

### Bet 3 — "Notation essentials" (credibility)
**Outcome:** Ties, slurs, dynamics, articulations, voices, bar operations,
pickups, repeats/endings, and segno/coda work — the things every musician
expects before trusting the app with real music.

### Bet 4 — "Listen, practice, and take it away" (value)
**Outcome:** Loop, slow down, count in, mix, then export a PDF, SVG/PNG, WAV, or
`.webscore` file and send it. File export is the distribution path; share links
are out of scope.

### Bet 5 — "BYOK AI as an editor" (differentiation, zero server cost)
**Outcome:** AI composes, transcribes, and plans arrangements with the user's
key, and later edits a selection with preview and one-step undo. No hosted
provider key and no unauthenticated proxy.

**Explicit non-goals:** paid tier/billing, share links, real-time collaboration,
a plugin marketplace, a native mobile app, full engraving parity, and a public
social gallery. Revisit after retention and instrument-breadth data.

---

## 4. Roadmap

### 4.1 Now — Local-first foundation (0–6 weeks)

**Theme:** Make the product safe, offline-capable, and honest for any musician.

| ID | Initiative | Outcome / acceptance criteria | Effort |
| --- | --- | --- | --- |
| N1 | **Autosave + crash recovery** | Score persisted locally within ~2s; on reload, restore the draft with a clear prompt; no prompt after a clean close. | M |
| N2 | **Local score library** | Recent/autosaved scores listed locally; open, rename, duplicate, delete; works with no account. | M |
| N3 | **Native `.webscore` file** | Export/import JSON with `schemaVersion`; round-trips kits, triplets, graces, tremolo, drum voices; invalid files rejected with a readable error. | M |
| N4 | **Dirty state + unload guard** | Header shows Saved / Unsaved / Saving; `beforeunload` warns only when dirty; opening another score or example warns when dirty. | S |
| N5 | **Supabase-optional boot** | App boots and all local features work with env vars absent; cloud actions explain that sync is not configured. | S |
| N6 | **BYOK-only AI** | Move arrangement planning into the browser with the user's key; delete `arrange-score` and its deploy docs; remove the unauthenticated paid proxy; add a session-only key option. | S |
| N7 | **First-run instrument selection** | On first use, choose from instrument families; new score uses the right clef/range/tuning; remembered locally; skip for returning users. | S/M |
| N8 | **Part management v1** | Rename (double-click), reorder (drag/keys), duplicate, change instrument with range warning; all undoable. | M |
| N9 | **Undo coverage** | Title, composer, tempo, part name, and kit changes are undoable; undo/redo labels say what will change. | S |
| N10 | **CI gates + smoke tests** | PR runs `vp check`, `vp test`, and a Playwright smoke (type notes, undo, export, import); deploy only from `main`. | M |
| N11 | **Error boundary** | One uncaught error shows a recovery screen with "Export draft" and "Reload"; no white screen. | S |
| N12 | **Quick output wins** | SVG/PNG export (the renderer already produces SVG); "Download PDF" via print with instructions. | S |
| N13 | **Docs split** | `README` stays the essay; add `docs/user-guide.md`, `docs/architecture.md`, `CONTRIBUTING.md`. | S |

**Exit criteria for Now:**
- A crash/reload restores work in ≥ 99% of manual tests.
- A score exports and re-imports with zero data loss.
- The app boots and edits with no Supabase configured and offline (after load).
- CI blocks a PR that fails lint, types, or the smoke test.
- No unauthenticated, unbounded AI endpoint is deployed.

---

### 4.2 Next — Instrument breadth & notation essentials (6–18 weeks)

**Theme:** Make the editor credible for piano, drums, and voice first; then add
winds, strings, and transposition — plus the notation every musician expects.

#### 4.2.1 Instrument model (priority order)

| ID | Initiative | Outcome / acceptance criteria | Effort |
| --- | --- | --- | --- |
| X1 | **Instrument registry foundation** | Instrument definitions carry clef(s), range, transposition, default kit, and entry model; the first-run picker and Add menu read from one registry. | M |
| X2 | **Piano grand staff** | Piano/keyboard parts render treble + bass staves with independent hands; the model supports more than one staff per part; `.webscore` migration. | L |
| X3 | **Drum notation v2** | Expand from 9 to a fuller kit (rimshot, cross-stick, bell, ride/crash variants); per-kit voice mapping; drum legend and entry map. | M |
| X4 | **Voice/lyrics part** | A vocal part with lyrics, melisma, and verse lines; no instrument required; renders and exports. | L |
| X5 | **Fretted depth** | Alternate tunings, capo, 5-string bass, per-string tuning; keep tab and notation in sync. | M |
| X6 | **Winds, strings & transposing instruments** | Per-part written vs sounding pitch; concert/transposed view; cello/viola/brass/woodwind/organ/synth/mallet entries; correct MusicXML/MIDI output; range warnings. | L |

#### 4.2.2 Notation essentials

| ID | Initiative | Outcome / acceptance criteria | Effort |
| --- | --- | --- | --- |
| X7 | **Ties & slurs** | Tie across barlines; slur phrasing; render; merge for playback/MIDI; MusicXML `<tie>/<slur>`; edit/untie. | L |
| X8 | **Dynamics & articulations** | Velocity + staccato/accent/tenuto/marcato in the model; render; affect playback and MIDI velocity; export. | L |
| X9 | **Bar operations** | Insert/delete bars at cursor across all parts; split/join; pickup/anacrusis; bar numbers; MusicXML round-trip. | M |
| X10 | **Repeats, endings, segno/coda** | Repeat barlines, 1st/2nd endings, D.S./D.C., coda; playback honors them; MusicXML export. | M/L |
| X11 | **Rehearsal marks & form** | Rehearsal letters, section labels, tempo/text directions; useful for bands and teachers. | M |
| X12 | **Multiple voices per staff** | Two or more independent rhythmic voices on one staff; stem direction, rests, collision handling; MusicXML export. | L |

#### 4.2.3 Practice, output, and platform

| ID | Initiative | Outcome / acceptance criteria | Effort |
| --- | --- | --- | --- |
| X13 | **Practice transport** | Play from cursor, loop a bar/selection, count-in, metronome during playback, speed 50–120% without changing notation. | M |
| X14 | **Mixer** | Mute/solo/volume per part and master; persists appropriately; no effect on notation. | M |
| X15 | **Charts** | Chord symbols (text or played), lyrics, lead-sheet/chord-chart view; transposes with key; MusicXML export. | L |
| X16 | **Audio export** | Render to WAV offline (kits included); progress + cancel; per-part stems optional. | L |
| X17 | **Print/PDF layout** | Page size, margins, systems/page, title block, page numbers, no clipped staves. | M |
| X18 | **PWA/offline** | Installable app shell; offline editing; cached samples; sync-on-reconnect for optional cloud. | M |
| X19 | **Local library v2** | Search, sort, tags/folders, metadata (instruments, tempo, key), duplicate, recent files. | M |
| X20 | **Template gallery** | Lead sheet, chord chart, band score, drum groove, piano grand staff, string quartet, wind etude, blank; first-run chooser. | S/M |

**Exit criteria for Next:**
- A pianist can write a two-hand grand-staff piece; a drummer can write a full
  groove; a singer can write a vocal line with lyrics; a transposing wind player
  sees the right written pitch.
- Ties, dynamics, voices, repeats, and bar operations survive MusicXML
  round-trip.
- A 3-minute, 6-part score exports to WAV in under 2 minutes on a mid-range
  laptop, with no missing samples.
- The app installs as a PWA and edits offline.

---

### 4.3 Later — Editing, AI, and reach (18–30 weeks)

**Theme:** Reduce friction, make AI collaborative, and broaden access.

| ID | Initiative | Outcome | Effort |
| --- | --- | --- | --- |
| L1 | **Selection model v2** | Range selection, shift-click, copy/cut/paste/duplicate across parts, paste at cursor, one-step undo. | L |
| L2 | **AI on a selection** | "Reharmonize bars 9–16", "write a countermelody", "simplify this rhythm", "continue this phrase", "fix this transcription"; preview/diff; accept/reject; cost estimate; one-step undo. | L |
| L3 | **Assistive AI** | Chord suggestions, voicing options, part doubling, drum groove variants, lyric stress hints. | M |
| L4 | **Optional cloud sync v2** | Explicit opt-in per score; conflict detection; versions/restore; account export/delete. | M |
| L5 | **Onboarding & in-app help** | 60-second tour, sample project, contextual tips, searchable help; measure activation. | M |
| L6 | **Opt-in analytics + error reporting** | Privacy-respecting funnel events; error capture; dashboards for activation/retention/export. | M |
| L7 | **Accessibility audit** | WCAG 2.2 AA: keyboard paths, focus order, contrast, touch targets, screen-reader score navigation. | M |
| L8 | **Mobile/touch entry** | **Delivered:** collapsible narrow-screen rail; on-screen piano, fretboard and drum pads; tap-to-place; long-press range selection; 44 px targets. | L |
| L9 | **Dark mode / i18n** | **Delivered:** System, Light and Dark themes that follow the device; the dead language placeholder is removed. No interface translation is planned. | S/M |
| L10 | **MIDI hardware validation** | **Delivered:** in-app check for ports, notes, pedal, pitch bend, hot-plug and timing; downloadable report; published test matrix. The matrix has no real result yet. | M |
| L11 | **Performance budget** | 96-bar × 6-part score renders < 100ms; incremental rendering or virtualization; undo memory cap. | M |

### 4.4 Not now (parking lot)

- Paid tier, billing, entitlements, and conversion work (explicitly deferred).
- Share links, embeds, and duplicate-to-account (export a file instead).
- Real-time collaboration / CRDT multi-user editing.
- Public community gallery, likes, follows, marketplace.
- Native iOS/Android app (PWA first).
- Full engraving parity: beaming rules, collision avoidance, extracted parts,
  custom fonts, complex tuplets, figured bass, microtones.
- Teacher dashboards, lesson platform, video.

---

## 5. Release plan & exit criteria

| Milestone | Contents | Target | Exit criteria |
| --- | --- | --- | --- |
| **M1 — Local-first trust** | N1–N7, N9, N11 | Week 6 | Autosave/recovery, local library, `.webscore` file, no-account boot, BYOK-only AI |
| **M2 — Instrument core** | N8, N10, N12, X1–X5 | Week 12 | Instrument picker; piano grand staff; drum/voice/tab depth |
| **M3 — Credible notation** | X6–X12, X17, X20 | Week 18 | Ties, dynamics, voices, bar ops, repeats; winds/strings and transposition; print layout; templates |
| **M4 — Practice & output** | X13–X16, X18–X19 | Week 23 | **Delivered:** bar loop, 50–120% speed, count-in and click; per-part/master mixer; chord symbols and lead-sheet/chord-chart view; offline WAV mix or stems; installable PWA with offline shell; searchable, sortable local library with tags, folders and metadata |
| **M5 — Friction & reach** | L1–L4, L5–L7, L11 | Week 30 | **Delivered:** range selection and clipboard across parts; AI on a selection with preview/diff and cost; assistive chord/voicing/doubling/groove/lyric tasks; per-score opt-in cloud with conflicts and versions; tour, sample and searchable help; opt-in local diagnostics; accessibility pass; windowed rendering and an undo byte cap |

**Post-M5:** L8 (touch and mobile entry), L9 (themes) and L10 (MIDI validation)
are delivered. L10 still needs real hardware results before its matrix can be
called tested.

Do not start M2 until M1 exit criteria are met. Instrument breadth on an editor
that can lose work would amplify the damage.

Targets assume two engineers working in parallel and are directional; re-estimate
after M1. A solo developer should expect roughly double.

---

## 6. Measurement plan

**North star:** weekly active *finishers* — users who write ≥ 8 bars and either
save locally, export, or print in the same week.

**Local-first / trust:**
- Draft recovery success rate (target ≥ 99%).
- Crash-free sessions (target ≥ 99.5%).
- Local save failures per 1,000 saves (target < 1).
- Offline sessions and PWA installs.
- p95 time-to-first-note (< 1s after load).
- p95 render for a 96-bar, 6-part score (< 100ms).

**Breadth:**
- Active instrument families per week (guitar, bass, piano, drums, voice,
  winds, strings, percussion).
- Share of scores using > 1 family.
- Feature usage by family: tab, grand staff, drum notation, transposition,
  lyrics.

**Activation funnel (first session):**
1. App loads → 2. instrument chosen → 3. first note (< 60s) → 4. first playback
   (< 3 min) → 5. first local save/export (< 10 min).

**Value:**
- D1 / D7 / D30 retention.
- Scores per active user per month.
- Export/print rate per saved score (target ≥ 25%).
- Practice loop/slow-down usage.
- Transcription completion and AI accept rate.

**Business:** none in this horizon. Revisit only if a paid tier is planned.

Instrumentation must be **opt-in**, minimal, and documented.

---

## 7. Quality & engineering hygiene

- **Test pyramid:** unit tests for `model`, `musicxml`, `smf`, `ai-notation`,
  `ai-selection`, `arrange`, `chords`, `practice`, `mix`, `audio-export`,
  `selection`, `history`, `cloud-sync`, `diagnostics`, `score-text` and
  `contrast`; store tests for undo/save/import/selection/doubling; Playwright
  e2e for "type → play → undo → export → import → save/open", WAV,
  practice/mix, charts, library, the manifest, selection/clipboard, AI preview,
  help/tour, keyboard focus, diagnostics and the long-score budget.
- **CI:** `vp check` + `vp test` on every PR; smoke e2e; build on PR; deploy
  only from `main`; keep artifacts for debugging.
- **Error handling:** global handler, error boundary, actionable toasts,
  breadcrumb logging (no score contents).
- **Schema discipline:** `.webscore` `schemaVersion` + migrations; MusicXML/SMF
  round-trip fixtures; import validation.
- **Performance:** benchmark long scores; cap undo memory; incremental render.
- **Security:** RLS stays; remove the open AI proxy; audit CORS; rotate the
  Google client secret if it was ever committed.
- **Docs:** user guide, architecture, contributing, privacy, changelog.

---

## 8. Risks & dependencies

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Grand staff / multi-voice is a model change | Delays instrument breadth | Design the `staves`/`voices` model first; migrate `.webscore` with `schemaVersion` |
| Instrument registry scope explodes | Never ships | Sequence deliberately: piano → drums → voice → winds/strings/transposition; add per family |
| IndexedDB quota | Autosave fails silently on huge scores | Compress; store metadata separately; warn and offer export |
| Undo whole-score snapshots | Memory spikes | Cap by bytes, not count; structural patches later |
| Full render on every change | Lag on long scores | Zoom/virtualization; incremental render; perf budget |
| BYOK friction | Users bounce from AI | Make AI optional; clear "add a key" flow; no AI in the critical path |
| Browser support (Web MIDI, Basic Pitch) | Safari/Firefox gaps | Capability messaging; graceful fallback; test matrix |
| Scope creep toward engraving | Never ships | Non-goals list; local-first + instrument breadth wedge |
| Solo-maintainer bus factor | Stalls | Docs, tests, CI, small modules |

---

## 9. Decisions: resolved and remaining

**Resolved**
- **Target:** any musician, organized around instrument families.
- **Instrument order:** piano (grand staff) → drums → voice/lyrics → winds,
  strings, transposition.
- **Storage:** local-first; cloud sync is optional and later.
- **AI:** BYOK everywhere; retire the hosted `arrange-score` function; no
  hosted provider key.
- **Distribution:** export a file and send it; no share links in this horizon.
- **Monetization:** none planned for now.
- **Print/PDF bar:** bandmate-ready, not publication engraving. M3 lays the
  score onto pages with a title block, page numbers, margins and systems per
  page; it does not re-engrave or reflow the music for paper.
- **Cloud sync:** the optional Supabase path is kept, but sync is explicit per
  score. A save carries the version it last saw; a mismatch is a conflict with
  overwrite/open/copy choices, not a silent overwrite. Local autosave and
  `.webscore` remain the primary store. There is still no automatic background
  sync.
- **Practice loop:** the selected written bars, or a bar range set in the rail.
  It follows performance order, so repeats are looped as heard.
- **Selection:** a range lives in one staff and voice. Shift-click and
  shift-arrow extend it; copy, cut, paste, duplicate and AI editing cross parts
  through the clipboard. A multi-lane piano selection is not claimed.
- **AI on a selection:** the request carries the selected bars and one bar
  either side, not the file. A reply is fitted to the selection's bar count,
  and accepting is one undo step. A rough token/USD estimate is shown; it is
  not a bill.
- **Diagnostics:** usage events are opt-in and local. No analytics endpoint
  ships. Error details are local, redacted and available in an export; a build
  may name an endpoint, and the person still chooses to send.
- **Accessibility:** the M5 audit is practical rather than a formal third-party
  certification: keyboard paths, focus order, a text score view, contrast tests
  and coarse-pointer targets.
- **Mixer persistence:** mute, solo and levels live in the score so a
  `.webscore` file carries its balance; notation, print and MusicXML ignore
  them.
- **WAV:** offline render of the same performance path, one mix or one stem per
  part. A sampled kit that cannot load falls back to the synth; no MP3 in this
  horizon.
- **Charts:** chord symbols are text stored at concert pitch and drawn in the
  part's written key. The chart view is a screen lead sheet/chord chart; it
  does not replace the engraved score or print a separate chart.
- **PWA:** a production-only service worker caches the shell, chunks and fonts.
  Validated in Chromium; Firefox/Safari are not guaranteed.

**Still open**
1. **Remote analytics:** local opt-in diagnostics are implemented, but there is
   no hosted dashboard. Is a maintained, privacy-respecting endpoint wanted, or
   should exported bundles remain the only path?
2. **Real-device pass:** the touch paths pass on an Android phone, and that
   pass fixed a redraw that reset the score scroll and footer crowding at
   360 px. iOS Safari, a tablet, an installed-PWA launch and audible audition
   remain, as do the first real MIDI rows in the compatibility matrix.

---

## Appendix A — Quick wins (< 2 days each)

- Add `beforeunload` guard + dirty dot in the masthead.
- Fix OAuth redirect to respect `BASE_URL` (once cloud is used).
- Guard Supabase init; show "cloud not configured" instead of crashing.
- Add local autosave (start with IndexedDB) + recovery prompt.
- Add part rename (double-click) and part reorder.
- Add "Play from cursor" and a bar loop.
- Add zoom / fit-to-width.
- Add SVG export (the renderer already produces SVG) and "Download PNG".
- Add `vp check` + `vp test` to CI.
- Add a global error handler + recovery toast.
- Delete `arrange-score` and its deploy docs; move arrangement planning to BYOK.
- Add session-only AI key option.
- ~~Remove or wire up `app-config.ts` (dark mode/language).~~ Done: themes
  are wired, and the unused language placeholder is removed.
- Add `.webscore` JSON export (start with export only).
- Split README into essay + user guide + architecture.

## Appendix B — Feature gap inventory (condensed)

| Category | Missing |
| --- | --- |
| Persistence | Autosave, recovery, local library, native project file, versions, backup |
| Instrument model | Piano grand staff, voice/lyrics, drum voices, winds/strings, transposition, organ/synth, percussion, alternate tunings |
| Notation | Ties/slurs, voices, tuplets, dynamics, articulations, repeats/endings, segno/coda, pickup, bar ops, rehearsal marks |
| Songwriting | Chord symbols, lyrics, lead sheet, chord chart, templates |
| Editing | Range selection, clipboard, bar ops, zoom, part rename/reorder/duplicate |
| Playback | Loop, play-from-cursor, count-in, metronome, speed, mixer, audio export |
| Sharing | Deferred: export a file instead of a view link |
| Export | PDF, SVG, PNG, WAV/MP3, stems, native JSON |
| AI | Selection-scoped editing, preview/diff, regenerate, cost estimate, prompt library; all paths BYOK |
| Platform | PWA/offline, mobile/touch entry, dark mode, i18n |
| Growth | Onboarding, in-app help, analytics, error reporting, accessibility audit |
| Operations | CI tests, e2e, hardware validation, performance budget, incident playbook |
