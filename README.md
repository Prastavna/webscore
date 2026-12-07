# WebScore

WebScore is a notation and tab editor that runs in a browser tab. Open it, pick
an instrument, write with the keyboard, hear it back, and take the score away as
a file. There is no install, no account and no upload in the path from a blank
page to a saved piece.

It is built for the first ten minutes of an idea rather than for engraving:
guitar and bass with linked tab, piano and organ grand staves, a percussion
staff with a full kit, voice parts with lyrics, strings, winds and brass written
the way their players read them. Write a riff, a groove, a two-hand sketch, a
short quartet or a march, hear it played back, loop the hard bar at half speed,
mix the parts, select a phrase and copy it to another part, ask Claude to
reharmonize or simplify just that selection, play it in from a MIDI keyboard, or
hand it to another program as MusicXML. Export a WAV, print pages a bandmate can
read, or install the app and keep working offline. The editor is deliberately
smaller than a desktop notation suite, and [the roadmap](ROADMAP.md) is honest
about what is still missing.

## The shape of the thing

The first time you open the app it asks what you play, then writes the first
score for that instrument's clef, range and tuning. Every instrument is still
one click away in the rail; the answer only decides where a new score starts.

Today that means twenty instruments in seven families:

| Family | Instruments | Entry |
| --- | --- | --- |
| Fretted | Guitar, Bass Guitar, 5-String Bass, Ukulele | Letters, tab frets |
| Keys | Piano, Organ, Synth, Marimba | Letters, chords |
| Percussion | Drum Kit | Drum letters, chords |
| Vocal | Voice | Letters, syllables |
| Strings | Violin, Viola, Cello, Double Bass | Letters, chords |
| Winds | Flute, Clarinet in B♭, Alto Sax in E♭, Tenor Sax in B♭ | Letters, chords |
| Brass | Horn in F, Trumpet in B♭ | Letters, chords |

Piano and organ are the two-staff instruments: the hands have independent
timelines and are joined by a brace, so a whole note in one hand can sit against
four quarters in the other. Viola reads the alto clef; cello and double bass
read the bass clef. A voice part carries one syllable per note per verse, with
an extender for a melisma. Fretted parts may override their tuning string by
string and set a capo; the tab follows both.

Sounding pitch is what the score stores. The written page is the default view:
guitar, bass and double bass are written an octave above sounding, and the
transposing winds and brass are written at their players' pitch (clarinet and
trumpet a major second up, alto sax a major sixth, tenor sax a major ninth, horn
a perfect fifth). A global concert-pitch view draws every part at sounding
pitch. The key picker edits the concert key; a transposing staff derives its
written key from that.

One staff can carry up to four independent voices, each with its own rests,
stems, beams, ties, slurs, dynamics and lyrics. Voice 1 is the staff itself and
draws stems up; the others draw down. Ties hold a pitch across barlines, slurs
phrase a passage, and dynamics and articulations shape playback. Bars are still
implicit — the model fills measures from event lengths — but the editor can
insert, delete, split and join them, start on a pickup, and mark repeats,
endings and D.C./D.S. jumps. The print page has real paper settings and prints
the score on system boundaries. Eight starter cards — a blank page and seven
short scores — are one click away.

Practice and output are part of the same page. The transport can play from the
caret, loop a written-bar range or the selected bars, count in one bar, click the
beat and run at 50–120% without touching the notation. A mixer mutes, solos and
levels each part and the master; the mix travels with the score but never changes
a note. Chord symbols can be typed above a note or named from its notes, and a
chart view reads the whole piece as a lead sheet or a bar-by-bar chord chart in
the part's written key. A range selection copies, cuts, pastes and duplicates
across parts, with one undo step each. The same selection can be handed to Claude
for reharmonization, rhythmic simplification, a countermelody, a continued phrase,
a transcription fix, a drum variation or a voicing. The same score can be rendered
offline to a stereo WAV, as one mix or one file per part. In a production build the
app installs as a PWA and opens without a network; the score, library and samples
were already local. A six-step tour, a sample band score, searchable help and
contextual tips make the first ten minutes easier, and an opt-in local diagnostics
panel records only what you allow.

## Writing

Writing is keyboard-first. `A`–`G` write notes in the nearest octave;
`Shift`+letter adds one to the previous event as a chord; `2`–`7` choose the
length; `.` makes it dotted; `R` writes a rest. Guitar, bass, 5-string bass and
ukulele add a tab stave, where digits are frets and `Shift` + a digit is a
length; the tab follows the part's tuning and capo. A drum part uses letter
shortcuts for its sixteen voices. A piano or organ part writes one hand at a
time: click a staff, use the rail's **Staff** selector, or press
`Alt+Shift+↑/↓`, and the other hand keeps its own rhythm. A voice part takes a
syllable per note in the rail, with verses 1–4 and a melisma hold. Arrow keys
move, `PageUp`/`PageDown` change bar, `[`/`]` change part, `Alt+1`–`Alt+4`
switch voices, and `?` opens a live keyboard map labelled for whatever part is
selected.

