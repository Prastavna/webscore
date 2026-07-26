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
| Arrangement decisions | Supabase Edge Function → Claude *(optional)* | `supabase/functions/arrange-score/` |
| Notes → `Score` | Browser, deterministic | `src/core/arrange.ts` |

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
- **Drum kits are not offered.** Basic Pitch detects pitch, not percussion.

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
