# WebScore architecture

WebScore is a browser-native notation and tab editor with local-first
persistence, optional cloud storage, and AI features that run on the user's own
key. This document explains how the pieces fit and why the boundaries are where
they are. The [user guide](user-guide.md) describes what the app does; this is
the map for changing it.

## Stack

| Layer | Choice | Notes |
| --- | --- | --- |
| UI | Vue 3 `<script setup>` SFCs | Pinia for state, no router |
| Build and tooling | Vite+ (`vp`) | Wraps Vite, Rolldown, Vitest, Oxlint, Oxfmt |
| Notation | VexFlow 5 | SVG renderer, systems built by hand |
| Styling | Tailwind CSS 4 | Plus `reka-ui` primitives and `lucide-vue-next` icons |
| Sound | Web Audio + `smplr` | Built-in synth and sampled kits |
| MIDI | Web MIDI API | Chromium-only in practice |
| Audio transcription | Basic Pitch + TensorFlow.js | Loaded lazily, runs locally |
| AI | Anthropic SDK | Called directly from the page with a user key |
| Optional cloud | Supabase | Auth, Postgres row per score, RLS |
| Tests | Vitest (via Vite+) and Playwright | Unit tests colocated in `src`; two smoke paths |

## Commands

The project declares Bun in `devEngines`; Vite+ resolves the runtime and package
manager. CI uses `voidzero-dev/setup-vp` to provide the pinned Vite+ and the
declared runtime, then runs `vp install` as its own step.

| Command | What it does |
| --- | --- |
| `vp install` | Install dependencies |
| `vp dev` | Development server |
| `vp check` | Format check, lint and type check |
| `vp check --fix` | Apply formatting and safe lint fixes |
| `vp test run` | One-shot unit tests (`vp run test` runs the package script) |
| `vp run build` | `vue-tsc -b` then `vp build`; the gated build CI and deploy use |
| `vp run test:e2e` | Playwright smoke test; starts its own dev server on port 4173 |
| `vp preview` | Preview a production build |

`vp build` on its own is the Vite+ production build. The project's `build`
script adds the TypeScript project build, which is why CI uses `vp run build`.
Markdown is intentionally excluded from the formatter, so documentation changes
do not affect `vp check`.

## Directory map

```
src/
  main.ts                 Boot, global error handlers, recovery mount/fallback
  App.vue                 Shell: masthead, rail, score, overlays, autosave, keys
  components/
    editor/               Score canvas and editor dialogs/rail
    auth/                 Google sign-in and profile controls
    ui/                   Small shared primitives (dialog shell, button, keys)
  composables/
    useCommands.ts        The command registry and shared duration/time tables
    useEditorKeys.ts      Global keyboard layer
    useAutosave.ts        Debounced persistence, clean-close and recovery
    useScoreActions.ts    File-level actions (new, import, export, print)
  core/
    model.ts              Score/Part/Staff/ScoreEvent, PPQ, tick helpers
    instruments.ts        Instrument registry, clefs, families, drum voices
    migrate.ts            Normalizes older scores and builds/aligns staves
    pitch.ts              Pitch names, spelling, letter entry, fret placement
    musicxml.ts           MusicXML export/import, staff lanes, lyrics, drums
    smf.ts                Standard MIDI File read/write
    webscore.ts           Native JSON file, schema version and validation
    playback.ts           Web Audio transport and built-in synth
    kits.ts               Kit data (no audio engine)
    soundbank.ts          Sampled kit loading/caching and fallback
    audio.ts              Audio decode for transcription
    transcribe.ts         Basic Pitch note detection
    drums.ts              Drum onset detection and timbre classification
    arrange.ts            Deterministic analysis, quantization and arrangement
    chords.ts             Chord naming for held MIDI notes
    ai-notation.ts        Compact notation parser; owns every AI-written tick
    examples.ts           Built-in example scores
  lib/
    local-store.ts        IndexedDB score records
    export-image.ts       SVG and PNG export
    supabase.ts           Optional Supabase client and auth helpers
    scores.ts             Cloud score CRUD
    fatal.ts              Fatal-error store
    ai-score.ts           Shared AI request/schema/response handling
    ai-compose.ts         Prompt-to-score path
    ai-arrange.ts         Transcription arrangement-plan path
    ai-transcribe.ts      Detected-notes-to-notation path
  stores/
    score.ts              Score, cursor, history, local/cloud identity, playback
    settings.ts           Default instrument, rail width, kit defaults
    ui.ts                 Overlay, keyboard map, announcements, focus requests
    midi.ts               MIDI devices, takes, routing, monitoring
    auth.ts               Optional Supabase session
    ai-key.ts             BYOK key and endpoint storage
    app-config.ts         An unused placeholder for theme/language
  styles/global.css       Theme tokens and print rules
e2e/                      Playwright smoke spec and fixtures
supabase/migrations/      SQL migrations (one `scores` table today)
```

