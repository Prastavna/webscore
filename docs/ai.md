# AI, with your own key

Composition, selection editing and arrangement planning with a provider you
choose.

**Ctrl+K → "Write a score with AI".** Describe the music, optionally pick
instruments and a length, and the selected model writes the score.

This path has **no server component**. The provider, model, endpoint and key are
entered in the dialog, or in **Settings → AI**, and put directly on the request
to that provider — it never reaches a WebScore backend, no hosted key exists,
and nothing is proxied. That is the whole point of the feature, and it is also
its main caveat: browser storage is readable by any script running on the
origin, so use a key you are willing to revoke. The panel says so, and offers
**Forget key**.

By default the settings are remembered in `localStorage`. Ticking **Keep this
only for this tab** moves them (provider, model, base URL and key) to
`sessionStorage` instead, which the browser clears when the tab closes — the
safer choice on a shared computer. Changing provider clears the key rather than
carrying a key from one service to another.

| Stage | Where | File |
| --- | --- | --- |
| Provider, model and key | Browser `localStorage` or `sessionStorage` | `src/stores/ai-key.ts` |
| Presets, protocols and model resolution | Browser | `src/lib/ai-provider.ts` |
| Prompt → notation | Selected provider, called from the page | `src/lib/ai-compose.ts` |
| Selection request → notation/chords | Selected provider, called from the page | `src/lib/ai-selection.ts` |
| Arrangement planning | Selected provider, called from the page | `src/lib/ai-arrange.ts` |
| Request, notation guide, response parsing | Shared with the audio path | `src/lib/ai-score.ts` |
| Notation → `Score` | Browser, deterministic | `src/core/ai-notation.ts` |

The same provider settings and notation contract drive **AI arranges** and
**AI writes the notation** in the transcription dialog — see
[How much the AI does](transcription.md#how-much-the-ai-does).

**Edit the selection with AI** (`Ctrl/Cmd+Shift+A`) is the smaller, more useful
path: reharmonize bars 9–16, suggest chords, simplify a rhythm, continue a
phrase, fix a transcription, add a countermelody, vary a drum groove, suggest
lyric stresses or voice a chord. The request contains the selected bars and one
bar either side, never the file. The preview lists every changed bar, parser
warnings and an approximate token count; accepting replaces only the selection
in one undo step. Part doubling is deterministic and sits beside it in the
Parts commands.

## Choosing a provider

Every provider funnels through one of four wire protocols, chosen by the preset
in settings:

| Protocol | Covers |
| --- | --- |
| `openai` | OpenAI |
| `anthropic` | Anthropic |
| `google` | Google Gemini |
| `openai-compatible` | Any endpoint with `/chat/completions` |

Presets ship for OpenAI, Anthropic, Google Gemini, OpenRouter, Groq, DeepSeek,
Mistral, xAI, Together, Fireworks, Cerebras, Perplexity, Nebius, Hyperbolic,
Novita, Ollama, LM Studio, llama.cpp and vLLM. Anything not listed works through
**Custom (OpenAI-compatible)** by pasting a base URL. Adding a preset for an
existing protocol is one entry in `src/lib/ai-provider.ts`.

- **Provider** picks the preset and therefore the protocol and default endpoint.
- **Model** is a free-text model id. Each preset shows a few suggestions, but
  any id that provider accepts works.
- **Base URL** is normally left blank. An override is useful for a gateway,
  proxy or local server; it must speak the preset's protocol.
- **API key** is sent on the request. Local runtimes such as Ollama, LM Studio,
  llama.cpp and vLLM accept any bearer, so the field can be left empty.

### CORS is the real constraint

Calling a provider directly from a browser is not the same as calling it from a
server. The provider must send permissive CORS headers or the browser blocks the
request before it leaves the page.

- **OpenAI, Anthropic, Google, OpenRouter and Groq** work directly. Anthropic
  needs the `anthropic-dangerous-direct-browser-access` header, which WebScore
  sets automatically.
- **Local runtimes** need to be told to accept browser origins — for example
  `OLLAMA_ORIGINS="*"` for Ollama, or `--allowed-origins` for vLLM.
- **Some providers block browser origins entirely.** They cannot be used without
  a proxy, and no client-side change will fix it. The error message says when a
  failure looks like CORS rather than a bad key or model.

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

## JSON replies

The prompts ask for one JSON object and spell out its shape. That is deliberate:
not every provider supports native structured outputs, and a local server may
not implement them at all. `extractJson` in `src/lib/ai-score.ts` also tolerates
a reply wrapped in a markdown fence or a sentence, so the same code path works
against a fully featured API and a minimal OpenAI-compatible server.

## Using a custom endpoint

For an **OpenAI-compatible** endpoint, choose **Custom (OpenAI-compatible)** and
put the base URL that precedes `/chat/completions` in **Base URL**. For an
**Anthropic-shaped** proxy, keep the Anthropic preset and override **Base URL**
instead; the request still uses the Messages format.

```
Base URL   http://127.0.0.1:8787
Key        sk-local-…
```

The endpoint must allow cross-origin requests from the page. A local server
usually permits loopback origins out of the box; a deployed front end needs the
origin added to the server's CORS list.
