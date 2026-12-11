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
| AI | AI SDK (OpenAI, Anthropic, Google, OpenAI-compatible) | Called directly from the page with a user key and the selected provider |
| Optional cloud | Supabase | Auth, Postgres row per score, RLS |
| Tests | Vitest (via Vite+) and Playwright | 262 unit tests in 32 files; twenty Playwright paths |
| Offline shell | Web app manifest + service worker | Production only; caches chunks and fonts |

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
| `vp run test:e2e` | Playwright paths; starts its own dev server on port 4173 |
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
    model.ts              Score/Part/Staff/ScoreEvent, voices, marks, mix, PPQ helpers
    instruments.ts        Instrument registry, clefs, families, transposition, drums
    migrate.ts            Normalizes older scores and builds/aligns staves
    pitch.ts              Pitch names, spelling, written/sounding, fret placement
    bars.ts               Implicit bars, rests, insert/delete/split/join, marks
    sequence.ts           Written events to timed notes: ties, velocity, articulations
    form.ts               Repeats/endings/jumps to a performance measure order
    performance.ts        Performance-order events and notes for a staff or part
    practice.ts           Loop ranges, performance tick lookup, speed bounds
    mix.ts                Mute/solo/volume rules shared by every destination
    selection.ts          Range maths, deep copies and paste adaptation
    history.ts            Undo entry and byte ceilings
    chord-symbol.ts       Chord text parsing, transposition and display
    ai-selection.ts       Selection notation, expression merge, task catalogue
    cloud-sync.ts         Versions, conflicts and the account bundle
    help.ts               Searchable help topics and tour steps
    score-text.ts         Plain-text reading of the score
    contrast.ts           WCAG contrast maths for the palette
    theme.ts              Theme preference rules shared by boot and the store
    touch.ts              Touch keybed/fretboard layout and tap-to-pitch maths
    midi-diagnostics.ts   MIDI message parsing, hardware checks and reports
    layout.ts             Page geometry and the system-per-page planner
    templates.ts          Starter scores built as ordinary Score objects
    musicxml.ts           MusicXML export/import, staves, voices, transposition
    mxl.ts                Compressed MusicXML (`.mxl`) archive reader
    smf.ts                Standard MIDI File read/write in performance order
    webscore.ts           Native JSON file, schema version and validation
    playback.ts           Web Audio transport, loops, speed, count-in and click
    synth.ts              Built-in pluck/synth/drum voices for live and offline
    audio-export.ts       Offline OfflineAudioContext render to WAV/stems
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
    print-sheet.ts        Crops the rendered SVG into print pages
    render-bus.ts         Asks the canvas for one full pass before output
    supabase.ts           Optional Supabase client and auth helpers
    scores.ts             Cloud score CRUD, versions and account export/delete
    fatal.ts              Fatal-error store and local error capture
    diagnostics.ts        Opt-in event log, redaction and export
    ai-provider.ts        Provider presets, protocols, model resolution and errors
    ai-score.ts           Shared AI request/JSON handling
    ai-compose.ts         Prompt-to-score path
    ai-selection.ts       Selection prompt, validation and bar fitting
    ai-arrange.ts         Transcription arrangement-plan path
    ai-transcribe.ts      Detected-notes-to-notation path
  stores/
    score.ts              Score, cursor, selection, history, local/cloud identity, playback
    practice.ts           Speed, click, count-in and loop, persisted per browser
    settings.ts           Default instrument, rail width, kit, tips and tour
    theme.ts              Theme preference, system following and the dark class
    diagnostics.ts        Reactive view of the local diagnostics log
    ui.ts                 Overlay, keyboard map, announcements, focus requests
    midi.ts               MIDI devices, takes, routing, monitoring
    auth.ts               Optional Supabase session
    ai-key.ts             BYOK provider, model, endpoint and key storage
  styles/global.css       Theme tokens, print rules and cursor/selection styling
public/
  sw.js                   Production service worker: shell, chunks, fonts
  manifest.webmanifest    Install surface and icons
  icon-192.png            PWA icon
  icon-512.png            PWA icon