## Score model

Time is measured in ticks at **480 PPQ** (`model.ts`). Nothing stores an
absolute tick: each staff is a flat list of events, and an event's start is the
sum of the durations before it within that staff. That keeps the file small and
the model easy to edit, at the cost of not being able to represent ties or
overlapping voices.

```ts
Score {
  title, composer, tempo, timeSig, keyFifths, parts
}
Part {
  id, instrumentId, name, kitId?, staves, tuning?, capo?
}
Staff {
  id, clef, events
}
ScoreEvent {
  id, duration, dotted, rest, notes,
  triplet?, graceNotes?, tremolo?, lyrics?
}
NotePitch {
  midi, string?, fret?, drum?
}
Lyric {
  text, verse, melisma?
}
```

- `duration` is `w | h | q | 8 | 16 | 32`; a dot multiplies it by 1.5 and a
  triplet by 2/3.
- `notes` is empty for a rest. Multiple notes are a chord, not independent
  voices.
- `Part.staves` holds at least one `Staff`. Each staff names its own `clef`
  (`treble | bass | percussion`) and has its own event timeline. Most
  instruments have one staff; piano has treble and bass, and the hands are
  genuinely independent — a whole note in one can sit against four quarters in
  the other. `partEvents(part)` flattens the staves only for counting, "is the
  score empty" and similar whole-part questions; nothing musical is stored as
  one flat list.
- `string` and `fret` are tab positions for fretted instruments. `tuning` is
  the sounding MIDI of each open string, string 1 (highest) first, overriding
  the instrument's factory tuning. `capo` is a fret 0–12: a string sounds
  `tuning + capo`, and a written fret is counted from the capo. Changing either
  re-fingers existing notes to keep their sounding pitch. A tuning on a
  non-fretted instrument is meaningless and is dropped by the file reader.
- `drum` names one of sixteen kit voices; a drum note's `midi` is its GM
  percussion key. `lyrics` holds one `Lyric` per verse on the event: `text`,
  a 1-based `verse`, and `melisma` when the syllable is held through following
  notes. Storing the syllable on the note is what keeps words and pitches from
  drifting apart under an edit.
- `kitId` is optional so older scores and built-in-synth parts fall back
  cleanly.
- `keyFifths` is the circle-of-fifths position; the model accepts -7..7, while
  the editor's picker offers nine keys from A♭ to E major. Time signatures in
  the picker are the five listed in `useCommands.ts`; the file validator is
  broader so imported files are not rejected unnecessarily.
- There are still no ties/slurs, no dynamics or articulations, no transposition
  field and no way to write two independent voices on one staff. A part's
  `displayTranspose` is a rendering fact, not an instrument transposition: the
  fretted instruments are shown an octave above their sounding pitch, and
  nothing is written transposed.
- A fretted part's tab belongs to staff 0 in the renderer and export; a
  grand-staff part is simply two staves with no tab.

Measures are a rendering/layout concept, not stored state. `sliceMeasures()`
fills measures greedily from one staff's event list; an event that straddles a
barline stays in the measure where it starts.

## Cursor

`stores/score.ts` holds one cursor:

```ts
{ partIndex, staffIndex, eventIndex }
```

`eventIndex` is local to the selected staff and may equal that staff's event
count, which is the append position. `currentPart` and `currentStaff` are
getters over these three numbers, so every edit reads the hand it is actually
writing.

- `setCursor(partIndex, eventIndex, staffIndex?)` keeps the current hand when
  moving within the same part and starts on staff 0 when moving to another
  part. That is why the optional third argument exists: most callers think in
  terms of a part, and only the staff controls and click handler name a hand.
