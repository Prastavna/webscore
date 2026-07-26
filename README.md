# Vue 3 + TypeScript + Vite

This template should help get you started developing with Vue 3 and TypeScript in Vite. The template uses Vue 3 `<script setup>` SFCs, check out the [script setup docs](https://v3.vuejs.org/api/sfc-script-setup.html#sfc-script-setup) to learn more.

Learn more about the recommended Project Setup and IDE Support in the [Vue Docs TypeScript Guide](https://vuejs.org/guide/typescript/overview.html#project-setup).

## Audio transcription

**Toolbar → Transcribe audio.** Drop an MP3/WAV/OGG/M4A/FLAC file, pick which
instruments the score should contain, and the app writes the notation.

Everything except the optional AI arranging step runs in the browser — audio is
never uploaded, and no sign-in is required.

### Pipeline

| Stage | Where | File |
| --- | --- | --- |
| Decode → mono 22050 Hz | Browser (`OfflineAudioContext`) | `src/core/audio.ts` |
| Audio → note events | Browser ([Basic Pitch](https://github.com/spotify/basic-pitch-ts) on TensorFlow.js) | `src/core/transcribe.ts` |
| Audio → drum hits | Browser, band-wise onset detection + timbre classifier | `src/core/drums.ts` |
| Arrangement decisions | Supabase Edge Function → Claude *(optional)* | `supabase/functions/arrange-score/` |
| Notes + hits → `Score` | Browser, deterministic | `src/core/arrange.ts` |

Selecting only a drum kit skips the pitch model entirely — it is the slow half of
the pipeline, and none of its output would be used.

The AI step only chooses **key, time signature, tempo, part roles, octave
placement and title**. It never returns notes — all note math is deterministic,
so a bad model response can shift a part by an octave but cannot invent pitches.
If the function is not deployed, transcription falls back to the built-in
analysis and carries on.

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
