# WebScore

WebScore is a notation and tab editor that runs in a browser tab. Open it, pick
an instrument, write with the keyboard, hear it back, and take the score away as
a file. There is no install, no account and no upload in the path from a blank
page to a saved piece.

**Try it:** <https://prastavna.github.io/webscore/>

It is built for the first ten minutes of an idea rather than for engraving:
guitar and bass with linked tab, piano and organ grand staves, a percussion
staff with a full kit, voice parts with lyrics, strings, winds and brass written
the way their players read them. Write a riff, a groove, a two-hand sketch, a
short quartet or a march, hear it played back, loop the hard bar at half speed,
mix the parts, select a phrase and copy it to another part, ask an AI model to
reharmonize or simplify just that selection, play it in from a MIDI keyboard, or
hand it to another program as MusicXML. Export a WAV, print pages a bandmate can
read, or install the app and keep working offline. The editor is deliberately
smaller than a desktop notation suite, and [the roadmap](ROADMAP.md) is honest
about what is still missing.

## What is in it

The first time you open the app it asks what you play, then writes the first
score for that instrument's clef, range and tuning. Every instrument is still
one click away in the rail; the answer only decides where a new score starts.

| Family | Instruments | Entry |
| --- | --- | --- |
| Fretted | Guitar, Bass Guitar, 5-String Bass, Ukulele | Letters, tab frets |
| Keys | Piano, Organ, Synth, Marimba | Letters, chords |
| Percussion | Drum Kit | Drum letters, chords |
| Vocal | Voice | Letters, syllables |
| Strings | Violin, Viola, Cello, Double Bass | Letters, chords |
| Winds | Flute, Clarinet in B♭, Alto Sax in E♭, Tenor Sax in B♭ | Letters, chords |
| Brass | Horn in F, Trumpet in B♭ | Letters, chords |

Piano and organ are two-staff instruments. Fretted parts may override their
tuning string by string and set a capo; the tab follows both. A part reads at
its player's written pitch, and one staff can carry up to four independent
voices. Ties, slurs, dynamics, articulations, lyrics, repeats, endings, a pickup
and bar operations are all in the same model. The [writing guide](docs/writing.md)
covers entry, expression, selection and form in detail.

Practice and output are part of the same page. The transport plays from the
caret, loops a bar or the selected bars, counts in, clicks the beat and runs at
50–120% without touching the notation. A mixer mutes, solos and levels each
part; chord symbols drive a lead-sheet or bar-by-bar chart; a range can be
copied across parts or handed to AI; a score renders to stereo WAV or one file
per part. In a production build the app installs as a PWA and opens without a
network. A tour, a sample band score, searchable help and opt-in local
diagnostics make the first ten minutes easier.

On a phone or tablet, an on-screen piano, fretboard or drum pad writes notes
directly, a double-tap on a staff writes the pitch at that height, and a long
press selects a range. Light, Dark and System themes follow the device; the
score sheet stays white so the notation and print do not change.

## It keeps your work

The score is saved on this device, not in a tab that a crash can erase. Edits
mark the score **Unsaved**, then autosave to IndexedDB after a short pause;
`Ctrl/Cmd+S` writes immediately. A clean close is remembered; an unclean one
offers **Restore** or **Discard** on the next load.

`Ctrl/Cmd+K → Open a saved score` is the local library: search, sort and filter
by title, tags, folders and instruments; open, rename, duplicate or delete. No
account is involved. **Back up every score** writes the whole collection, tags
and folders included, to one JSON file; **Restore a backup** adds the records
that are missing and never overwrites one already here. A single score can still
travel as a `.webscore` file.

Cloud is optional. A build with Supabase configured offers Google sign-in, an
explicit **Save to your account** command, per-score opt-in, conflict handling,
version history and account export/delete. A build without it keeps every local
feature and says “cloud sync is not configured” rather than failing to boot.
Local autosave is always the primary save. The remote path is implemented but
has not been exercised against a live project in this repository's current
state.

A component error or a failed module load swaps the editor for a recovery
screen with **Export draft**, **Reload** and **Copy error details**. The error
is also kept in a bounded local log with secrets redacted; nothing is uploaded.
**Settings → Privacy and diagnostics** shows it and holds the opt-in switch for
anonymous action counts. No analytics endpoint ships with the app.

## Files and output

| Format | Use it for |
| --- | --- |
| `.webscore` | The exact project: parts, staves, voices, kits, tuplets, graces, tunings, lyrics, expression, chord symbols, form, layout and mix |
| MusicXML | Opening the score in a notation program, with staves, voices, transposition, lyrics, tuning, drums, chord symbols and form |
| MIDI | A DAW, sequencer or hardware module, with voices merged, dynamics applied, repeats expanded and drums on channel 10 |
| WAV | A stereo mix or one file per part, rendered offline with the built-in voices and any sampled kits already cached |
| SVG / PNG | A scalable or high-resolution picture of the drawn score |
| Print / Save as PDF | Paper or a PDF, with page size, margins, systems per page, a title block and page numbers |
| Chart view | A lead sheet or chord chart in the part's written key |

`.webscore` is the native file and the only lossless one. MusicXML and MIDI keep
what those formats and this model have in common, not the whole project.
SVG/PNG capture the drawing, not the masthead. Print crops that drawing into
real pages without re-engraving the music; the browser's print dialog makes the
PDF. There is no MP3 and no share link — the file is the distribution path. The
[user guide](docs/user-guide.md) has the detail on what each format preserves.

## Documentation

- [User guide](docs/user-guide.md) — how to write, save, export and troubleshoot.
- [Writing](docs/writing.md) — entry, voices, expression, selection and form.
- [Audio transcription](docs/transcription.md) — the on-device pipeline and its
  limits.
- [Sound kits](docs/sound.md) — sampled kits, the synth fallback and their hosts.
- [MIDI](docs/midi.md) — playing in, recording, routing and `.mid` files.
- [MIDI compatibility](docs/midi-compatibility.md) — the hardware test matrix,
  empty until someone runs it.
- [Settings](docs/settings.md) — the preferences stored in this browser.
- [AI, with your own key](docs/ai.md) — composition, selection editing and the
  notation contract.
- [Architecture](docs/architecture.md) — the model, renderer, persistence, AI
  boundary and CI.
- [Contributing](CONTRIBUTING.md) — setup, checks, style and invariants.
- [Privacy](docs/privacy.md) — what stays in the browser and what does not.
- [Accessibility](docs/accessibility.md) — the accessibility audit and its limits.
- [Roadmap](ROADMAP.md) — where the product is going, and what is not here yet.

## Development

`vp install` sets up the project. `vp check` formats, lints and type checks;
`vp test run` runs the unit tests; `vp run build` makes the production build;
`vp run test:e2e` drives the real app. CI runs the same gates and deploys from
`main`. [CONTRIBUTING.md](CONTRIBUTING.md) has the conventions and the
invariants that are easy to break.

## License

Copyright © 2026 Prastavna.

WebScore is free software under the [GNU Affero General Public License,
version 3 only](LICENSE). You may run, study, change and share it under those
terms. Third-party components keep their own licenses; see
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