- `setStaff()` changes the hand and clamps `eventIndex` to that staff's length.
  `moveCursor()`, Home/End and bar jumps stay on the current staff. `stepPart()`
  opens another part on its upper staff.
- Clicking a measure or event sets `partIndex`, `staffIndex` and `eventIndex`
  from the hit box under the pointer, so clicking the bass staff also selects
  the left hand.
- `Alt+Shift+↑/↓` runs the registry's `staff-upper` / `staff-lower` commands.
  Those commands exist only when the part has more than one staff and are
  disabled at the end they would not move to.
- `clampCursor()` runs after structural edits and instrument changes, because a
  part can lose a staff or a staff can lose events.

The part-row `Alt+↑/↓` is the deliberate exception in the keyboard layer: the
row handles it and stops propagation so the global arrow handler does not
transpose the note. See [the command registry](#the-command-registry).

## Instruments and the registry

`core/instruments.ts` is the one source for what an instrument is.
`InstrumentDef` carries:

| Field | Meaning |
| --- | --- |
| `id`, `name`, `family` | Identity and the first-run grouping: fretted, keys, percussion, vocal, melodic |
| `clefs` | One clef per staff a new part starts with; `clef` is always `clefs[0]` |
| `entryModel` | `letter`, `tab`, `drums` or `lyrics`; what the keyboard and rail offer |
| `strings` | Factory tuning as sounding MIDI, string 1 first; its presence is also what makes a part fretted and gives it a tab stave |
| `displayTranspose` | Semitones added when drawing the staff and writing MusicXML pitch; the fretted instruments are written an octave up |
| `playback`, `midiProgram`, `defaultMidi`, `range` | Voice kind, General MIDI program, first-note register and playable range |

There are nine instruments: guitar, bass, 5-string bass, ukulele, piano, voice,
violin, flute and drums. Piano is the only one with more than one clef, which
is what makes it a grand staff. `stavesForInstrument()` creates the staves for
a new part; `stavesForPart()` reconciles them when the instrument changes,
keeping a lower staff that has music and dropping only an empty extra one.

`DRUMS` holds sixteen voices, each with a General MIDI number, a staff key and
an optional cross notehead, and a keyboard shortcut. Several voices share a
staff position (snare, cross-stick and rimshot; hi-hat and open hat; the crash,
ride and China pairs), but the stored `drum` key and GM number keep them
distinct for playback, MIDI and MusicXML. Drum kits may map only some voices:
`KitDef.drumVoices` is partial, and `soundbank.play()` returns false for a
voice the kit does not have, which is the player's cue to use the built-in
synth instead of silence. `DEVICE_NOTE_ALIASES` folds extra pads from a larger
electronic kit onto the voice they are notated as.

## The command registry

`composables/useCommands.ts` builds one `Command[]` from the current store state.
A command has:

- `id` — stable identity, used by the keyboard layer and tests.
- `title` — active voice, naming what happens.
- `hint`, `keywords`, `primary` — palette search and presentation.
- `section` — Transport, Input, Write, Move, Parts, Score, File, AI, Settings,
  Help.
- `keys` — display tokens such as `["Ctrl", "S"]` or `["Alt", "↑"]`.
- `disabled` — availability, recomputed as state changes.
- `run()` — the action.

The palette, masthead, rail and keyboard map read the same registry where they
can. `DURATION_NAMES` and `TIME_SIGS` are exported from this module so the rail
and keyboard map do not invent a second list. Adding a command here makes it
searchable immediately.

The keyboard layer (`useEditorKeys.ts`) is deliberately not a second registry.
For a named command it finds the registry entry and calls `run`, so a palette
action and its shortcut cannot diverge. There are three kinds of exception:

1. **Context-sensitive writing.** Letter, digit, drum and tab entry call store
   actions directly because what a key means depends on the selected
   instrument. A registry entry could not know that a digit is a fret on guitar
   and a duration on piano.
2. **Cursor/selection movement.** Left/right and some arrow handling call the
   store directly; the registry still lists the named Move commands for the
   palette.
3. **Part-row `Alt+↑/↓`.** The focused part row handles this itself and stops
   propagation, because the window-level arrow handler would otherwise treat
   the same keys as transpose. The registry's `move-part-up/down` entries are
   the palette path, not a global shortcut.

Dialogs suppress editor shortcuts while open. When no dialog is open,
`Ctrl/Cmd+K`, `Ctrl/Cmd+S` and `Ctrl/Cmd+,` are handled before the form-field
guard, so they still work while a text field has focus; the editor's letter,
digit and arrow keys do not. In a text field, `Escape` leaves the field and
returns focus to the score.

When adding a command, put the action in the registry first. Only add a keyboard
branch if the command needs a direct key, and make it call the registry entry
rather than duplicating the action. Update the user guide and, if the command
is user-facing enough, the keyboard map.

## Rendering

`components/editor/ScoreCanvas.vue` draws the whole score with VexFlow into one
SVG. It does not use VexFlow's formatter for system layout; it builds systems
itself so the score can wrap to the container and carry a tab stave under each
fretted part.

The pipeline:

1. Slice every staff of every part into measures with `sliceMeasures()`,
   keeping event indices local to that staff. Pad every staff to the longest
   staff plus one empty measure, which is the click target for appending and
   what keeps measures aligned across a grand staff.
2. Choose measures per system from the available width
   (`floor(usableWidth / 300)`, at least one).
3. For each system and part, draw each staff with its own clef, key signature
   on the first measure of each system, time signature on the first measure of
   the score, and the part name on the first system. A fretted part's upper
   staff (staff 0) also gets a linked `TabStave` underneath, with its line count
   taken from the part's tuning. A grand-staff part is two ordinary staves
   stacked.
4. Build `StaveNote`s: accidentals from `midiToVexKey`, dots, tremolo, grace
   notes, drum noteheads (crosses for cymbals), and chords as multiple keys.
   Selected events are styled in rubric red.
5. Build tuplet brackets for runs of triplet events that add up to whole beats,
   generate beams, and format each measure with the notation voice and, on a
   fretted upper staff, the tab voice. An empty measure draws a whole-measure
   rest. Lyrics are drawn under the staff after formatting: verse 1 nearest the
   stave, later verses stacked below, with a short extender for a melisma.
6. Record hit boxes for every event and measure (carrying `partIndex` and
   `staffIndex`), a tick-to-x span for the playhead, and the caret position.
   The caret and playhead are HTML overlays, not part of the SVG, so they never
   appear in print. The playhead spans the whole system's height.
7. Draw a brace across a grand-staff part's own staves, then a system-wide left
   `StaveConnector` joining every staff on the system.

A deep watcher on the score and cursor queues one render per animation frame;
a `ResizeObserver` re-renders when the container width changes. There is no
incremental rendering, zoom or virtualization yet, so a very long score pays
for a full redraw on every edit.

`ScoreCanvas` is also the click target: it finds the measure under the pointer,
then the nearest event box in that part and staff, and sets the cursor.
Clicking past the last note in a measure selects the append position.

### Print and image export

`App.vue` wraps the score in a `.print-area`, with a print-only title/composer
block. `global.css` hides everything outside that area, removes the sheet's
border/shadow, and turns rubric red back to ink. There are no page-layout
controls; the browser paginates the SVG.

`lib/export-image.ts` clones the rendered SVG, resizes it to its natural
on-screen size, paints a white background, replaces selection red with ink, and
either writes the SVG or draws it into a canvas for a 2× PNG. The PNG embeds
the Bravura/Bravura Text fonts as data URLs so it renders without the page's
fonts; a failed font fetch degrades to fallback glyphs rather than failing the
export. The masthead/title block is not inside the SVG, so it is not in an SVG
or PNG export.

## Playback and sound

One `Player` instance in `core/playback.ts` owns the `AudioContext` and the
transport. `App.vue` calls `player.unlock()` from the first pointer or key
event, because browsers start an `AudioContext` suspended and a suspended
context is silence.

- Scheduling is just-in-time: a 5-second lookahead window builds nodes shortly
  before they are due. A long score never builds every node up front.
- Every staff is flattened from its own tick 0, so a part's staves are played
  simultaneously. The part's total length is the longest staff, not the sum.
- A note's `midi` is its sounding pitch. `displayTranspose` is applied when
  drawing the staff and when writing a MusicXML `<pitch>`; playback and MIDI
  use the sounding number, and MusicXML import subtracts the displacement
  again. The fretted instruments (guitar, bass and ukulele) are therefore
  written an octave above sounding without changing what is heard. There is no
  instrument transposition yet.
- The built-in voices are a Karplus-Strong pluck, an ADSR synth and synthesized
  drums. They are always available and are the fallback when a sampled kit is
  missing or slow. A sampled drum kit that lacks a voice returns "cannot play"
  for that hit, and the player falls back to the built-in synth per note.
- `core/kits.ts` is pure data: what a kit is called, which instruments it can
  voice, its GM program, its sample source and its download weight.
  `core/soundbank.ts` loads samples through `smplr`, caches them in Cache
  Storage, reports progress, and gives playback up to 20 seconds to warm before
  starting on the synth anyway.
- Playback is at a fixed velocity; the score has nowhere to write a dynamic.
- The transport can play the transcription's source audio underneath the score,
  rate-compensating if the tempo was edited after transcription. That
  `AudioBuffer` is session-only and never serialized.
- There is no metronome, loop, count-in or speed control in ordinary playback.
  The click/count-in belongs to the MIDI recording flow.

The player knows nothing about Web MIDI. It accepts an optional `MidiOut`
interface with `program`, `noteOn`, `noteOff`, `panic` and `leadSec`, which
`stores/midi.ts` implements over the port layer. That keeps the transport
testable and lets the same schedule drive audio and hardware.

## MIDI and transcription

`core/midi.ts` knows about ports and bytes and nothing else: permission,
hot-plug, note/control parsing and sending. `stores/midi.ts` owns the app's
story: status, device filtering, monitoring, recording, routing, pedal
learning, latency and the last take.

- Notes struck within 45 ms are grouped as a chord.
- A take is written by converting it to a performance and passing it to
  `eventsFromPerformance()` in `core/arrange.ts` — the same quantizer used by
  audio transcription and MIDI-file import. A take can be re-read on another
  grid because its raw notes and the event ids it wrote are retained.
- With the click on, the take is anchored to the count-in downbeat; with it off,
  the take names its own tempo. A take joining a non-empty score follows the
  score's tempo instead.
- The click, monitoring and count-in are local audio; MIDI clock and a MIDI
  metronome are not implemented.
- `.mid` writing is exact at 480 PPQ and merges a part's staves by absolute
  tick, so a grand staff is one simultaneous track rather than two sequential
  ones. Note-offs sort before note-ons at the same tick. Reading is quantized;
  format 0 is split by track and channel; leading rests are trimmed by bars;
  SMPTE and malformed files are refused.

Audio transcription has its own deterministic pipeline:

```
decode (mono 22050 Hz)   core/audio.ts
  -> pitched notes        core/transcribe.ts (Basic Pitch, lazy)
  -> drum hits            core/drums.ts (band-wise onsets + timbre)
  -> analysis/arrangement core/arrange.ts
  -> Score                core/arrange.ts
```

Basic Pitch and TensorFlow.js are dynamic imports, and a drums-only score skips
the pitch model. The audio stays in the browser. AI arrangement or notation is
an optional step after detection and can be skipped entirely.

## The AI notation boundary

Every AI path is **bring your own key**, sent directly from the page to
Anthropic or to a configured base URL. There is no WebScore server component,
no hosted key and no proxy in this repository.

The safety property is simple: **the model never owns tick math**. It returns
metadata and compact notation strings; deterministic parsers turn those into
the score.

```
compose        prompt -> requestScore() -> notation string
transcribe     detector output -> aiTranscribe() -> notation string
arrange        detector analysis -> arrangement JSON (key/time/tempo/
               roles/octaves) -> arrange() writes the notes
                       |
                       v
                core/ai-notation.ts
                bars, durations, chords, range folds, frets
```

- `lib/ai-score.ts` holds the shared schema, notation guide, lazy SDK load,
  streaming request, structured-output request, JSON extraction fallback and
  response validation. The model is named in one place.
- `lib/ai-compose.ts` frames a text request. `lib/ai-transcribe.ts` frames
  detected notes (and segments long recordings into consecutive bar ranges with
  a pinned tempo and time signature). `lib/ai-arrange.ts` asks only for an
  arrangement plan, never notes.
- `core/ai-notation.ts` never throws on bad model output. It drops unreadable
  tokens, truncates an overflowing bar, pads a short bar with rests and returns
  warnings. A weak response can be dull or corrected; it cannot make the score
  unrenderable.
- The transcription path never sends the recording: the Messages API has no
  audio content block. The model sees the detector's description/notes, not the
  audio.
- Requests set `dangerouslyAllowBrowser` and the direct-browser-access header,
  because this is a browser app making a user-authorised call. `maxRetries` is
  deliberately small. The key lives in `stores/ai-key.ts`: `localStorage` by
  default, or `sessionStorage` when the user opts in.

Adding an AI feature means adding framing and, if needed, a schema — not a new
notation parser and not a server endpoint.

## Interchange

### MusicXML

`core/musicxml.ts` exports `score-partwise`. A part with more than one staff
stays one `<part>`: the first attributes carry `<staves>n</staves>` and a
numbered clef per staff, each note carries `<staff>n</staff>`, and a
`<backup>` of one bar returns the reader to the start before the next staff
lane. That is what makes a piano grand staff survive as two staves rather than
two sequential parts. A fretted part writes `<staff-details>` with
`<staff-lines>`, one `<staff-tuning line="…">` per string and `<capo>`, using
the part's effective tuning (its own override or the instrument's factory
one). Lyrics are written on the first note of an
event as `<lyric number="verse">`, with `<syllabic>` inferred from whether the
neighbouring events have a syllable on the same verse and `<extend/>` for a
melisma. Drums list only the voices the part uses in the part list, give each a
`<midi-unpitched>` GM number, and mark the note with `<instrument>` and, where
the voice has one, `<notehead>x</notehead>`. Pitched notes carry written pitch:
`displayTranspose` is added on export and subtracted on import, so guitar and
bass keep their conventional octave without changing what sounds.

