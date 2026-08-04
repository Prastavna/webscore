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
| Arrangement decisions | Supabase Edge Function → Claude *(optional)* | `supabase/functions/arrange-score/` |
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
| **AI arranges** | Key, time signature, tempo, part roles, octave placement, title. Never notes. | Deployed `arrange-score` function |
| **AI writes the notation** | The notes themselves, rewritten from the detected material | Your own API key |

**AI arranges** is the original behaviour: all note math stays deterministic, so
a bad response can shift a part by an octave but cannot invent pitches. If the
function is not deployed, transcription falls back to the built-in analysis and
carries on.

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

### Deploying the AI arranger (optional)

```sh
bunx supabase secrets set ANTHROPIC_API_KEY=sk-ant-...
bunx supabase functions deploy arrange-score --no-verify-jwt
```

`--no-verify-jwt` keeps transcription usable without signing in. Without this
function deployed, the app shows "AI arranger unavailable" and uses the built-in
arranger.

## AI composition (bring your own key)

**Ctrl+K → "Write a score with AI".** Describe the music, optionally pick instruments
and a length, and Claude writes the score.

This path has **no server component**. The key is entered in the dialog, kept in
`localStorage`, and put directly on the request to the API — it never reaches a
WebScore backend, Supabase, or the `arrange-score` function. That is the whole
point of the feature, and it is also its main caveat: `localStorage` is readable
by any script running on the origin, so use a key you are willing to revoke. The
dialog says so, and offers **Forget key**.

| Stage | Where | File |
| --- | --- | --- |
| Key and endpoint | Browser `localStorage` | `src/stores/ai-key.ts` |
| Prompt → notation | Anthropic API, called from the page | `src/lib/ai-compose.ts` |
| Request, schema, response parsing | Shared with the audio path | `src/lib/ai-score.ts` |
| Notation → `Score` | Browser, deterministic | `src/core/ai-notation.ts` |

The same key and the same notation contract drive **AI writes the notation** in
the transcription dialog — see [How much the AI does](#how-much-the-ai-does).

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