The editor lets one staff carry up to four voices. Add one in the rail or the palette, then
write into it as usual; the rail and status bar name the voice you are on. Each
voice has its own timeline, rests, beams, tuplets, ties, slurs, dynamics and
lyrics. The tab stave shows voice 1 only, and playback merges the voices on the
part's MIDI channel rather than splitting them.

Expression lives on the note under the cursor. **Rail → Expression** sets a
dynamic from `ppp` to `fff`, toggles staccato, accent, tenuto and marcato, and
writes a tie to the next note or a slur to a later one. A tie merges the same
pitch into one sounding note, including across a barline. A dynamic applies to
the note that carries it; it does not carry forward until the next mark. The
palette has the same commands.

A range is a contiguous run in one staff and voice. Click a note, then
shift-click another, or hold `Shift` with arrows, Home/End or PageUp/PageDown.
`Ctrl/Cmd+A` selects the whole voice; plain movement clears it. `Ctrl/Cmd+C`,
`X`, `V` and `D` copy, cut, paste and duplicate; Delete removes the range. Paste
keeps concert pitch and adapts tab fingering or drum voices for the destination,
so a phrase can move from a guitar to a piano or a kit. `Shift+L` loops the bars
the range touches, and `Ctrl/Cmd+Shift+A` opens the AI editor for it. A piano
passage that needs both hands is selected one hand at a time; the status bar
always names the lane.

**Rail → Charts** writes a chord symbol on the note under the cursor, or names
the chord the selected notes spell. The symbol is stored at concert pitch and
drawn in the part's written key, with slash basses and accidentals intact. It is
a text label: playback follows the notes, not the symbol. **Chart view** shows
the piece as a lead sheet with verse-1 lyrics, or as a chord chart one bar per
cell.

Bars are implicit in the model, but the **Form** section edits them directly.
Insert adds a bar of rests across every part, staff and voice; delete removes
one; split fills the rest of the bar before the cursor with rests; join removes
only an empty next bar. A pickup is bar 0 and the first full bar is 1. The same
section marks repeat starts and ends, first and second endings, segno, coda, To
Coda, Fine, D.C. al Fine and D.S. al Coda, plus rehearsal letters, section
labels, free text and a bar tempo. Playback follows repeats and one D.C./D.S.
jump; a bar tempo is drawn, exported and written into MIDI but local playback
uses the global tempo.

Every part can be renamed (double-click), reordered (row buttons, `Alt+↑/↓` on
a focused row, or the palette), duplicated, given a different instrument with a
warning about range, re-fingering and staves, or removed. Changing instrument
can add a piano or organ bass staff, keep a lower staff that has music in it, or
drop an empty one. Each part picks its own sound kit. All of it is undoable, and
the undo label says what it will take back — “Undo: Move the part” rather than
“Undo”.

Actions that are not worth a permanent button live in the command palette:
`Ctrl/Cmd+K`, then type what you want to do. The palette, the keyboard and the
rail read the same command registry, which is why a shortcut and its menu entry
cannot drift apart.

## It keeps your work

The score is saved on this device, not in a tab that a crash can erase. Edits
mark the score **Unsaved**, then autosave to IndexedDB after a short pause;
`Ctrl/Cmd+S` writes immediately, and the masthead says **Saved**, **Saving…** or
**Unsaved**. A clean close is remembered, so the next load is silent. An
unclean one leaves the record alone and offers **Restore** or **Discard** the
next time you open the app.

`Ctrl/Cmd+K → Open a saved score` is the local library: search titles, tags,
folders and instruments; sort by recent, last saved, title or creation; filter
by folder; edit tags and folders; open, rename, duplicate or delete the scores
kept in this browser. Each row says what the piece is — instruments, tempo, key
and bar count. No account is involved. Export a `.webscore` file to back one up
or move it to another device, or use **Back up every score** in the library to
put the whole collection, tags and folders included, into one JSON file.
**Restore a backup** adds the records that are missing and never overwrites one
already here. The local library is not a sync service.

Cloud is optional. A build with Supabase configured offers Google sign-in, an
explicit **Save to your account** command in the file palette, a per-score
control in Settings, and a cloud tab in the library for scores saved to that
account. **Save to your account** copies the current score to Supabase and is
separate from `Ctrl/Cmd+S`, which stays local; it is disabled with an explanation
when cloud is not configured or you are signed out. A build without Supabase
keeps every local feature and says “cloud sync is not configured” rather than
failing to boot. The local copy is always the primary save, and local autosave is
the only automatic one. A cloud save that cannot reach the network is remembered
and retried when the browser reports a connection; the local copy is never
waiting on it.