Import is deliberately best-effort and accepts `score-partwise` only. It reads
`<staves>` and the numbered clefs, routes each note to the staff named in
`<staff>` (default 1), keeps chords within their measure and staff, reads
`<lyric>` text and extenders, reads `<staff-details>` tuning and `<capo>`, and
resolves drum voices from `<instrument>`/`<midi-unpitched>` before falling back
to staff position. Grace notes and cues are skipped; tremolo is exported but
not read. Ties, slurs, multiple voices and dynamics are not in the model, so
they cannot round-trip.

### `.webscore`

`core/webscore.ts` writes `{ schemaVersion: 2, app: "webscore", savedAt, score
}` with an explicit key order, so two saves differ only by timestamp. Optional
fields are included only when set, which keeps files readable and does not
silently drop staves, tunings, capo, lyrics, triplets, graces, tremolo, drum
voices or tab positions.

Import accepts the wrapped file or a bare `Score`. It validates every field and
throws a message naming the path (`parts[0].staves[1].events[2].duration`, for
example). A file from a newer `schemaVersion` is refused. A version-1 part's
flat `events` list becomes staff 0, and an instrument that now starts with more
staves (piano) gains the empty lower one, so old files open in the current
shape.

`core/migrate.ts` is the forgiving twin of that validator. Local library and
cloud records are plain `Score` objects written before staves existed, so
`normalizeScore()` is total: malformed values become readable defaults, every
part is rebuilt with `staves`, and a piano gets both hands. It is safe to run
twice, which is why boot and opening a score can call it without tracking which
records are already current. Instrument changes use `stavesForPart()` from the
same module to add, keep or drop staves. The file reader stays strict because a
file the user chose to open deserves an error; a record that predates the
version does not.