e2e/                      Playwright specs and fixtures
supabase/migrations/      SQL migrations: scores, versions and account deletion
```

## Score model

Time is measured in ticks at **480 PPQ** (`model.ts`). Nothing stores an
absolute tick: each staff voice is a flat list of events, and an event's start
is the sum of the durations before it in that voice. A tie is a flag on the
event whose pitch continues, not a separate object. That keeps the file small
and the model easy to edit; the cost is that measures, barlines and performance
order are derived rather than stored.

```ts
Score {
  title, composer, tempo, timeSig, keyFifths, parts,
  pickup?, marks?, layout?, masterVolume?
}
Part {
  id, instrumentId, name, kitId?, staves, tuning?, capo?, writtenTranspose?,
  volume?, mute?, solo?
}
Staff {
  id, clef, events, voices?
}
ScoreEvent {
  id, duration, dotted, rest, notes,
  triplet?, graceNotes?, tremolo?, lyrics?,
  tieToNext?, slurStart?, slurEnd?, dynamic?, articulations?, chord?
}
MeasureMark {
  measure, repeatStart?, repeatEnd?, endingStart?, endingStop?,
  segno?, coda?, toCoda?, fine?, dcAlFine?, dsAlCoda?,
  rehearsal?, section?, text?, tempo?
}
ScoreLayout {
  pageSize?, landscape?, margin?, systemsPerPage?, titleBlock?, pageNumbers?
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
- `notes` is empty for a rest. Multiple notes are a chord. Independent lines on
  one staff are separate voices, not chord members.
- `Part.staves` holds at least one `Staff`. Each staff names its own `clef`
  (`treble | bass | alto | tenor | percussion`) and has its own timeline. Most
  instruments have one staff; piano and organ have treble and bass, and the
  hands are genuinely independent — a whole note in one can sit against four
  quarters in the other.
- `Staff.events` is voice 1. `Staff.voices` holds additional voices 2 and up,
  each a flat event list of its own. `staffVoices(staff)` returns voice 1 first
  and then the rest; `staffVoice(staff, i)` returns one, or an empty list for a
  voice that is not declared. `partEvents(part)` flattens every staff and every
  voice for counting, "is the score empty" and similar whole-part questions;
  nothing musical is stored as one flat list.
- `writtenTranspose` is the chromatic sounding-to-written offset for a part that
  an imported file declared. Absent means "follow the instrument registry".
  Sounding pitch is always what `NotePitch.midi` stores.
- `string` and `fret` are tab positions for fretted instruments. `tuning` is
  the sounding MIDI of each open string, string 1 (highest) first, overriding
  the instrument's factory tuning. `capo` is a fret 0–12: a string sounds
  `tuning + capo`, and a written fret is counted from the capo. Changing either
  re-fingers existing notes to keep their sounding pitch. A tuning on a
  non-fretted instrument is meaningless and is dropped by the file reader.
- `tieToNext` holds this pitch into the next event. `slurStart`/`slurEnd` are
  two independent flags paired to the nearest sensible end; they are not a
  nested slur structure. `dynamic` is `ppp`…`fff`; `articulations` is a list of
  `staccato`, `accent`, `tenuto` and `marcato`. A dynamic and an articulation
  apply only to the event that carries them; they do not carry forward.
- `chord` is the chord symbol on an event, stored at **concert pitch** like the
  notes. It is text, not a harmony model: parsing and transposition live in
  `core/chord-symbol.ts`, the renderer and chart transpose it by the part's
  written offset, and playback ignores it.
- `Part.volume` is 0..1 with absent meaning full; `Part.mute` and `Part.solo`
  are booleans. `Score.masterVolume` is the output level. `core/mix.ts` decides
  audibility and gain: mute wins, solo silences non-soloed parts, and every
  destination (live, MIDI, WAV) reads the same rules. The renderer ignores them,
  so the mix never changes notation.
- `drum` names one of sixteen kit voices; a drum note's `midi` is its GM
  percussion key. `lyrics` holds one `Lyric` per verse on the event: `text`,
  a 1-based `verse`, and `melisma` when the syllable is held through following
  notes. Storing the syllable on the note is what keeps words and pitches from
  drifting apart under an edit.
- `kitId` is optional so older scores and built-in-synth parts fall back
  cleanly.
- `pickup` is an anacrusis length in ticks. `marks` holds repeat, ending, jump,
  rehearsal, section, text and bar-tempo facts keyed by written measure.
  `layout` holds the page size, orientation, margin, systems per page, title
  block and page numbers, so a file that printed on A4 prints on A4 again.
- `keyFifths` is the concert circle-of-fifths position; the model accepts
  -7..7, while the editor's picker offers nine keys from A♭ to E major. Time
  signatures in the picker are the five listed in `useCommands.ts`; the file
  validator is broader so imported files are not rejected unnecessarily.
- A transposing part's written offset lives on the instrument (`transposition`
  plus `displayTranspose`), unless an import set `Part.writtenTranspose`. The
  model has no mid-piece transposition change: one reading per part.
- A fretted part's tab belongs to staff 0 in the renderer and export and shows
  voice 1 only; a grand-staff part is two staves with no tab.

Measures are a rendering/layout concept, not stored state. `sliceMeasures()`
fills measures greedily from one voice's event list; an event that straddles a
barline stays in the measure where it starts. `core/bars.ts` owns the derived
bar count, measure lengths, rest filling and the edits that insert, delete,
split or join a bar across every part, staff and voice.

## Cursor

`stores/score.ts` holds one cursor:

```ts
{ partIndex, staffIndex, voiceIndex, eventIndex }
```

`eventIndex` is local to the selected voice and may equal that voice's event
count, which is the append position. `currentPart`, `currentStaff` and
`currentVoiceEvents` are getters over these numbers, so every edit reads the
hand and voice it is actually writing.

- `setCursor(partIndex, eventIndex, staffIndex?, voiceIndex?)` keeps the current
  hand and voice when moving within the same staff, and starts on staff 0 and
  voice 1 when moving to another part. The optional arguments exist because most
  callers think in terms of a part or a staff; only the staff and voice controls
  and the click handler name the exact lane.
- `setStaff()` changes the hand and clamps `eventIndex` to that staff's voice.
  `setVoice()` changes the voice and clamps the event index. `moveCursor()`,
  Home/End and bar jumps stay on the current voice. `stepPart()` opens another
  part on its upper staff and voice 1.
- `addVoice()` appends an empty voice (up to four) and puts the cursor on it.
  `removeVoice()` removes only an empty voice after voice 1. `Alt+1`–`Alt+4`
  run the registry's `voice-1`…`voice-4` commands.
- Clicking a measure or event sets `partIndex`, `staffIndex`, `voiceIndex` and
  `eventIndex` from the hit box under the pointer, so clicking the bass staff
  also selects the left hand and clicking a second voice selects that voice.
- `Alt+Shift+↑/↓` runs the registry's `staff-upper` / `staff-lower` commands.
  Those commands exist only when the part has more than one staff and are
  disabled at the end they would not move to.
- `clampCursor()` runs after structural edits and instrument changes, because a
  part can lose a staff, a staff can lose a voice and a voice can lose events.