A cloud row carries a version. Saves name the version they last saw, so another
device cannot be overwritten silently: a mismatch opens a conflict dialog with
**Overwrite**, **Open the cloud copy** and **Save mine as a copy**. Each
replacement archives the previous row; the library's **Versions** button lists
and restores those copies. Settings can opt one score in or out, export every
cloud score as one JSON archive, or delete the account through a scoped SQL
function. The remote path is implemented but not exercised against a live
project in the repository's current state.

Crash recovery is not the only safety net. A component error, an uncaught
promise or a failed module load swaps the editor for a recovery screen with
**Export draft**, **Reload** and **Copy error details**, instead of leaving a
white page. The draft is JSON that the `.webscore` import accepts. The error is
also recorded in a bounded local log; emails, API-key-like strings and bearer
tokens are redacted. Nothing is uploaded. **Settings → Privacy and diagnostics**
shows the log, a local activation summary and an opt-in switch for anonymous
action counts. No analytics endpoint ships with the app.

## Files and output

| Format | Use it for |
| --- | --- |
| `.webscore` | The exact project: parts, staves, voices, kits, triplets, graces, tremolo, tunings, capo, lyrics, drum voices, tab positions, ties, slurs, dynamics, articulations, chord symbols, pickup, form marks, page layout and mix levels |
| MusicXML | Opening the score in a notation program, with grand staff, voices, transposition, lyrics, tuning/capo, drum voices, expression, chord symbols, pickup and form |
| MIDI | A DAW, sequencer or hardware module, with a part's staves and voices merged, written dynamics, repeats expanded, the mixer applied, and drums on channel 10 |
| WAV | A stereo mix or one file per part, rendered offline with the built-in voices and any sampled kits already cached |
| SVG / PNG | A scalable or high-resolution picture of the drawn staves |
| Print / Save as PDF | Paper or a PDF, with page size, margins, systems per page, a title block and page numbers |
| Chart view | A lead sheet or chord chart in the part's written key |

`.webscore` is the native file and the only lossless one; it is now
`schemaVersion` 4. Version-1, version-2 and version-3 files still open and
migrate: a version-1 flat event list becomes the first staff, and a multi-staff
instrument gains the staff an older file did not name. The M3 fields are
`Staff.voices`, `Part.writtenTranspose`, the event's tie/slur/dynamic/
articulation marks, and `Score.pickup`, `Score.marks` and `Score.layout`. M4 adds
`ScoreEvent.chord`, `Part.volume`/`mute`/`solo` and `Score.masterVolume`.

MusicXML exports a grand staff as two staff lanes with a `<backup>` between
them, and independent voices as `<voice>` lanes with their own backups. It
carries written pitch with `<transpose><chromatic>`/`<octave-change>` and the
transposed key signature, lyrics, `<staff-tuning>`/`<capo>`, each drum's exact
`<midi-unpitched>` voice, ties, slurs, dynamics, articulations, `<harmony>`
chords in the part's written key, a pickup as an implicit bar, and repeats,
endings, jumps, rehearsal/text and bar tempi. Import reads the same back, best
effort. MusicXML and MIDI are interchange formats: they preserve what those
formats and this model have in common, not the whole project. SVG/PNG capture
the score drawing, not the masthead. Print crops that same drawing into real
pages and adds the title/composer block and page numbers; it does not re-engrave
or reflow the music. WAV is a render of the mix, not a studio master; sampled
kits that are not cached fall back to the synth. There is no MP3, no
downloadable PDF and no share link — the file is the distribution path, and the
browser's print dialog makes the PDF. The
[user guide](docs/user-guide.md) has the detail on what each format preserves.

## Documentation

- [User guide](docs/user-guide.md) — how to write, save, export and troubleshoot.
- [Architecture](docs/architecture.md) — how the model, renderer, persistence,
  AI boundary and CI fit together.
- [Contributing](CONTRIBUTING.md) — setup, checks, style and invariants.
- [Privacy](docs/privacy.md) — what stays in the browser and what does not.
- [Accessibility](docs/accessibility.md) — the M5 audit and its limits.
- [Roadmap](ROADMAP.md) — where the product is going, and what is deliberately
  not here yet.

The rest of this README is a set of essays on the parts that were hardest to get
right: transcription, sound, MIDI, settings and the bring-your-own-key AI.

CI runs `vp check`, 241 unit tests across 29 files, a production build and
nineteen Playwright paths — note entry and MusicXML round trip, writing on either
piano hand, a second voice, form marks and a pickup, print pagination, the
first-run and full template shelves, a real WAV render, practice/mixer controls,
chord chart, library metadata, the installable manifest, selection/copy/paste and
a selection loop, AI preview, help/tour/sample, keyboard focus and text score
view, opt-in diagnostics, and the 96-bar windowing budget — on every pull
request, and deploys only from `main`. `CONTRIBUTING.md` has the commands and the
invariants.

## Audio transcription