## Local-first persistence

The score belongs on the device first. `lib/local-store.ts` owns IndexedDB;
`composables/useAutosave.ts` owns the timing and the clean/crash decision.

### IndexedDB

- Database `webscore`, version 1.
- Object store `scores`, keyed by `id`, with an `updatedAt` index.
- A record is `{ id, title, createdAt, updatedAt, score }`. `title` is mirrored
  from the score so the library can list records without reading every score.
- Every write JSON-round-trips the Vue proxy, because IndexedDB will not clone
  it. `createdAt` survives later writes.
- A record written before staves is normalized through `core/migrate.ts` when
  it is read, rather than rewritten in place.

`localStorage` holds small pointers and preferences:

| Key | Purpose |
| --- | --- |
| `webscore.lastScoreId` | The record the next boot should consider restoring |
| `webscore.cleanClose` | `"1"` only after a clean close with no unsaved work |
| `webscore.defaultInstrument` | Default for new scores and the Add picker |
| `webscore.instrumentChosen` | First-run question answered |
| `webscore.railWidth` | Rail width in pixels |
| `webscore.kitByInstrument` | Last kit chosen per instrument |
| `webscore.ai.apiKey` / `baseUrl` | BYOK settings (or in `sessionStorage`) |
| `webscore.ai.sessionOnly` | Session-storage flag |

