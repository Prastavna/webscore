# Audio transcription

Turn a recording into notation in the browser, and see what the optional AI step does.

**Ctrl+K → "Transcribe a recording".** Drop an MP3/WAV/OGG/M4A/FLAC file, pick
which instruments the score should contain, and the app writes the notation.

The audio itself never leaves the browser — it is decoded and analysed locally,
and no sign-in is required. The optional AI steps send a *description* of what
was detected, never the recording.

## Pipeline

| Stage | Where | File |
| --- | --- | --- |
| Decode → mono 22050 Hz | Browser (`OfflineAudioContext`) | `src/core/audio.ts` |
| Audio → note events | Browser ([Basic Pitch](https://github.com/spotify/basic-pitch-ts) on TensorFlow.js) | `src/core/transcribe.ts` |
| Audio → drum hits | Browser, band-wise onset detection + timbre classifier | `src/core/drums.ts` |
| Arrangement decisions | Selected provider, called from the page with your key *(optional)* | `src/lib/ai-arrange.ts` |
| Notes + hits → `Score` | Browser, deterministic | `src/core/arrange.ts` |
| *or* detected notes → notation | Selected provider, called from the page with your key *(optional)* | `src/lib/ai-transcribe.ts` |
| Notation → `Score` | Browser, deterministic | `src/core/ai-notation.ts` |

Selecting only a drum kit skips the pitch model entirely — it is the slow half of
the pipeline, and none of its output would be used.

## How much the AI does

The dialog offers three levels, because "let AI handle it" means two quite
different things here.

| Mode | What the model decides | Needs |
| --- | --- | --- |
| **Built-in arranger only** | Nothing — no request is made | — |
| **AI arranges** | Key, time signature, tempo, part roles, octave placement, title. Never notes. | Your own provider key |
| **AI writes the notation** | The notes themselves, rewritten from the detected material | Your own provider key |

**AI arranges** is the original behaviour: all note math stays deterministic, so
a bad response can shift a part by an octave but cannot invent pitches. It uses
the same in-browser BYOK call as the other AI paths; with no provider configured, or if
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

Two things to be clear about. **The model never hears the audio** — WebScore sends
the *detectors' output* as text, never the recording; the result is bounded by how
good the detection was. And the note math
is still not the model's job: it emits the same notation strings as the compose
path and `src/core/ai-notation.ts` owns every tick.

### Length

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

## Notation constraints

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

## Drums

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

## The model file

`public/models/basic-pitch/` is vendored from the `@spotify/basic-pitch`
package (~900 KB) and fetched on first use. Basic Pitch and TensorFlow.js are
loaded via dynamic `import()`, so they stay out of the main bundle.

If the package is upgraded, refresh the model:

```sh
cp node_modules/@spotify/basic-pitch/model/* public/models/basic-pitch/
```
