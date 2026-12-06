# Vue 3 + TypeScript + Vite

This template should help get you started developing with Vue 3 and TypeScript in Vite. The template uses Vue 3 `<script setup>` SFCs, check out the [script setup docs](https://v3.vuejs.org/api/sfc-script-setup.html#sfc-script-setup) to learn more.

Learn more about the recommended Project Setup and IDE Support in the [Vue Docs TypeScript Guide](https://vuejs.org/guide/typescript/overview.html#project-setup).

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
capped at `MAX_AUTO_BARS` (96), because past that the notation outgrows
`max_tokens` and the reply gets cut off mid-bar. The dialog says when a recording
hits the cap, and fixed "first N bars" options are still there for a cheaper run.

The bar count is the one thing `parseNotation` cannot enforce — a part that stops
early is well-formed, just short — so `aiTranscribe` compares what came back
against what was asked for and warns when the score covers only the opening.

### Notation constraints

`src/core/model.ts` stores each part as a flat event list with no absolute start
ticks and no ties, which shapes the output:

- Simultaneous pitches in one part become a **chord**, not independent voices.
- A span no single legal duration covers is written as the **longest duration
  that fits plus rests**, so later notes stay on the beat instead of drifting.
- Grids are straight only (1/8, 1/16, 1/32) — there is no tuplet support.
- Drum events are capped at one beat, since a drum part reads as rhythm and a
  held whole-note kick before a long gap is misleading.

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
because pitched instruments contribute onsets of their own. Results are a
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
travels with the score through save, export and import, and is undoable. What
gets remembered *about you* is only the last kit chosen per instrument, which
seeds the next part you add: `webscore.kitByInstrument` in `localStorage`.

| Instrument | Kits |
| --- | --- |
| Guitar | Nylon and steel acoustic, clean / jazz / muted electric, overdrive, distortion |
| Bass | Fingered, picked, upright, fretless, slap, synth |
| Piano | Concert grand, bright upright, Rhodes, FM electric, harpsichord, drawbar organ |
| Violin | Solo violin, cello, string ensemble, tremolo, pizzicato |
| Flute | Flute, piccolo, recorder, pan flute, clarinet, oboe, alto sax |
| Drums | LinnDrum LM-2, TR-808, TR-909, Casio RZ-1, CR-8000, MFB-512 |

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
- Velocity reaches sampled kits (they were recorded at a range of levels) but
  the score still has nowhere to write a dynamic, so playback is a fixed level.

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
agrees with playback. Velocity sets how loud that is; it is **not** notated,
because the model has no dynamics.

The octave shift, for controllers too short to reach the register being written,
applies to pitched parts only. A drum pad's note number names a voice rather than
a register, so transposing it lands on a different drum. Kits also send more pads
than the nine voices the staff has, so `DEVICE_NOTE_ALIASES` in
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
keeps one track per part.

Reading cannot be exact and does not pretend to be: a file holds overlapping
notes at arbitrary ticks, while a `Part` is a flat list of durations with no
overlap and no ties. Imported tracks go through the same quantizer a played-in
take does, so a file already on the grid survives unchanged and a humanised one is
straightened. Notes are grouped by track **and** channel, so a format 0 file comes
back as separate parts.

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
- No dynamics. Velocity is heard while monitoring but not notated, and notes are
  written and sent at a fixed level, because `ScoreEvent` has nowhere to put one.
- No MIDI clock, and the metronome is not sent out — the click is a local aid.

## Settings

**Ctrl+, — or the gear in the masthead, or `Ctrl+K → "Open settings"`.**

The dividing line is what travels. A score's key, tempo and parts belong to the
music, so they stay on the rail and go into the file. What is left describes the
person rather than the piece, lives in `localStorage`, and is never written into
a score or sent anywhere: `src/stores/settings.ts`.

| Setting | What it changes |
| --- | --- |
| Default instrument | The part a new score starts with, and what the rail's **Add** picker opens on |
| Side rail width | The rail, on screens wide enough for it to be a column |
| API key and base URL | The same panel the AI dialogs use — see below |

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

This path has **no server component**. The key is entered in the dialog and put
directly on the request to the API — it never reaches a WebScore backend, no
hosted function holds an Anthropic key, and nothing is proxied. That is the
whole point of the feature, and it is also its main caveat: browser storage is
readable by any script running on the origin, so use a key you are willing to
revoke. The dialog says so, and offers **Forget key**.

By default the key is remembered in `localStorage`. Ticking **Keep the key only
for this tab** moves it (and the base URL) to `sessionStorage` instead, which the
browser clears when the tab closes — the safer choice on a shared computer.

| Stage | Where | File |
| --- | --- | --- |
| Key and endpoint | Browser `localStorage` or `sessionStorage` | `src/stores/ai-key.ts` |
| Prompt → notation | Anthropic API, called from the page | `src/lib/ai-compose.ts` |
| Arrangement planning | Anthropic API, called from the page | `src/lib/ai-arrange.ts` |
| Request, schema, response parsing | Shared with the audio path | `src/lib/ai-score.ts` |
| Notation → `Score` | Browser, deterministic | `src/core/ai-notation.ts` |

The same key and the same notation contract drive **AI arranges** and **AI
writes the notation** in the transcription dialog — see
[How much the AI does](#how-much-the-ai-does).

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
