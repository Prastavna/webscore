# AI, with your own key

Composition, selection editing and arrangement planning with a key you own.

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
[How much the AI does](transcription.md#how-much-the-ai-does).

**Edit the selection with AI** (`Ctrl/Cmd+Shift+A`) is the smaller, more useful
path: reharmonize bars 9–16, suggest chords, simplify a rhythm, continue a
phrase, fix a transcription, add a countermelody, vary a drum groove, suggest
lyric stresses or voice a chord. The request contains the selected bars and one
bar either side, never the file. The preview lists every changed bar, parser
warnings and an approximate token/USD estimate; accepting replaces only the
selection in one undo step. Part doubling is deterministic and sits beside it in
the Parts commands.

## The model does not emit notes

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

## Using a custom endpoint

The dialog's **Base URL** field accepts anything that speaks the Anthropic
Messages API, so a local proxy such as
`subscription-to-api` works in place of a billed key:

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