**Ctrl+K → "Transcribe a recording".** Drop an MP3/WAV/OGG/M4A/FLAC file, pick
which instruments the score should contain, and the app writes the notation.

The audio itself never leaves the browser — it is decoded and analysed locally,
and no sign-in is required. The optional AI steps send a *description* of what
was detected, never the recording.

### Pipeline

| Stage | Where | File |
| --- | --- | --- |
| Decode → mono 22050 Hz | Browser (`OfflineAudioContext`) | `src/core/audio.ts` |
| Audio → note events | Browser ([Basic Pitch](https://github.com/spotify/basic-pitch-ts) on TensorFlow.js) | `src/core/transcribe.ts` |
| Audio → drum hits | Browser, band-wise onset detection + timbre classifier | `src/core/drums.ts` |
| Arrangement decisions | Claude, called from the page with your key *(optional)* | `src/lib/ai-arrange.ts` |
| Notes + hits → `Score` | Browser, deterministic | `src/core/arrange.ts` |
| *or* detected notes → notation | Claude, called from the page with your key *(optional)* | `src/lib/ai-transcribe.ts` |
| Notation → `Score` | Browser, deterministic | `src/core/ai-notation.ts` |

Selecting only a drum kit skips the pitch model entirely — it is the slow half of
the pipeline, and none of its output would be used.

### How much the AI does

The dialog offers three levels, because "let AI handle it" means two quite
different things here.

| Mode | What the model decides | Needs |
| --- | --- | --- |
| **Built-in arranger only** | Nothing — no request is made | — |
| **AI arranges** | Key, time signature, tempo, part roles, octave placement, title. Never notes. | Your own API key |
| **AI writes the notation** | The notes themselves, rewritten from the detected material | Your own API key |

**AI arranges** is the original behaviour: all note math stays deterministic, so
a bad response can shift a part by an octave but cannot invent pitches. It uses
the same in-browser BYOK call as the other AI paths; with no key entered, or if
the request fails, transcription falls back to the built-in analysis and carries
on.

**AI writes the notation** (`src/lib/ai-transcribe.ts`) targets the thing the
deterministic arranger cannot fix: Basic Pitch output is *accurate but noisy*,
and `arrange()` renders it literally, so doubled onsets, semitone wobble and
overtone artefacts all end up on the staff. Handing the detected notes to the
model lets it write what the passage actually is.

A fidelity control decides how far it may go:

- **Faithful** — keep the detected pitches and rhythms; change only clear errors.
- **Cleaned up** *(default)* — same music, notated the way someone would write it.
- **Arranged** — treat the detection as source material and re-voice it idiomatically.

Two things to be clear about. **Claude never hears the audio** — the Messages API
has no audio content block, so the model reads the *detectors' output*, never the
recording; the result is bounded by how good the detection was. And the note math
is still not the model's job: it emits the same notation strings as the compose
path and `src/core/ai-notation.ts` owns every tick.

#### Length

By default the score is sized to the recording: once detection has run and the
tempo is known, `barsForRecording` converts the duration into bars and the model
is told to write exactly that many. A 32-second file at 120 BPM becomes 16 bars,
and every part is that long.

Two limits sit behind that. The prompt's note budget scales with the bar count,
so a long recording is not starved of its later bars; and the whole thing is
capped at `MAX_AUTO_BARS` (560), a sanity ceiling for a ten-minute file at 220
BPM. That is not one impossible reply: a long recording is split into
bar-aligned segments, each sent as its own request and joined afterwards. The
dialog says when a recording hits the cap, and fixed "first N bars" options are
still there for a cheaper run.

The bar count is the one thing `parseNotation` cannot enforce — a part that stops
early is well-formed, just short — so `aiTranscribe` compares what came back
against what was asked for and warns when the score covers only the opening.

### Notation constraints

The AI path still writes a single line per staff. The score model can now carry
independent voices, ties, slurs and dynamics, but the compact notation grammar
the model emits cannot express them, which shapes the output:

- Simultaneous pitches in one staff become a **chord**, not independent voices.
- A span no single legal duration covers is written as the **longest duration
  that fits plus rests**, so later notes stay on the beat instead of drifting.
- Grids are straight only (1/8, 1/16, 1/32); the notation grammar has no
  tuplets. The score itself can carry triplets from a take or an import, and
  `.webscore` preserves them.
- Drum events are capped at one beat, since a drum part reads as rhythm and a
  held whole-note kick before a long gap is misleading.

The AI-written notes arrive without expression marks; add ties, dynamics and
articulations on the rail afterwards.

### Drums

Basic Pitch detects pitch, not percussion, so drums take a separate path in
`src/core/drums.ts`: spectral-flux onset detection followed by a timbre
classifier that sorts each hit into a kit voice.

Onsets are detected **per frequency band** (low / mid / high) rather than on the
full spectrum. Kit voices mask each other badly — a kick struck with a hi-hat
measures ~99% low-band energy, and the hat disappears from whole-spectrum
features entirely. Watching bands separately lets each voice announce itself, so
simultaneous strokes survive and become chords on the staff.

The thresholds in `classifyOnset` were tuned against measured features from
reference hits, not guessed; `analyzeOnsets` exposes those features if they need
re-tuning. Measured against synthetic ground truth:

| Signal | Exact | Onsets missed |
| --- | --- | --- |
| 15 isolated + combined hits | 13/15 | 0 |
| kick/snare/hat groove, 32 onsets | 28/32 | 0 |

Known limits: a quiet closed hi-hat struck at the same instant as a snare is
sometimes dropped (the snare's own noise covers that band — the classifier
prefers omitting a voice to inventing one), and dense full mixes degrade it
because pitched instruments contribute onsets of their own. The drum detector
still classifies the original nine voices, while the notation staff has sixteen;
the extra voices come from import, the drum keys and the rail. Results are a
starting point — hits are editable with ↑ / ↓ and the drum shortcut keys.

### The model file

`public/models/basic-pitch/` is vendored from the `@spotify/basic-pitch`
package (~900 KB) and fetched on first use. Basic Pitch and TensorFlow.js are
loaded via dynamic `import()`, so they stay out of the main bundle.

If the package is upgraded, refresh the model:

```sh
cp node_modules/@spotify/basic-pitch/model/* public/models/basic-pitch/
```

## Sound kits

**Rail → Parts → "Sound for …".** Every part picks the voice it is played
with, independently of every other part. Two guitar parts in one score can be a
nylon acoustic and a distorted electric.

The choice belongs to the piece, so it is stored on the part (`Part.kitId`),
travels with the score through local save and `.webscore`, and is undoable.
MusicXML and MIDI carry the General MIDI program the kit stands for instead;
the sample set itself is a WebScore choice. What gets remembered *about you* is
only the last kit chosen per instrument, which seeds the next part you add:
`webscore.kitByInstrument` in `localStorage`.

| Instrument | Kits |
| --- | --- |
| Guitar / Ukulele | Nylon and steel acoustic, clean / jazz / muted electric, overdrive, distortion |
| Bass / 5-String Bass | Fingered, picked, upright, fretless, slap, synth |
| Piano | Concert grand, bright upright, Rhodes, FM electric, harpsichord, drawbar organ |
| Violin | Solo violin, cello, string ensemble, tremolo, pizzicato |
| Flute | Flute, piccolo, recorder, pan flute, clarinet, oboe, alto sax |
| Voice | Choir, voice oohs |
| Drums | LinnDrum LM-2, TR-808, TR-909, Casio RZ-1, CR-8000, MFB-512 |

The sampled kits above are the ones the original instruments ship with. The
new strings, winds and brass use **Built-in** until a kit is added for them;
they still export their General MIDI program, so another program opens them with
the expected sound.

**Built-in** is the default for every instrument and is what the app has always
had: the Karplus-Strong plucks, ADSR synth and synthesized drums in
`core/playback.ts`. It needs no network and is always ready, which is why it is
also the fallback — a kit that has not loaded, or will not load, plays as the
synth rather than as silence.

### Where the samples come from

All of them are free to redistribute and are fetched from their own hosts the
first time a kit is used, then kept in the Cache Storage API (`webscore-samples`)
so later sessions are instant. Loading goes through
[smplr](https://github.com/danigb/smplr) (MIT).

- Pitched kits are General MIDI programs from
  [Benjamin Gleitzman's pre-rendered soundfonts](https://github.com/gleitz/midi-js-soundfonts),
  FluidR3_GM bank. Roughly 1.6–2.9 MB each; the picker says how much before it
  fetches anything.
- Drum kits are sampled machines from `smpldsnds.github.io` — 0.2–1.4 MB each.

Nothing is bundled: the build grows by smplr itself (~36 kB gzipped) and not by
a byte of audio.

### What this costs and does not do

- **A kit is a sound, not a transposition.** Choosing Cello on a violin part
  plays cello samples at the written pitch; it does not move the part down or
  change its range. The staff, clef and range still come from the instrument.
- Pressing Play waits up to 20 seconds for a kit that is still downloading, so a
  piece does not open on the synth and change timbre a second in. Past that it
  starts anyway on the synth, and the download carries on for next time.
- Playing out to a MIDI module sends the kit's General MIDI program, and so does
  `.mid` export — a part set to Upright leaves as GM 33 rather than as the
  instrument's default. What a module makes of that is the module's business.
- Machines disagree about how many drums they have. The TR-808 and TR-909 each
  have one tom sample, so all three tom voices on the staff strike it; the
  CR-8000 and MFB-512 have no ride separate from their cymbal.
- Velocity reaches sampled kits (they were recorded at a range of levels) from
  the written dynamic, with the old default level where a note has none. Accent
  and marcato raise it; staccato shortens the note rather than changing level.

## MIDI

**Ctrl+K → "Connect a MIDI keyboard".** Play notes in, record a take against a
click — or free, and let it name its own tempo — send the score to a sound
module, and read or write `.mid` files.

Web MIDI needs a Chromium browser on a secure origin — Safari has none, and the
in-app copy says so rather than failing silently. Where the Permissions API is
available the app reconnects on load without prompting anyone who has no
keyboard plugged in.

Ports are supposed to announce themselves as they come and go, and the device
list keeps itself current when they do. When they do not — a port that arrives
while the tab is in the background, a driver that presents itself without firing
`statechange` — the only evidence is a keyboard that is plugged in and missing
from the list, and unplugging it to make it appear is not a fix. The **refresh
button** beside *MIDI in* (also `Ctrl+K → "Look for MIDI devices again"`) reads
the port lists again and attaches listeners to anything new, so a device that
never announced itself both appears and plays.

| Stage | Where | File |
| --- | --- | --- |
| Ports, permission, hot-plug, note and control parsing | Browser (Web MIDI) | `src/core/midi.ts` |
| Status, filtering, recording, routing | Pinia | `src/stores/midi.ts` |
| Monitoring, click, count-in, playing out | Web Audio + Web MIDI | `src/core/playback.ts` |
| Take → `ScoreEvent[]` | Browser, deterministic, shared with transcription | `src/core/arrange.ts` |
| Standard MIDI File read and write | Browser, deterministic | `src/core/smf.ts` |
| Naming the notes under the fingers | Browser | `src/core/chords.ts` |

`core/midi.ts` knows about hardware and nothing else — ports, bytes, and what is
still plugged in. It does not filter by device or channel, because which traffic
counts is a preference rather than a fact, and it never mentions the score. Every
feature below sits on top of one `onNote`/`onControl` subscription.

### Playing in

Each note is written at the armed duration; notes struck within 45 ms of each
other become one chord. The rail names what is held — `Cmaj7`, `Am/C` — spelled
the way the key signature spells it, and only when the shape matches exactly, on
the grounds that a wrong chord symbol reads as a claim rather than a guess.

Incoming notes are sounded through the app's own synth with the voice the part
plays back with, so a controller without speakers is audible and monitoring
agrees with playback. Velocity sets how loud that monitoring is; a take uses it
to weigh onsets, but no dynamic is written from it. Dynamics are a written mark
you add on the rail or in the palette.

The octave shift, for controllers too short to reach the register being written,
applies to pitched parts only. A drum pad's note number names a voice rather than
a register, so transposing it lands on a different drum. Kits also send more pads
than the sixteen voices the staff has, so `DEVICE_NOTE_ALIASES` in
`src/core/instruments.ts` folds the extras onto the voice they are notated as —
the 40/43/44 entries are measured off an Alesis Nitro Max, the rest are the
standard GM names and are untested against hardware.

### Recording a take

With the click on, **the click defines the grid**: the take is anchored to the
count-in downbeat, not to your first note, because otherwise you play along to
one grid and are written onto another. The count-in and the click that follows it
are one unbroken pulse, and the downbeat is named on both the audio clock and
`performance.now()` at once so timer jitter cannot shift a whole take. Notes
played *during* the count-in are dropped: the score starts at bar one and has
nowhere to put anything before it.

With the click off, the older behaviour stands — nothing is captured until the
first note lands, so there is no dead air to trim — and **the take sets the
tempo**. There is no click to have followed, so the number in the tempo box is a
default rather than a fact, and notating a take at 96 as though it were at 120 is
not a rounding error but a different piece. The estimate comes from the same
onset autocorrelation audio import uses, plus two things a played-in take can
afford that a recording cannot: the peak is interpolated between bins, since MIDI
onsets are exact, and each candidate period is ranked by how squarely the playing
would sit on a grid at that tempo. That last one is what stops a bar of
sixteenths reading as a limp at the nearest ordinary tempo.

A take joining a score that already has notes in it does *not* set the tempo: it
has to fit the music already written, and re-timing the first part to suit the
second is not a decision a recording gets to make. Play the second take to the
click.

What survives of the old ambiguity is the metrical level. Above roughly 180 bpm a
take tends to be written half-time — eighths at 190 come out as sixteenths at 95
— because nothing in the onsets distinguishes the two and the faster reading is
the less usual one. It sounds identical on playback; only the notation differs.
Type the tempo in and record to the click if the distinction matters.

- **Sustain pedal** (CC 64) defers note-off rather than obeying it, so a pedalled
  chord notates as held instead of as a row of staccato blips.
- **Input latency** pulls every captured hit earlier by one figure, covering both
  the delay before the message arrives and the player's own compensation.
- **Quantization** is the same machinery audio transcription uses, at an eighth,
  sixteenth or thirty-second grid — or, by default, at whichever of the three the
  take turns out to be in. That is read off the shortest gap you played
  *repeatedly*, taken as the 15th percentile of the gaps between onsets so that
  one flam or one crosstalked pad cannot drag the whole take onto a finer grid
  than it deserves. Quantizing finer than what was played is not free: every hair
  of human timing survives as a thirty-second figure nobody intended.

Because that machinery is literal about what was played, a detached note becomes
a note plus a rest — 400 ms of a 500 ms beat is a dotted eighth and a sixteenth
rest, not a quarter. Play legato if you want quarters.

### Routing and control

Each input can be muted on its own and the whole stream narrowed to one channel,
which is what makes a keyboard and a kit on the same computer usable: without it
the kit's pads land in whichever part the cursor happens to be in.

A footswitch or knob can be bound to start/stop recording, writing hits,
monitoring, the click, or an octave either way. Binding is by learning — arm an
action and press the pedal — because nobody knows what their pedal sends.
Bindings fire on the press and ignore the release, since a switch sends both
edges. CC 64 keeps meaning sustain unless it is deliberately bound to something
else.

### Playing out to a module

Choosing **Play through** sends both the score and the notes you play to a MIDI
output. Messages carry timestamps and the browser holds them until due, so the
same rolling lookahead that builds audio nodes hands whole phrases to the port
early and they still arrive in time.

- Percussion is pinned to channel 10 where General MIDI expects it; the same
  allocator serves playback and `.mid` export (`gmChannels`).
- Program changes go out before the first note.
- Drum notes are gated at 100 ms — percussion ignores note-off, and a module that
  does not would hold a kick written as a whole note for two seconds.
- The built-in sounds go quiet unless **Sounding here too** is on, since two
  copies of a note a few milliseconds apart is usually a fault.
- **Output latency** is kept per port, because it is a fact about the hardware.
  Playback compensates by sending early — and widens its pre-roll so that
  "earlier" is still in the future. Monitoring cannot, since a message cannot be
  sent before the key is pressed, so it holds the *local* note back instead.

Stopping is deliberate: the rest of the piece is already queued on the port, so
stop drops what is pending and sends all-notes-off on all sixteen channels. The
same happens when the route changes, when MIDI is switched off, and when the
module is unplugged — which also puts playback back on the built-in synth.

### `.mid` files

**Ctrl+K → "Export a MIDI file" / "Import a MIDI file".**

Writing is exact. The model already counts time in ticks at 480 PPQ, which is a
legal SMF division, so every event lands on the tick it was written on. Format 1
keeps one track per part. Repeats, endings and jumps are expanded first, ties are
merged into single notes and voices are combined, so a DAW hears the performance
the score describes. Written dynamics become note velocities, and a bar tempo is
written at every occurrence.

Reading cannot be exact and does not pretend to be: a file holds overlapping
notes at arbitrary ticks, while an imported track is quantized into one voice per
staff. Imported tracks go through the same quantizer a played-in take does, so a
file already on the grid survives unchanged and a humanised one is straightened.
A note held across a barline comes back as separate events rather than a tie.
Notes are grouped by track **and** channel, so a format 0 file comes back as
separate parts. Writing merges a part's staves by absolute tick, so a grand
staff leaves as one simultaneous track rather than two in sequence.

Silence is the awkward part, since a file records it only by omission. Leading
rests are trimmed by whole bars — trimming to the first note would delete an
anacrusis — and a track is written to its part's full length so trailing rests
survive, with the importer padding to that length up to one bar.

SMPTE-timed files are refused with a sentence saying so, as are files with no
header, no timebase, and no notes.

### What this does not do

- **None of it is verified against real hardware.** Everything was driven through
  simulated ports; the drum aliases, the pedal, and the latency figures in
  particular want a pass with a keyboard and a kit actually plugged in.
- No dynamics are captured from playing. A take's velocity is heard while
  monitoring and used to weigh onsets, but the written score keeps no dynamic
  from it; the notes play at the default level until you add one. Written
  dynamics are sent and exported.
- No MIDI clock, and the metronome is not sent out — the click is a local aid.

## Settings

**Ctrl/Cmd+, — or the gear in the masthead, or `Ctrl+K → "Open settings"`.**

The dividing line is what travels. A score's key, tempo and parts belong to the
music, so they stay on the rail and go into the file. What is left describes the
person rather than the piece, lives in `localStorage`, and is never written into
a score: `src/stores/settings.ts`. (The AI key is the exception that is sent on
AI requests, directly to the endpoint; see below.)

| Setting | What it changes |
| --- | --- |
| Default instrument | The part a new score starts with, and what the rail's **Add** picker opens on |
| Side rail width | The rail, on screens wide enough for it to be a column |
| Cloud account | Optional Google sign-in, the **Save to your account** command, and the cloud score list; local scores are unaffected |
| AI key and base URL | The same panel the AI dialogs use — see below |

Changing the default instrument leaves open scores alone; it is the starting
point for the next one, not a conversion.

### Dragging the rail

The seam between the rail and the score is a splitter (`RailHandle.vue`). Drag
it, or focus it and use the arrow keys — `Home` and `End` for the extremes,
`Enter` to reset, and double-click does the same. The width is carried as a CSS
variable so it applies only above the `lg` breakpoint; below it the rail is a
strip across the top and takes the full width, and the splitter is not there to
be found.

The floor and ceiling in `settings.ts` are measured rather than chosen: the floor
is the narrowest the rail goes, with every section open, before a control is
pushed off the edge. Between the floor and the default, the rows that cannot fit
wrap instead of clipping.

## AI composition (bring your own key)

**Ctrl+K → "Write a score with AI".** Describe the music, optionally pick instruments
and a length, and Claude writes the score.

This path has **no server component**. The key is entered in the dialog, or in
**Settings → AI**, and put directly on the request to the API — it never reaches
a WebScore backend, no hosted function holds an Anthropic key, and nothing is
proxied. That is the whole point of the feature, and it is also its main caveat:
browser storage is readable by any script running on the origin, so use a key
you are willing to revoke. The dialog says so, and offers **Forget key**.

By default the key is remembered in `localStorage`. Ticking **Keep the key only
for this tab** moves it (and the base URL) to `sessionStorage` instead, which the
browser clears when the tab closes — the safer choice on a shared computer.

| Stage | Where | File |
| --- | --- | --- |
| Key and endpoint | Browser `localStorage` or `sessionStorage` | `src/stores/ai-key.ts` |
| Prompt → notation | Anthropic API, called from the page | `src/lib/ai-compose.ts` |
| Selection request → notation/chords | Anthropic API, called from the page | `src/lib/ai-selection.ts` |
| Arrangement planning | Anthropic API, called from the page | `src/lib/ai-arrange.ts` |
| Request, schema, response parsing | Shared with the audio path | `src/lib/ai-score.ts` |
| Notation → `Score` | Browser, deterministic | `src/core/ai-notation.ts` |

The same key and the same notation contract drive **AI arranges** and **AI
writes the notation** in the transcription dialog — see
[How much the AI does](#how-much-the-ai-does).

**Edit the selection with AI** (`Ctrl/Cmd+Shift+A`) is the smaller, more useful
path: reharmonize bars 9–16, suggest chords, simplify a rhythm, continue a
phrase, fix a transcription, add a countermelody, vary a drum groove, suggest
lyric stresses or voice a chord. The request contains the selected bars and one
bar either side, never the file. The preview lists every changed bar, parser
warnings and an approximate token/USD estimate; accepting replaces only the
selection in one undo step. Part doubling is deterministic and sits beside it in
the Parts commands.

### The model does not emit notes

Same boundary as the transcription path, for the same reason. The model returns
score metadata plus one **notation string** per part:

```
|E4/q G4/8 A4/8 B4/h | D5/q. B4/8 A4+C5+E5/h |
```

`src/core/ai-notation.ts` parses that and owns every tick: bar arithmetic, range
folding, chord de-duplication and fret assignment. A weak response produces dull
music; it cannot produce an unrenderable score.

Nothing in the parser throws. An unreadable token is dropped, a bar that
overflows is truncated at the barline, a short bar is padded with rests — each
with a warning the preview lists under "Corrected while reading the notation".
An empty warning list means the model counted every bar correctly.

Grammar, in full:

- `|` separates bars; leading and trailing bars are optional.
- A token is `PITCHES/DURATION`, with an optional trailing `.` for dotted.
- `PITCHES` is `r` for a rest, a pitch like `F#3` or `Bb5`, or several joined
  with `+` to sound as a chord.
- On a drum part, `PITCHES` are kit voices (`kick`, `snare`, `hihat`, …) or the
  editor's own shortcut letters (`k`, `s`, `h`, …).
- `DURATION` is one of `w h q 8 16 32`.

### Using a custom endpoint

The dialog's **Base URL** field accepts anything that speaks the Anthropic
Messages API, so a local proxy such as
[`subscription-to-api`](../subscription-to-api) works in place of a billed key:

```
Base URL   http://127.0.0.1:8787
Key        sk-local-…
```

Two things to know about that path. The proxy must allow cross-origin requests
from the page — it permits loopback origins out of the box, and `CORS_ORIGINS`
covers a deployed front end. And it drops `output_config`, so structured outputs
are not enforced there; the system prompt states the JSON contract as well, and
`extractJson` tolerates a fenced or wrapped reply, which is what makes one code
path work against both endpoints.

## License

WebScore is free software under the [GNU Affero General Public License,
version 3 only](LICENSE). You may run, study, change and share it under those
terms. Third-party components keep their own licenses; see
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