### Autosave

- A deep watcher on `store.score` marks the score `unsaved` and starts an
  800 ms debounce.
- `saveStoreToLocal()` creates the record id before the first await, so two
  overlapping writes cannot fork one score into two records. It transitions
  `saving` → `saved` only if the score has not changed during the write;
  otherwise it leaves it `unsaved`.
- `Ctrl/Cmd+S` calls the same local function. It is not a second local save
  mechanism; cloud saving is the separate explicit command described below.
- Hiding the tab flushes immediately. `beforeunload` asks the browser to warn
  only when there are unsaved changes. It writes the clean-close flag only when
  the score is saved and no recovery is pending.
- A failed write marks the score unsaved and shows one toast per failure streak:
  “Could not autosave… export the score to keep it.”

### Clean vs. crash

At boot, the app reads the last id and the clean-close flag *before* setting the
flag to `"0"` for the new session. If there is a record with content:

- **Clean close** → restore it silently.
- **Unclean close** → hold it in `pendingRecovery` and show the banner. The
  record is not touched until the user answers.
- A keystroke that beats the database read wins: if the score is already
  unsaved, boot does not overwrite it.
- A blank record is not worth a banner; a title, composer or any note is.

`restoreLocal()` replaces the score without taking an undo snapshot: restoring
is not an edit, and undoing back to the blank rescued page would be worse than
no undo step. Discarding starts a blank score and removes the last-score
pointer, but does not delete the record from the library.