The part-row `Alt+↑/↓` is the deliberate exception in the keyboard layer: the
row handles it and stops propagation so the global arrow handler does not
transpose the note. See [the command registry](#the-command-registry).

## Selection and clipboard

A selection is two points in the same staff and voice:
`selectionAnchor` and `selectionFocus`. `core/selection.ts` normalises them into
an inclusive range, clamps to the events that still exist, and refuses to build
a range across staves, voices or parts. That is a deliberate limit: a piano's
hands are independent timelines, so a rectangle over both would not have one
meaning. The clipboard is the cross-part route instead.

- `selectPoint(point, extend)` is what shift-click and shift-arrow call. A plain
  click clears the range; a point outside the anchor's lane starts a new range
  rather than pretending the lanes are one.
- `copySelection()` stores a deep copy with the source instrument and part name.
  `pasteClipboard()` adapts it: concert pitches stay put, a fretted destination
  re-fingers against its tuning and capo, a drum destination maps pitches to the
  nearest kit voice, and a pitched destination drops drum keys and tab.
- Cut, paste, duplicate, delete and AI replacement each take one snapshot. The
  selection is cleared or clamped by structural edits and by undo/redo.
- `selectionMeasures` feeds the practice loop and the AI scope. A selection that
  touches part of a bar loops that whole written bar.

The renderer tags each drawn note with its part/staff/voice/event. Cursor and
selection changes toggle classes and a translucent band; they do not re-engrave
the score. That is what keeps a caret move cheap on a long score.

## Instruments and the registry

`core/instruments.ts` is the one source for what an instrument is.
`InstrumentDef` carries:

| Field | Meaning |
| --- | --- |
| `id`, `name`, `family` | Identity and the first-run grouping: fretted, keys, percussion, vocal, strings, winds, brass |
| `clefs` | One clef per staff a new part starts with; `clef` is always `clefs[0]` |
| `entryModel` | `letter`, `tab`, `drums` or `lyrics`; what the keyboard and rail offer |
| `strings` | Factory tuning as sounding MIDI, string 1 first; its presence is also what makes a part fretted and gives it a tab stave |
| `displayTranspose` | Written-octave convention in semitones: guitar, bass, ukulele and double bass are written an octave up |
| `transposition` | Chromatic written-versus-sounding offset: clarinet +2, alto sax +9, tenor sax +14, horn +7, trumpet +2 |
| `playback`, `midiProgram`, `defaultMidi`, `range` | Voice kind, General MIDI program, first-note register and playable sounding range |

There are twenty instruments. Piano and organ have more than one clef, which is
what makes them grand staves; viola starts on the alto clef and cello and double
bass on the bass clef. `instrumentWrittenTranspose()` adds `displayTranspose`
and `transposition`; `writtenTransposeFor(part)` returns
`Part.writtenTranspose` when an import set one, otherwise the registry offset.
`stavesForInstrument()` creates the staves for a new part; `stavesForPart()`
reconciles them when the instrument changes, keeping a lower staff that has
music and dropping only an empty extra one.

`DRUMS` holds sixteen voices, each with a General MIDI number, a staff key and
an optional cross notehead, and a keyboard shortcut. Several voices share a
staff position (snare, cross-stick and rimshot; hi-hat and open hat; the crash,
ride and China pairs), but the stored `drum` key and GM number keep them
distinct for playback, MIDI and MusicXML. Drum kits may map only some voices:
`KitDef.drumVoices` is partial, and `soundbank.play()` returns false for a
voice the kit does not have, which is the player's cue to use the built-in
synth instead of silence. `DEVICE_NOTE_ALIASES` folds extra pads from a larger
electronic kit onto the voice they are notated as.

## Bars, sequence and form

The written score is not a performance. Four small modules turn it into one, and
playback, MIDI export and the playhead all read the same result so they cannot
disagree.

`core/bars.ts` works on the implicit grid. `measureLength(score, m)` shortens
measure 0 to `Score.pickup`; `barCount()` takes the longest voice in any part;
`restsForTicks()` fills a gap greedily from the longest legal value down.
`insertBar()` writes one full bar of rests into every staff and voice,
`deleteBar()` removes one, `splitBarAtEvent()` fills the space before the cursor
with rests (adding silence rather than rebarring), and `joinNextBar()` refuses
unless the next bar is empty. Marks are shifted or dropped so they stay with
their music.

`core/sequence.ts` reads one written voice as `TimedNote[]`: start tick,
duration and velocity. It applies ties note by note, so a continuation of the
same pitch extends the sounding note instead of striking it again; a rest ends
a tie. `velocityFor()` maps the written dynamic to 24–127 and adds 20 for an
accent or 30 for a marcato. Staccato halves the sounding length; tenuto holds
the written length. Grace notes are emitted just before the beat, and a tremolo
becomes strokes across the note. `timedNotesForStaff()` merges every voice of a
staff as simultaneous timelines.

`core/form.ts` turns `Score.marks` into a measure order. Repeats begin at a
forward barline (or the start) and end at a backward barline; endings are read
as ranges and skipped on the pass they do not belong to. After repeats are
expanded, one D.C. al Fine or D.S. al Coda jump is applied. The scan is flat:
nested repeats are read as sequential sections, and more than one jump is not
modelled. `performanceMeasures()` attaches tick spans to that order;
`sourceMeasureAt()` maps a performance tick back to the written bar for the
playhead.

`core/performance.ts` combines the two: it slices each voice into written
measures, puts them in performance order, pads an underfull bar with rests and
returns timed notes. `performanceNotesForPart()` is what playback and SMF export
consume. A tie that crosses a barline survives while the written bar is full; an
underfull bar pads with real rests, which ends the tie.

Bar tempo marks are stored, drawn, exported and written into MIDI, but local
playback schedules against `Score.tempo` only. Play-along audio is a straight
buffer with a tempo-rate correction; it does not follow repeats or jumps.

## Practice, mix and chords

`core/practice.ts` maps a written-bar loop to a performance span. It finds the
first time the start bar is heard and the first end-bar occurrence after that,
so a loop over a repeated section follows the performance order rather than
pretending measures are always sequential. `performanceTickForSource()` does the
same for "play from cursor". Speeds are clamped to 0.5–1.2 in 5% steps; the
notation is untouched because speed multiplies the transport clock, not event
durations.

`stores/practice.ts` keeps speed, click, count-in and the loop in localStorage.
They outlive a score and never enter `.webscore`: a loop names written bars,
which mean something different in another piece. The loop can be set from the
rail's bar range, the caret or the current selection; it is still a written-bar
range rather than an event-by-event range, because performance order is measured
in bars.

`core/mix.ts` is the one answer to "does this part sound, and how loud?". Mute
wins over solo, solo silences non-soloed parts, and volume is 0..1. Live
playback, MIDI export and WAV all read `partGain()`; the renderer, print and
MusicXML do not. The mix is part of the score because a file should carry its
balance, but changing it is not a notation edit.

`core/chord-symbol.ts` parses text like `Cmaj7`, `D/F♯` and `B♭m7`, transposes
root and slash bass, and spells the result for the key that will read it.
`ScoreEvent.chord` is concert pitch; the canvas and chart pass the part's
written offset. The parser is deliberately not a full harmony grammar: an
unknown suffix is still shown as text, and playback never consults it.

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

1. Slice every voice of every staff of every part into measures with
   `sliceMeasures()`, keeping event indices local to that voice. Pad every
   voice to the bar count plus one empty measure, which is the click target for
   appending and what keeps measures aligned across a grand staff.
2. Choose measures per system from the available width
   (`floor(usableWidth / 300)`, at least one).
3. For each system and part, choose the display offset: the part's
   `writtenTransposeFor()` in written view, zero in concert view. Draw each
   staff with its own clef, the written key signature (or concert key in
   concert view) on the first measure of each system, time signature on the
   first measure of the score, and the part name on the first system. A fretted
   part's upper staff (staff 0) also gets a linked `TabStave` underneath, with
   its line count taken from the part's tuning. A grand-staff part is two
   ordinary staves stacked.
4. Build `StaveNote`s per voice: accidentals from `midiToVexKey` at the written
   pitch, dots, tremolo, grace notes, drum noteheads (crosses for cymbals), and
   chords as multiple keys. A staff with two or more declared voices draws
   voice 1 stems up and later voices down; an empty declared voice draws a
   whole-measure rest. Selected events are styled in rubric red.
5. Build tuplet brackets, beams, dynamics and lyrics per voice. The tab voice is
   voice 1 only. Lyrics are drawn under the staff after formatting, stacked by
   voice and verse, with a short extender for a melisma; dynamics sit directly
   below the staff. Chord symbols are centered above the top staff line after
   formatting, transposed into the part's written key; two voices carrying the
   same chord at the same tick draw one label.
6. Record hit boxes for every event and measure (carrying `partIndex`,
   `staffIndex` and `voiceIndex`), a tick-to-x span for the playhead, and the
   caret position. The playhead spans are built from
   `performanceMeasures()`, so a repeated bar has one span per occurrence and
   the playhead jumps back with the music. The caret and playhead are HTML
   overlays, not part of the SVG, so they never appear in print.
7. Draw barlines with repeat marks, ending brackets, segno/coda/fine labels,
   rehearsal marks, section labels, text and bar tempo above the system. Draw a
   brace across a grand-staff part's own staves, then a system-wide left
   `StaveConnector` joining every staff on the system.
8. Draw ties and slurs after every system is laid out, because they need both
   noteheads. A mark whose ends fall in different systems is skipped. A tie to
   a different pitch, or a slur with no later end, also draws nothing.

A deep watcher on the score and cursor queues one render per animation frame;
a `ResizeObserver` re-renders when the container width changes. There is no
incremental rendering, zoom or virtualization yet, so a very long score pays
for a full redraw on every edit.

`ScoreCanvas` is also the click target: it finds the measure under the pointer,
then the nearest event box in that part, staff and voice, and sets the cursor.
Clicking past the last note in a measure selects the append position.

### Print and image export

`core/layout.ts` plans paper: `layoutFor()` resolves the score's settings,
clamping margin to 0–200 px and systems per page to 1–12. `planPrintPages()`
splits systems into pages, giving page 1 one fewer system when the title block
is on so the title does not push the bottom system onto the next page.

`lib/print-sheet.ts` builds the sheet at print time. It reads the rendered
SVG's system height, count and width from data attributes, then clones the SVG
once per page with a `viewBox` that starts on a system boundary and covers the
planned number of systems. Page 1 gets the title and composer; every page gets
a `page / total` footer when page numbers are on. A `@page` rule carries the
page size and zero margin, and the page element supplies the user's margin. A
wide system is scaled down rather than split. Nothing is re-engraved or
reflowed, so a measure is never cut through a staff — but the output is a crop
of the screen engraving, not a second layout.

Browser print dialogs still vary. Firefox and Safari pagination has not been
validated, and the sheet is removed on `afterprint`.

`lib/export-image.ts` clones the rendered SVG, resizes it to its natural
on-screen size, paints a white background, replaces selection red with ink, and
either writes the SVG or draws it into a canvas for a 2× PNG. The PNG embeds
the self-hosted Bravura/Bravura Text fonts as data URLs so it renders without
the page's fonts; a failed font fetch degrades to fallback glyphs rather than
failing the export. The masthead/title block is not inside the SVG, so it is not in an SVG
or PNG export.

## Playback and sound

One `Player` instance in `core/playback.ts` owns the `AudioContext` and the
transport. `App.vue` calls `player.unlock()` from the first pointer or key
event, because browsers start an `AudioContext` suspended and a suspended
context is silence.

- Scheduling is just-in-time: a 5-second lookahead window builds nodes shortly
  before they are due. A long score never builds every node up front. A loop
  repeats the filtered note list cycle by cycle; hidden-tab scheduling is
  bounded for a loop so it cannot run forever.
- Playback reads `performanceNotesForPart()`: every staff and voice in
  performance order, with repeats expanded, ties merged, dynamics and
  articulations applied. The score is not re-read by the audio path, so a tie
  cannot be merged for MIDI and retriggered for sound.
- `PlayOptions` adds a start tick, an end tick, loop, speed, count-in, metronome
  and master level. Speed multiplies the transport clock rather than rewriting
  durations; a count-in schedules its clicks ahead of the downbeat so the notes
  can still be prepared during it. The click uses the written beat value, so
  6/8 counts six eighths rather than six quarters.
- A note's `midi` is its sounding pitch. The written offset is applied only when
  drawing the staff and when writing a MusicXML `<pitch>`; playback and MIDI
  use the sounding number, and MusicXML import subtracts the offset again.
  Fretted instruments, double bass and the transposing winds and brass are
  therefore written at their players' pitch without changing what is heard.
- The built-in voices live in `core/synth.ts`: a Karplus-Strong pluck, an ADSR
  synth and synthesized drums, scheduled into any `BaseAudioContext`. The live
  player and the WAV renderer use the same class, so they cannot drift. They are
  always available and are the fallback when a sampled kit is missing or slow. A
  sampled drum kit that lacks a voice returns "cannot play" for that hit, and the
  player falls back to the built-in synth per note. The sampled kits still cover
  the original instruments; the new strings, winds and brass use the built-in
  voice and export their GM program.
- `core/kits.ts` is pure data: what a kit is called, which instruments it can
  voice, its GM program, its sample source and its download weight.
  `core/soundbank.ts` loads samples through `smplr`, caches them in Cache
  Storage, reports progress, and gives playback up to 20 seconds to warm before
  starting on the synth anyway.
- Velocity comes from `sequence.ts`: the written dynamic, with the old default
  where none is written, plus accent/marcato. There is no per-note velocity
  editor and no dynamic carry-forward. The mixer scales that velocity and skips
  muted parts.
- The transport schedules against `Score.tempo`. A bar tempo mark is drawn,
  exported and written into MIDI but does not change local playback.
- The transport can play the transcription's source audio underneath the score,
  rate-compensating if the tempo was edited after transcription. It plays the
  buffer straight through and does not follow repeats or jumps. That
  `AudioBuffer` is session-only and never serialized. Play-along stays out of a
  loop rather than drifting.

The player knows nothing about Web MIDI. It accepts an optional `MidiOut`
interface with `program`, `noteOn`, `noteOff`, `panic` and `leadSec`, which
`stores/midi.ts` implements over the port layer. That keeps the transport
testable and lets the same schedule drive audio and hardware.

### WAV export

`core/audio-export.ts` builds an `OfflineAudioContext` and schedules the same
`SynthRenderer` voices into a per-part gain bus and a master gain. It reads
`performanceNotesForPart()`, the same path as live playback, and applies the
mixer before rendering. Sampled kits are loaded through `smplr` against the
offline context using the same `CacheStorage`; a kit that cannot load falls
back to the synth. The result is a 16-bit stereo WAV via `audioBufferToWav16`.
A stems export repeats the render once per audible part. Progress is reported by
stage, and an `AbortSignal` stops before a blob is made. Bar tempo is not applied,
matching live playback.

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
- `.mid` writing is exact at 480 PPQ and reads the performance path, so repeats
  and jumps are expanded, ties are merged, voices are combined and written
  dynamics become velocities. A bar tempo is written at every occurrence. A
  part's staves and voices merge by absolute tick, so a grand staff is one
  simultaneous track rather than two sequential ones. Note-offs sort before
  note-ons at the same tick.
- Reading is quantized; a track becomes a single voice lane on the staff.
  Format 0 is split by track and channel; leading rests are trimmed by bars;
  SMPTE and malformed files are refused. Ties and multiple voices are not
  reconstructed.
- A take keeps the played velocity for monitoring and onset weighting, but the
  written score gets no dynamic from it. Dynamics are written marks.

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
an optional step after detection and can be skipped entirely. The drum detector
still classifies the original nine voices; the notation model carries sixteen,
and the extra voices arrive through the drum keys, the rail and imported files.

## The AI notation boundary

Every AI path is **bring your own key**, sent directly from the page to the
provider selected in settings. There is no WebScore server component, no hosted
key and no proxy in this repository.

The vendor boundary is `lib/ai-provider.ts`: it lists the presets, maps each to
one of four protocols (OpenAI, Anthropic, Google and OpenAI-compatible),
resolves the selected model through the AI SDK, and explains provider failures.
Feature code never imports a vendor SDK.

The safety property is simple: **the model never owns tick math**. It returns
metadata and compact notation strings; deterministic parsers turn those into
the score.

```
compose        prompt -> requestScore() -> notation string
transcribe     detector output -> aiTranscribe() -> notation string
arrange        detector analysis -> arrangement JSON (key/time/tempo/
               roles/octaves) -> arrange() writes the notes
selection      selected bars + task -> editSelection() -> notation or chords
                       |
                       v
                core/ai-notation.ts
                bars, durations, chords, range folds, frets
```

- `lib/ai-score.ts` holds the notation guide, lazy AI SDK load, streaming
  request, prompt-declared JSON contract, tolerant JSON extraction and response
  validation. `requestJson()` is the same browser-safe call for tasks that are
  not a whole score. The model is chosen in settings, not named here.
- `lib/ai-compose.ts` frames a text request. `lib/ai-selection.ts` frames one
  selected passage, with one bar of context either side, and fits the reply back
  to the selection's bar count. `lib/ai-transcribe.ts` frames detected notes
  (and segments long recordings into consecutive bar ranges with a pinned tempo
  and time signature). `lib/ai-arrange.ts` asks only for an arrangement plan,
  never notes.
- `core/ai-selection.ts` writes the selected events in the same compact notation,
  describes the task catalogue, and merges lyrics, dynamics, articulations and
  chord symbols back by start tick after a rhythmic rewrite. The parser still
  owns every tick; a reply with too many or too few bars is trimmed or padded
  with rests and the warnings are shown in the preview.
- `core/ai-notation.ts` never throws on bad model output. It drops unreadable
  tokens, truncates an overflowing bar, pads a short bar with rests and returns
  warnings. A weak response can be dull or corrected; it cannot make the score
  unrenderable.
- The transcription path never sends the recording. The request carries the
  detector's description/notes as text, not the audio file.
- `lib/ai-provider.ts` adds the direct-browser-access header for Anthropic,
  because this is a browser app making a user-authorised call. `maxRetries` is
  deliberately small. The provider settings and key live in `stores/ai-key.ts`:
  `localStorage` by default, or `sessionStorage` when the user opts in.

Adding an AI feature means adding framing and, if needed, a schema — not a new
notation parser and not a server endpoint.

## Rendering budget

The score is one long SVG, but the editor does not engrave all of it on every
change. `ScoreCanvas.vue` computes the systems near the viewport, always adds
the caret's system and any selected bars, and draws only that window. The SVG
keeps the full height so scrolling is natural, and `lib/render-bus.ts` lets
print, SVG and PNG ask for one full pass before they clone it.

Two things make a caret move cheap:

- Each note's SVG group is tagged with its event. Cursor and selection changes
  toggle classes and one translucent band; they do not call VexFlow again.
- Scroll redraws only when the visible system window actually changes.

A 96-bar, six-part score (including tab staves) was measured on the development
laptop at roughly 0.6 s from import to the first visible window, with 29 ms for
a caret move; a visible-system re-engrave after typing was roughly 130 ms. The
budget test asserts the window is smaller than the whole score and the caret
move stays under 100 ms; the edit figure is recorded here rather than hidden
behind a flaky timing assertion. Undo keeps 100 snapshots but also a 16 MB
UTF-16 budget, always keeping the newest step.

## Accessibility

The app is keyboard-first and the M5 audit covers the practical AA surface:

- The score region has a live `aria-label` naming the part, bar and selection;
  the decorative SVG is hidden from the accessibility tree.
- `StatusBar` announces the part, bar, beat, current note and selection through
  a polite live region on every cursor move.
- **Read the score as text** (`core/score-text.ts`) is a plain list of parts,
  bars, durations, pitches, chords and lyrics for a screen reader.
- Dialogs use `DialogShell`: Escape closes, Tab is trapped and focus returns to
  the opener. The skip link reaches the score.
- The palette's muted ink and the two accents are checked by
  `core/contrast.test.ts` against the paper, plate and shell surfaces.
- Coarse pointers get 44 px controls; fine pointers keep the compact layout.
- A Playwright path exercises the skip link, focus landing and the text view.

This is not a third-party WCAG certification. It is a documented pass over the
paths the app actually offers.

## Diagnostics

`lib/diagnostics.ts` is the only writer. Events require an explicit opt-in and
contain names, counts, booleans and short enum strings; strings are redacted and
capped. Errors are recorded locally even when sharing is off, through
`reportFatal()`, so a crash report can be exported without a network. Everything
is bounded (200 events, 25 errors) and stored in localStorage.

`stores/diagnostics.ts` wraps the local log reactively for the panel. There is no
default endpoint. A build that sets `VITE_DIAGNOSTICS_ENDPOINT` gets a **Send
now** button, but it still requires sharing to be enabled; the app never sends
on its own. The in-app activation summary is the local dashboard; the JSON
export is the path to any external one.

## Interchange

### MusicXML

`core/musicxml.ts` exports `score-partwise`. A part with more than one staff
stays one `<part>`: the first attributes carry `<staves>n</staves>` and a
numbered clef per staff, each note carries `<staff>n</staff>`, and a
`<backup>` of one bar returns the reader to the start before the next staff
lane. That is what makes a piano grand staff survive as two staves rather than
two sequential parts. Independent voices inside a staff get `<voice>n</voice>`
and a `<backup>` between lanes, so voices 2–4 do not become chords.

A fretted part writes `<staff-details>` with `<staff-lines>`, one
`<staff-tuning line="…">` per string and `<capo>`, using the part's effective
tuning (its own override or the instrument's factory one). Lyrics are written
on the first note of an event as `<lyric number="verse">`, with `<syllabic>`
inferred from whether the neighbouring events have a syllable on the same verse
and `<extend/>` for a melisma. Drums list only the voices the part uses in the
part list, give each a `<midi-unpitched>` GM number, and mark the note with
`<instrument>` and, where the voice has one, `<notehead>x</notehead>`.

Pitched notes carry written pitch. `writtenTransposeFor(part)` is added on
export and subtracted on import; the attributes carry
`<transpose><chromatic>` and, where the offset is a whole octave,
`<octave-change>`, plus the transposed key signature. Only the first
`<transpose>` in a part is read: a mid-piece transposition change and
`<double>` are not modelled. Ties write both `<tie>` and `notations/tied`;
slurs write `<slur>`; a dynamic writes a `<direction>`; articulations write
their MusicXML elements. A pickup is measure 0 with `implicit="yes"`. Repeats,
endings, segno/coda, fine, D.C./D.S., rehearsal marks, section labels, text and
bar tempi write their barline and direction elements. A chord symbol writes a
`<harmony>` before its note: root step/alter, a `<kind>` from the suffix and the
printed spelling in `<kind text="…">`, with a `<bass>` for a slash chord. It is
written in the part's written key, like its notes.

Import is deliberately best-effort and accepts `score-partwise` only. A `.mxl`
file is a ZIP archive, so `core/mxl.ts` finds the entry `META-INF/container.xml`
names (and inflates it through `DecompressionStream`) before the XML parser ever
runs; a plain `.musicxml` or `.xml` passes through unchanged. It reads
`<staves>` and the numbered clefs, routes each note to the staff and voice named
in `<staff>`/`<voice>`, keeps chords within their lane, reads `<lyric>` text and
extenders, reads `<staff-details>` tuning and `<capo>`, and resolves drum voices
from `<instrument>`/`<midi-unpitched>` before falling back to staff position.
It reads ties, slurs, dynamics, articulations, `<harmony>` chord symbols, the
implicit first measure, and the form marks above. Grace notes and cues are
skipped; tremolo is exported but not read. A file that declares more than four
voices imports them all; the four-voice ceiling applies to voices added in the
editor.

### `.webscore`

`core/webscore.ts` writes `{ schemaVersion: 4, app: "webscore", savedAt, score
}` with an explicit key order, so two saves differ only by timestamp. Optional
fields are included only when set, which keeps files readable and preserves
staves, voices, tunings, capo, lyrics, triplets, graces, tremolo, drum voices,
tab positions, ties, slurs, dynamics, articulations, chord symbols, pickup,
marks, layout and mixer levels.

Import accepts the wrapped file or a bare `Score`. It validates every field and
throws a message naming the path (`parts[0].staves[1].voices[0][2].duration`,
for example). A file from a newer `schemaVersion` is refused. A version-1
part's flat `events` list becomes staff 0, a version-2 part's staves and voices
are read as they are, version-3 fields (voices, written transposition, expression,
pickup, form, layout) are read directly, and an instrument that now starts with
more staves gains the empty lower one, so old files open in the current shape.

`core/migrate.ts` is the forgiving twin of that validator. Local library and
cloud records are plain `Score` objects written before staves existed, so
`normalizeScore()` is total: malformed values become readable defaults, every
part is rebuilt with `staves` and every staff with its voices, and a
multi-staff instrument gains both hands. It is safe to run twice, which is why
boot and opening a score can call it without tracking which records are already
current. Instrument changes use `stavesForPart()` from the same module to add,
keep or drop staves. The file reader stays strict because a file the user chose
to open deserves an error; a record that predates the version does not.

## Local-first persistence

The score belongs on the device first. `lib/local-store.ts` owns IndexedDB;
`composables/useAutosave.ts` owns the timing and the clean/crash decision.

### IndexedDB

- Database `webscore`, version 1.
- Object store `scores`, keyed by `id`, with an `updatedAt` index.
- A record is `{ id, title, createdAt, updatedAt, openedAt, tags, folder,
  instruments, tempo, keyFifths, bars, score }`. `title` is mirrored from the
  score and the musical fields are derived on write, so the library can search,
  sort and describe a piece without opening every record.
- Every write JSON-round-trips the Vue proxy, because IndexedDB will not clone
  it. `createdAt` survives later writes; `openedAt` moves when a score is
  opened, which is what "Recent" sorts by; tags and folder are library facts and
  do not dirty the score.
- A record written before staves is normalized through `core/migrate.ts` when
  it is read, rather than rewritten in place. A record from before M4 derives
  its missing metadata from the score on read.
- `core/backup.ts` defines the whole-library file: every record's score plus
  its title, timestamps, tags and folder, wrapped as
  `{ app: "webscore", kind: "library-backup", schemaVersion, createdAt, scores }`.
  It reuses the `.webscore` reader to validate each score and leaves cloud
  identity behind. `lib/local-store.ts` restores additively: an id already on
  the device is skipped, never overwritten, so an old backup cannot undo newer
  work.

`localStorage` holds small pointers and preferences:

| Key | Purpose |
| --- | --- |
| `webscore.lastScoreId` | The record the next boot should consider restoring |
| `webscore.cleanClose` | `"1"` only after a clean close with no unsaved work |
| `webscore.defaultInstrument` | Default for new scores and the Add picker |
| `webscore.instrumentChosen` | First-run question answered |
| `webscore.railWidth` | Rail width in pixels |
| `webscore.kitByInstrument` | Last kit chosen per instrument |
| `webscore.ai.presetId` / `.model` / `.apiKey` / `.baseUrl` | BYOK provider settings (or in `sessionStorage`) |
| `webscore.ai.sessionOnly` | Session-storage flag |
| `webscore.practice` | Speed, click, count-in and loop range |
| `webscore.tourSeen` / `webscore.dismissedTips` | Onboarding state |
| `webscore.diagnostics.enabled` / `.events` / `.errors` | Opt-in local diagnostics |
| `webscore.cloudDirty` | Not stored; runtime flag for a pending cloud retry |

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

Undo entries carry the score snapshot, a label, both ids and the cloud version.
Undoing across an “open another score” or cloud-save step therefore restores the
identity as well as the notes, so the next autosave goes back to the record it
came from rather than writing the old music into the new score's file. The stack
is bounded by both 100 entries and `core/history.ts`'s byte budget; the newest
step is always kept.

### Offline shell

`public/sw.js` is registered only in a production build, with the app's base
path as its scope. It caches the index, manifest, icons and the self-hosted font
CSS; then, on install, it reads `asset-manifest.json` (emitted by
`build.manifest` in `vite.config.ts`) and caches every chunk, including the
lazily imported editor and crash screen. It also reads the font CSS and caches
every font file it names, so an offline page keeps its typography when the
network is gone.

A navigation request is network-first with the cached index as the fallback, so
a new deploy is picked up when online. Hashed assets and fonts are cache-first.
The shell cache name carries the build id (`scripts/stamp-sw.mjs` substitutes
`__BUILD_ID__` after `vp build`), so activate drops the previous release's
cache instead of serving chunks that no longer exist.
The worker deliberately ignores Supabase, AI provider requests and anything
outside the app origin: a stale remote reply is worse than an offline failure.
Scores and samples were already local in IndexedDB and CacheStorage; the service
worker is only the application shell.

A cloud save that fails while the browser reports no connection sets the
runtime `cloudDirty` flag. `App.vue` listens for `online` and calls
`retryCloudSave()`, which saves the current score once. Local autosave is never
waiting on that retry.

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
- The migrations create `public.scores` with `user_id`, `title`, `data` JSONB,
  timestamps, a `version` and a per-score `sync_enabled` flag; RLS gives each
  user select/insert/update/delete policies scoped to `auth.uid()`. A trigger
  maintains `updated_at`. A second migration adds `public.score_versions` and a
  before-update trigger that archives the old row and increments `version`. A
  third binds version rows to a score the caller owns, fails loudly when a
  foreign row occupies the slot, prunes history past 200 versions, and caps a
  stored score at 2 MB.
- `delete_my_account()` is a `security definer` SQL function scoped to
  `auth.uid()`; the browser's anon key cannot delete from `auth.users`, but this
  function can delete only the caller and cascades to scores and versions.
- The library's Cloud and Account sections are rendered only when configured;
  the Settings account panel explains the local-only state otherwise. Each
  cloud row has a **Versions** button. Saved scores, backups and account actions
  share the full-screen library reached from **Scores** in the masthead.
- The deploy workflow passes the two `VITE_SUPABASE_*` repository secrets into
  the build. Only the anon key belongs in the browser; never a service key.

Cloud saving is explicit, not a second automatic writer. `saveToCloud()` is
reachable from the File command **Save to your account**, the Settings per-score
control, and conflict resolution. It is disabled with a state-specific hint when
`isCloudConfigured` is false or `auth.user` is null, and enabled only when both
are true and no cloud save is running.

A save carries `cloudVersion`, the version this device last saw. The client
updates the row with `.eq("version", expectedVersion)`; zero rows means another
writer moved first, and `CloudConflictError` puts `cloudConflict` in the store
instead of overwriting. The dialog offers overwrite (at the server version),
open the server copy (with its version), or save a new row. Opening a cloud
record stores the row's version; restoring an archived version loads its data
but keeps the current row version, so saving is a deliberate replacement.

`Ctrl/Cmd+S` never uploads. Local autosave remains the primary and only
automatic save. The unconfigured build exercises none of this and says so
plainly; the remote path needs a real project and the migrations applied.

## Error handling

`lib/fatal.ts` holds one `shallowRef<FatalError | null>`. The first useful error
wins; later errors may add a missing stack but do not replace the cause. Every
fatal report also goes through `recordDiagnosticError()`, which redacts the
message and keeps a bounded local copy. The crash screen can export the draft
and the details; neither leaves the browser on its own.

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

- Unit tests are colocated with modules and run through Vite+'s Vitest: 241
  tests across 29 files. The suite covers arrangement/quantization in
  `core/arrange.test.ts`; WAV duration and filenames in
  `core/audio-export.test.ts`; bars, rests and mark shifting in
  `core/bars.test.ts`; chord parsing/transposition in
  `core/chord-symbol.test.ts`; repeat/ending/jump order in
  `core/form.test.ts`; page planning in `core/layout.test.ts`; mix rules in
  `core/mix.test.ts`; MusicXML staves, voices, transposition, lyrics,
  tuning/capo, drums, ties, slurs, dynamics, articulations, harmony, pickup and
  form in `core/musicxml.test.ts`; `.mxl` archives — container rootfile,
  stored and deflated entries, and the failure messages — in
  `core/mxl.test.ts`; performance padding and repeats in
  `core/performance.test.ts`; loop ranges and speed bounds in
  `core/practice.test.ts`; range maths and paste adaptation in
  `core/selection.test.ts`; the undo byte budget in `core/history.test.ts`;
  selection notation/expression merge in `core/ai-selection.test.ts`; cloud
  versions/conflicts and the account bundle in `core/cloud-sync.test.ts`;
  help search and tour data in `core/help.test.ts`; the text score view in
  `core/score-text.test.ts`; palette contrast in `core/contrast.test.ts`; ties,
  velocities, articulations, graces and tremolo in `core/sequence.test.ts`; SMF
  tempo and repeat expansion in `core/smf.test.ts`; all eight templates in
  `core/templates.test.ts`; written/sounding offsets and keys in
  `core/transposition.test.ts`; voices and the cursor in
  `core/voices.test.ts`; schema-4 round-trip, older fallbacks and validation in
  `core/webscore.test.ts`; library metadata in `lib/local-store.test.ts`;
  redaction/consent in `lib/diagnostics.test.ts`; selection prompts in
  `lib/ai-selection.test.ts`; first-error behaviour in `lib/fatal.test.ts`; and
  undo, storage identity, expression, bars, marks, mix, selection, part
  doubling and performance-tick lookup in `stores/score.test.ts`, plus practice
  preferences in `stores/practice.test.ts`.
- Playwright runs nineteen paths through the real app: type notes, undo, redo,
  export MusicXML, then import a fixture and check the title and note count;
  import a two-staff piano score and write on either hand; keep voice 1 intact
  while writing on voice 2; mark a repeat and ending, set a pickup, export and
  re-import; print a score into real pages; start from a template in the
  first-run dialog; open the full template shelf from the palette; render a real
  WAV download; loop a bar and mute a part; write a chord and read the chart;
  check library metadata; advertise the installable manifest; select/copy/paste
  and loop a range; delete a range and undo it; open the AI preview with a
  scoped passage; search help, walk the tour and open the sample; reach the
  score by keyboard and read it as text; opt in to diagnostics and see the
  funnel; and render a 96-bar score in a window with a fast caret. They start
  `vp dev` on `127.0.0.1:4173` with empty Supabase env vars, so the tests never
  need an account, backend or network. The offline service worker is validated
  separately against a production build.
- `.github/workflows/ci.yml` runs on pull requests and non-`main` pushes:
  `vp install`, `vp check`, `vp test run`, `vp run build`, install Chromium,
  `playwright test`, and upload the report on failure.
- `.github/workflows/deploy.yml` runs only on `main`, including for manual
  dispatches; a dispatch from another ref skips both jobs. It re-runs `vp check`
  and `vp test run` on the merge result, builds with `BASE_PATH` from
  `actions/configure-pages`, injects the optional Supabase env, and deploys
  `dist` to GitHub Pages. Only the deploy job holds `pages: write` and
  `id-token: write`.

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
  and add a migration on the reading side. The reader opens v1, v2, v3 and v4;
  keep that true when you add a field. Keep the validator strict about fields
  that would change the music, and add round-trip tests for every optional field
  you touch.
- **A new staff-bearing feature starts with `staves`.** Never add a second
  `part.events` or a parallel per-staff field. A staff's voice 1 is
  `staff.events`; additional voices are `staff.voices`. Update
  `stavesForInstrument()` and `stavesForPart()` so new parts and instrument
  changes agree on how many staves exist and which clef each draws in, then
  update the cursor, renderer, click hit boxes and MusicXML lanes together.
- **Keep playback and MIDI on the sequence/performance path.** Both read
  `performanceNotesForPart()`: ties, voices, dynamics, articulations and form
  must be resolved in `sequence.ts`, `form.ts` and `performance.ts`, not patched
  in `playback.ts` or `smf.ts`. If a new mark changes what is heard, add it
  there and test it in `sequence`/`performance`.
- **Keep MusicXML round-trip in mind.** A model field that is not exported must
  be documented as not round-tripping rather than promised. When you add a
  staff lane, voice, lyric, tuning, transposition, expression mark, pickup or
  form mark, update the conformance suite in `core/musicxml.test.ts` and the
  webscore round-trip/version tests.
- **Keep selection in one lane.** `core/selection.ts` is the only range maths.
  Do not let a UI rectangle imply a piano's two hands are one timeline; use the
  clipboard to carry a passage between staves or parts. Every structural edit
  must clamp or clear the range, and every range edit must take one snapshot.
- **Cloud writes must name a version.** Never update a `scores` row without the
  version the device last saw. A conflict is a UI choice, not a silent last
  write. Keep the local copy primary and the cloud save explicit.
- **Diagnostics are opt-in and local.** Add event names, not free text. Never put
  a score, title, note, key, email or token in a diagnostic; use the redactor in
  `lib/diagnostics.ts`. No default endpoint, no automatic send.
- **Keep local persistence on one path.** The debounce, `Ctrl/Cmd+S` and the
  library all use `saveStoreToLocal`; do not add a second local writer. Cloud
  saving is the one separate, explicit writer and must stay that way.
- **Preserve local-first.** A missing Supabase env, a failed sample download, a
  blocked AudioContext or an absent MIDI device must degrade to a usable local
  editor, not a crash.
- **No hosted AI key or proxy.** Every AI path is BYOK and direct from the
  browser to the provider the user configured. Never commit `.env`, a Google
  client secret, or a service-role key. The anon key is the only Supabase key
  that may reach the client.
- **Test the behaviour you touch** and update this document and the user guide
  when a command, shortcut, file format or invariant changes.