### localId, cloudId, and undo

`localId` points at the IndexedDB record; `cloudId` points at a Supabase row.
They are separate because a score can be local-only, cloud-only after opening a
cloud record, or both. Opening a score resets `localId` so the next autosave
creates the right record; the library sets it explicitly and cancels the write
that the replacement would otherwise queue.

Undo entries carry the score snapshot, a label, and both ids. Undoing across an
“open another score” step therefore restores the identity as well as the notes,
so the next autosave goes back to the record it came from rather than writing
the old music into the new score's file.

## Optional Supabase

Supabase is optional in the strong sense: an unconfigured build is supported,
not broken.

- `lib/supabase.ts` reads `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.
  When either is missing, `supabase` is `null` and `isCloudConfigured` is false.
  It never throws at module load.
- `stores/auth.ts` guards `initAuth()` so an unconfigured build does nothing.
  The auth subscription is installed once, behind a module flag, and only when a
  client exists.
- `lib/scores.ts` has `requireClient()`, so every call throws the same readable
  “not configured” message rather than dereferencing null.
- The OAuth redirect includes `import.meta.env.BASE_URL`, which is what makes
  Google sign-in return to a GitHub Pages project subpath.
- The migration creates `public.scores` with `user_id`, `title`, `data` JSONB
  and timestamps, enables RLS, and gives each user select/insert/update/delete
  policies scoped to `auth.uid()`. A trigger maintains `updated_at`.
- The library's Cloud tab is rendered only when configured; the Settings Cloud
  section explains the local-only state otherwise.
- The deploy workflow passes the two `VITE_SUPABASE_*` repository secrets into
  the build. Only the anon key belongs in the browser; never a service key.

Cloud saving is explicit, not a second automatic writer. `saveToCloud()` is
reachable only from the File command **Save to your account**. That command is
disabled with a state-specific hint when `isCloudConfigured` is false or
`auth.user` is null, and enabled only when both are true and no cloud save is
already running. It creates a Supabase row when `cloudId` is null, and updates
that row otherwise. Local autosave remains the primary and only automatic save;
`Ctrl/Cmd+S` never uploads. `saveToCloud()` also checks `isCloudConfigured`
itself, so an unexpected call explains that the build is local-only instead of
reaching a null client.

## Error handling

`lib/fatal.ts` holds one `shallowRef<FatalError | null>`. The first useful error
wins; later errors may add a missing stack but do not replace the cause.

- `main.ts` installs `window.error` and `unhandledrejection` handlers before it
  dynamically imports `App.vue`, so a module-evaluation failure is still
  visible.
- `App.vue` uses `onErrorCaptured` to catch a child failure without taking the
  mount down.
- When a fatal error is recorded, `App.vue` swaps its shell for
  `CrashScreen.vue`. If the root app itself cannot render, `main.ts` mounts the
  crash screen as its own Vue app against the same Pinia instance. It reads the
  score lazily (so a broken score module cannot prevent the screen from
  mounting), offers **Export draft** (JSON with the same schema envelope),
  **Reload**, and **Copy error details**, and says that nothing was sent
  anywhere.
- If the crash screen itself cannot render, `main.ts` falls back to plain DOM
  with inline styles and a Reload button. That is the last resort.

Toasts handle ordinary, recoverable problems: a blocked AudioContext, an empty
score, a failed import, a save failure, an unavailable AI key. They are not for
programming errors.

## Tests and CI

- Unit tests are colocated with modules and run through Vite+'s Vitest:
  `core/arrange.test.ts` (quantization/arrangement), `core/webscore.test.ts`
  (round-trip, version-1 fallback and validation), `core/musicxml.test.ts`
  (grand-staff export, lyrics, tuning/capo and drum voices), `lib/fatal.test.ts`
  (first-error behaviour), and `stores/score.test.ts` (undo and storage
  identity).
- Playwright runs two smoke paths through the real app: type three notes, undo,
  redo, export MusicXML, then import a fixture and check the title and note
  count; and import a two-staff piano score, select the bass staff, and write a
  note on the lower hand. They start `vp dev` on `127.0.0.1:4173` with empty
  Supabase env vars, so the tests never need an account, backend or network.
- `.github/workflows/ci.yml` runs on pull requests and non-`main` pushes:
  `vp install`, `vp check`, `vp test run`, `vp run build`, install Chromium,
  `playwright test`, and upload the report on failure.
- `.github/workflows/deploy.yml` runs only on `main` (or manually), builds with
  `BASE_PATH` from `actions/configure-pages`, injects the optional Supabase
  env, and deploys `dist` to GitHub Pages.

## Extension rules

- **Add commands in the registry.** Give the command an id, active-voice title,
  section, keywords and a `run`. Add a keyboard branch only if it needs one;
  make the branch execute the registry entry. Keep `DURATION_NAMES` and
  `TIME_SIGS` as the shared source for the rail and keyboard map.
- **Keep notation math deterministic.** AI, MIDI, audio and MusicXML all end at
  `ScoreEvent[]` through `arrange.ts`, `ai-notation.ts` or the format parsers.
  Do not let a model or a raw performance write ticks directly.
- **Keep the score JSON-serializable.** No `AudioBuffer`, `Date`, class instance
  or DOM node in `Score`. Session-only things such as the source recording live
  outside it.
- **Bump `WEBSCORE_SCHEMA_VERSION` for a model change** that alters meaning,
  and add a migration on the reading side. Keep the validator strict about
  fields that would change the music, and add round-trip tests for every
  optional field you touch.
- **A new staff-bearing feature starts with `staves`.** Never add a second
  `part.events` or a parallel per-staff field. Update `stavesForInstrument()`
  and `stavesForPart()` so new parts and instrument changes agree on how many
  staves exist and which clef each draws in, then update the cursor, renderer
  and click hit boxes together.
- **Keep MusicXML and MIDI round-trip in mind.** A model field that is not
  exported must be documented as not round-tripping rather than promised. When
  you add a staff lane, lyric, tuning or drum voice, update the conformance
  suites: `core/musicxml.test.ts` and the webscore round-trip/version-1 tests.
- **Keep local persistence on one path.** The debounce, `Ctrl/Cmd+S` and the
  library all use `saveStoreToLocal`; do not add a second local writer. Cloud
  saving is the one separate, explicit writer and must stay that way.
- **Preserve local-first.** A missing Supabase env, a failed sample download, a
  blocked AudioContext or an absent MIDI device must degrade to a usable local
  editor, not a crash.
- **No hosted AI key or proxy.** Every AI path is BYOK and direct from the
  browser. Never commit `.env`, a Google client secret, or a service-role key.
  The anon key is the only Supabase key that may reach the client.
- **Test the behaviour you touch** and update this document and the user guide
  when a command, shortcut, file format or invariant changes.
