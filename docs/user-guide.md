# WebScore user guide

WebScore is a notation and tab editor that runs in a browser tab. You write with
the keyboard, hear the score back, and keep it on your own device. No account,
installation or upload is required.

This guide describes the current M2 feature set: nine instruments, a piano
grand staff, lyrics, alternate tunings and a fuller drum kit, and a local-first
file you own. Where something is deliberately not built yet, it says so rather
than describing a feature that is not there.

## Getting started

Open the app. The first time, a **What do you play?** dialog asks you to pick an
instrument before you write anything. The cards are grouped by the families in
the instrument registry:

- **Fretted** — Guitar, Bass Guitar, 5-String Bass or Ukulele, each with a staff
  and a tab stave.
- **Keys** — Piano, on a grand staff: a treble staff for the right hand and a
  bass staff for the left.
- **Percussion** — Drum Kit, a percussion staff with sixteen voices.
- **Vocal** — Voice, a treble staff with a lyric line.
- **Melodic** — Violin or Flute, both on a treble staff.

Click a card, then **Use this instrument**. The choice is remembered in this
browser and is not asked again. **Skip for now**, the close button, `Esc`, or a
click outside the dialog all skip it; the fallback is Guitar.

Choosing an instrument sets what a **new** score starts as. If the score on
screen is still empty, it is rewritten for your answer; if it already has notes,
it is left alone. You can change the choice later in two places:

- **Settings** (`Ctrl/Cmd+,`) changes the default used by new scores and by the
  rail's Add picker.
- **Rail → Parts → Instrument** changes the instrument of the part you are
  editing.

Every instrument is also one click away in the rail. A new score begins with a
single empty part; press `A`–`G`, or click a staff to place the cursor and
then type. On a piano part, click the staff you mean to write on. On a voice
part, write the notes first and add the syllables afterwards.

## The screen

- The **masthead** holds the score title and composer, the save status, the
  command palette, the keyboard map, settings, and — only when cloud is
  configured — a sign-in control.
- The **side rail** holds the parts, the score settings, the next note's length,
  and MIDI input. On a narrow screen it sits across the top.
- The **score** is the staves and, for fretted instruments, the linked tab
  stave. A piano draws two staves joined by a brace. Lyrics, when a part has
  them, sit under its staff. Clicking a note selects it; clicking a staff also
  chooses that hand; clicking past the last note, or in an empty bar, puts the
  cursor at the append position.
- The **status bar** says which part and bar/beat you are on, what is selected,
  and what length the next note will be.
- The **splitter** between rail and score can be dragged, or focused and moved
  with the arrow keys. `Home` and `End` go to the narrowest and widest, `Enter`
  or `Space` resets it, and double-clicking resets it too.

## Writing notes

The cursor is an insertion point. A new note replaces the event under the
cursor, or is appended when the cursor is at the end of the selected staff.
After a note is written the cursor advances, so you can keep typing.

### Pitched instruments

| Key | What it writes |
| --- | --- |
| `A`–`G` | A natural note in the octave nearest the previous note |
| `Shift` + `A`–`G` | The same note added to the previous event as a chord |
| `2`–`7` | Note length: 1/32, 1/16, 1/8, 1/4, 1/2, whole |
| `.` | Toggle the dot (adds half the note's length again) |
| `R` | A rest of the armed length |
| `Delete` / `Backspace` | Delete the selected event |
| `↑` / `↓` | Transpose the selected note by a semitone |

The first note uses the instrument's default register; each later letter is
placed in the octave closest to the note before it. There is no separate
sharp/flat key: use `↑` and `↓` for accidentals. The key signature decides how
the staff spells the result.

Changing the duration or dot while an existing note is selected also changes
that note. Chords are simultaneous notes in one event — a staff still has one
rhythmic line, not independent voices.

### Grand staff and hands

Piano is written on two staves joined by a brace: treble above for the right
hand, bass below for the left. Each staff has its own timeline, so a whole note
in one hand can sit against four quarters in the other. Measures still line up
across the system, and playback starts both hands together.

Choose which hand you are writing:

- Click the staff you want. The cursor moves to that hand.
- Use **Rail → Parts → Staff** and pick **Treble** or **Bass**.
- Press `Alt+Shift+↑` for the upper staff or `Alt+Shift+↓` for the lower one.

The hand keys do nothing on a one-staff part, and the commands are disabled
rather than switching to a hand that does not exist. Writing, deleting,
transposing and moving all apply to the selected hand only; the other hand is
untouched.

### Fretted instruments and tab

Guitar, Bass Guitar, 5-String Bass and Ukulele show a notation staff and a tab
stave. The 5-string bass adds a low B string. The ukulele has four reentrant
GCEA strings, so its fourth string sounds the high G above the third.

On the tab:

- Plain digits `0`–`9` write frets on the selected string; if no string is
  selected the app uses a middle string.
- Type a second digit quickly (within about 0.6 s) for frets 10–24.
- `Shift` + a duration digit (`2`–`7`) sets the note length, because plain
  digits are frets here.
- `Ctrl/Cmd+↑` and `Ctrl/Cmd+↓` move the selected note to the string above or
  below while keeping its pitch.
- Chords are written the same way as on other instruments: `Shift` + a letter,
  or a MIDI chord. The app picks free strings so the shape stays playable.

The tab stave follows the part's tuning: six lines by default, five for the
5-string bass, four for the ukulele, and as many lines as the tuning names.

#### Tunings and capo

Every fretted part can depart from its factory tuning:

- **Rail → Parts → Tuning** lists every string, numbered from 1 at the highest.
  Type a note name such as `E4` or `B3`, or a MIDI number, and press `Enter` or
  leave the field. A field that cannot be read is put back rather than guessed
  at.
- The refresh button beside a string restores that string to the instrument's
  factory note. **Factory tuning** restores all of them.
- **Capo** in the same section takes a fret from 0 to 12. A written fret is
  counted from the capo, and a string sounds its open note plus the capo.

Changing the tuning or capo re-fingers the existing notes so they keep their
sounding pitch; a note with no playable position keeps its pitch but loses its
tab position. The palette also has **Set the tuning…**, **Reset the tuning to
factory**, **Move the capo up a fret** and **Move the capo down a fret**.

### Lyrics

A voice part carries one syllable per note, on up to four verse lines. Write
the melody first, then select a note and use **Rail → Parts → Lyrics**:

- Choose **Verse 1** to **Verse 4**.
- Type the syllable in the field and press `Enter` or leave the field.
- Tick **Hold through next notes** for a melisma. The syllable is drawn once
  and an extender line carries it across the following notes.

The palette has **Set the lyric on this note**, which asks for the text and
writes verse 1, and **Clear the lyric**, which removes verse 1 from the selected
note. Lyrics sit under the staff, with verse 1 nearest it and later verses
stacked below.

There is one syllable per event per verse. Hyphenation and word grouping are
not automatic: “ho-ly” is two notes with two entries. MusicXML export infers
the `begin`/`middle`/`end` syllable hints from the neighbouring notes and
import reads `<text>` plus melisma extenders.

### Drum kit

A drum part ignores `A`–`G` as pitches and uses its own letter map:

| Key | Voice | Key | Voice |
| --- | --- | --- | --- |
| `K` | Kick | `C` | Crash |
| `S` | Snare | `V` | Crash 2 |
| `X` | Cross-Stick | `N` | China |
| `I` | Rimshot | `P` | Splash |
| `H` | Hi-Hat | `D` | Ride |
| `O` | Open Hat | `W` | Ride 2 |
| `T` | Hi Tom | `B` | Ride Bell |
| `M` | Mid Tom | | |
| `F` | Floor Tom | | |

`Shift` + a drum letter adds the hit to the previous event, so `K` then
`Shift+H` writes a kick and hi-hat together. `↑` and `↓` cycle the selected hit
through all sixteen voices.

Several voices share a staff position: snare, cross-stick and rimshot all sit
on C5; hi-hat and open hat on G5; crash and splash on A5; crash 2 and China on
B5; ride, ride 2 and ride bell on F5. The position is a reading aid, not the
whole identity — each note keeps its exact voice and General MIDI number, so
`.webscore`, MIDI and MusicXML preserve the distinction.

Sampled kits map only the voices they have. A voice a kit lacks falls back to
the built-in synth rather than going silent. Common extra pads from a larger
kit are folded onto the voice they are notated as, and a pad with no place on
the staff is ignored rather than guessed at.

### Triplets, grace notes and tremolo

The score model carries triplets, grace notes and tremolo, and the renderer and
`.webscore` file preserve them. The editor has no command that adds them by
hand: they arrive from a MIDI take or an imported file, and `.webscore`
round-trips them exactly. MusicXML import reads triplets but skips grace notes
and cues.

## Moving around

| Key | Action |
| --- | --- |
| `←` / `→` | Select the previous / next event |
| `Home` / `End` | Jump to the start / end of the current staff |
| `PageUp` / `PageDown` | Jump to the previous / next bar |
| `[` / `]` | Select the part above / below (wraps around) |
| `Alt+Shift+↑` / `Alt+Shift+↓` | Select the upper / lower staff on a two-staff part |
| `Esc` | Close a dialog, leave a text field, or return focus to the score |

Clicking a note or a bar also moves the cursor; clicking a staff chooses that
hand. The status bar names the part, bar and beat so the caret is never the
only clue.

## Parts

Each part has one instrument, one or two staves (piano has two), plus a linked
tab stave for fretted instruments, its own notes, and its own sound.

- **Add** — choose an instrument in the rail's Add picker and press **Add**, or
  use `Ctrl/Cmd+K → Add Guitar` (and so on). The new empty part goes at the
  bottom and becomes selected.
- **Select** — click a part row, or press `[` / `]`.
- **Rename** — double-click the row, type, and press `Enter` (or click away).
  `Esc` cancels. An empty name is refused. The palette also has **Rename the
  selected part**, which uses a prompt.
- **Reorder** — hover or focus a row and use its up/down buttons, press
  `Alt+↑` / `Alt+↓` while the row has focus, or use **Move the selected part
  up/down** in the palette. The cursor follows the part, not the slot.
- **Duplicate** — the copy button (or the palette) copies the part's notes and
  sound into a new part directly below, named `Guitar 2`, `Guitar 3`, and so on.
- **Change instrument** — use **Rail → Parts → Instrument**. Before changing,
  the app says what will happen to the existing notes and staves: drum hits may
  be re-read as pitches or the reverse, notes outside the new instrument's range
  are counted, tab positions may be re-fingered or cleared, a piano gains an
  empty bass staff, and a lower staff with music in it is kept even when the new
  instrument has only one. An empty extra staff is dropped. The notes are kept;
  cancelling puts the control back.
- **Remove** — the row's close button (or the palette) asks first. A score must
  keep at least one part, so the last one cannot be removed.

All of these part operations are undoable.

### Sound kits

Each part chooses its own sound with **Rail → Parts → Sound for …**. The
default is **Built-in**, the offline synth that needs no download. Other kits
are sampled and download the first time they are used; the rail says roughly
how large they are and shows loading progress. If a kit will not load, playback
falls back to the built-in synth rather than going silent.

A kit is a sound, not a transposition: choosing Cello on a violin part plays
cello samples at the written pitch and does not change the staff or range. The
kit is stored with the score, travels with `.webscore`, and is undoable. The
last kit you chose for an instrument is remembered locally as the starting
point for the next part of that instrument.

## Score settings

The rail's **Score** section holds the settings that belong to the music:

| Setting | Range |
| --- | --- |
| Tempo | 20–400 BPM |
| Time signature | 4/4, 3/4, 2/4, 6/8, 12/8 |
| Key | A♭, E♭, B♭, F, C, G, D, A, E major |

The title and composer live in the masthead. They commit on `Enter` or when the
field loses focus, so typing a name is one undo step rather than one per letter.
Tempo, time signature, key, title and composer are all undoable.

### Undo and redo

- `Ctrl/Cmd+Z` undoes; `Ctrl/Cmd+Y` or `Ctrl/Cmd+Shift+Z` redoes.
- The last 100 score snapshots are kept in memory for the session.
- Undo labels say what will change: **Undo: Rename the score**, **Undo: Change
  the sound**, **Undo: Move the part**, and so on. The palette shows the same
  label.
- Opening another score, starting a new one, loading an example or importing a
  file is itself an undo step, so `Ctrl/Cmd+Z` can bring the previous score
  back. Restoring a crashed draft is not an undo step.

Cursor movement and selection are not part of undo history.

## It keeps your work

WebScore saves locally by default. The local path needs no account; optional
cloud saving is separate, explicit and never automatic.

- Every edit marks the score **Unsaved**, then writes it to this browser's
  IndexedDB after a short pause (about 0.8 seconds). The masthead shows
  **Saved**, **Saving…** or **Unsaved**.
- `Ctrl/Cmd+S` (**Save now**) writes to this device immediately through the same
  local path. It never uploads the score.
- When cloud is configured and you are signed in, `Ctrl/Cmd+K → Save to your
  account` copies the current score to your account. It creates a cloud row or
  updates the one this score came from; local autosave keeps running.
- Switching tabs or hiding the page flushes pending work. Closing the tab warns
  only when something is still unsaved.
- **Saved** means saved on this device. A cloud copy is a separate, explicit
  action.

### The local library

`Ctrl/Cmd+K → Open a saved score` lists the records on this device, newest
first, with the time each was updated. Each row can be:

- **Opened** — replaces the editor's score; `Ctrl/Cmd+Z` can bring the previous
  one back.
- **Renamed** — renames the record and the score title together.
- **Duplicated** — creates a copy named `… (copy)`.
- **Deleted** — asks first. Deleting the score that is open leaves its notes on
  screen but detaches them from storage; they are **Unsaved** until the next
  edit creates a new record.

There is no search, sort control, folder or tag system yet.

### Where the data lives

Scores live in the browser's IndexedDB database `webscore`, in an object store
called `scores`. Small preferences and the pointers to the last score and the
clean-close flag live in `localStorage`. Clearing the site's data in the
browser erases all of it, so export a `.webscore` file for anything you want to
keep. Private or restricted browsing modes can refuse storage; the app keeps
working in memory but warns that it could not autosave.

### Crash recovery

If the tab closes unexpectedly, the next load shows a banner: **WebScore closed
unexpectedly. Restore “…”?** with **Restore** and **Discard**.

- **Restore** puts the saved draft back and marks it saved.
- **Discard** starts a blank score and forgets the last-score pointer. The
  record is not deleted; it is still in the local library.
- The record is left untouched until you answer, and the banner is a banner
  rather than a modal so you can keep working without answering it.
- A clean close shows no prompt.

## Files and output

All file actions are in the command palette (`Ctrl/Cmd+K`).

| Format | What it is for | What it preserves |
| --- | --- | --- |
| **`.webscore`** | Backup, moving a score, the exact project file | The whole model: title, composer, tempo, time, key, parts, staves, kits, notes, chords, rests, dots, triplets, grace notes, tremolo, alternate tunings, capo, lyrics and all sixteen drum voices, tab string/fret positions |
| **MusicXML** | Opening the score in Sibelius, Dorico, MuseScore and similar | Staff notation including grand-staff parts as two staff lanes, parts, chords, rests, dots, triplets, tab string/fret, tuning and capo, lyrics, drums as unpitched notes with their exact voice, tempo/time/key; grace notes and tremolo on export only |
| **MIDI** | A DAW, sequencer, sampler or hardware module | Pitches and exact tick timing at 480 PPQ, one track per part with its staves merged, GM programs from the kit, drums on channel 10 with their exact GM voice |
| **SVG** | A scalable picture for a page, slide or another app | The drawn staves, notes, tab, lyrics and part names; white paper background; selection colour turned back to ink |
| **PNG** | A high-resolution picture | The same drawing at 2× the on-screen size, with the notation fonts embedded when they can be fetched |
| **Print / Save as PDF** | Paper or a PDF to send | The score plus the title/composer block, with the editor hidden |

### `.webscore`

**Export .webscore file** writes JSON with a `schemaVersion` (currently 2), the
app name, a timestamp and the score. It is the only lossless format.
**Import .webscore file** accepts the wrapped file or a bare score, validates
it, and refuses a file from a newer schema with a readable message. A malformed
field is named in the error rather than opening a half-drawn score.

Version-1 files still open. Their flat event list becomes the part's first
staff, and a piano part gains an empty bass staff. The current format
round-trips staves, per-part tuning and capo, lyrics on every event, and all
sixteen drum voices.

The crash screen's **Export draft** downloads the same kind of JSON as
`webscore-draft-YYYY-MM-DD.json`; the `.webscore` import picker accepts
`.json`, so the draft can be brought back in.

### MusicXML

Export is a full `score-partwise` document. A multi-staff part exports as one
`<part>` with numbered staves: `<staves>`, a `<staff>` on each note, and a
`<backup>` of one bar between staff lanes, so a piano grand staff stays two
staves. Lyrics export as `<lyric>` with verse numbers and an `<extend/>` for a
melisma; fretted parts write `<staff-details>` with `<staff-tuning>` and
`<capo>`; drums name each used voice in the part list with its
`<midi-unpitched>` number, and each hit carries `<instrument>` and a cross
notehead where the voice has one. Pitched notes are written at staff pitch:
guitar and bass export an octave above sounding, and import subtracts that
displacement again.

Import is best effort and supports `score-partwise` only; it guesses each
part's instrument from its name, reads notes, chords, rests, durations, key,
time, tempo and tab positions, routes notes to the staff named in `<staff>`,
and reads lyrics, tuning, capo and each drum's MIDI voice. It skips grace notes
and cues. Tremolo is written on export but not read on import. Ties, multiple
voices and dynamics do not exist in the model, so they cannot round-trip. Use
`.webscore` for a backup and MusicXML to move the music into another notation
program.

### MIDI

Writing is exact: the model already counts at 480 PPQ, a legal MIDI division.
Format 1 keeps one track per part, and a part's staves are merged by absolute
tick rather than played one staff after another. Program changes come from the
chosen kit, and percussion is pinned to channel 10 with its exact GM voice.
Velocity is fixed because the score has no dynamics.

Reading is quantized through the same path as a played-in take. A format 0 file
is split by track and channel; leading rests are trimmed by whole bars; SMPTE-
timed files and files with no header, timebase or notes are refused with a
message. A humanised performance is straightened to the nearest grid, and a
detached note becomes a note plus a rest.

### Images and paper

SVG and PNG capture the drawn score, not the masthead. The title/composer block
is added only for printing. There are no page size, margin, systems-per-page,
page number or “fit to page” controls: print output is whatever the browser
makes of the on-screen score. Choose **Save as PDF** in the browser's print
dialog to make a PDF.

## Playback

Press `Space` or the status bar's **Play**. Playback starts from the top, draws
a playhead down the whole system, and stops at the end. A grand staff's two
hands play together rather than one after the other. There is no loop,
play-from-cursor, count-in for normal playback, metronome during playback,
speed control or mixer.

- If the score is empty, the app says there is nothing to play.
- If the browser blocks audio, click anywhere on the page and press Play again.
  Browsers require a gesture before sound.
- A sampled kit that is still downloading is given up to 20 seconds; after that
  playback starts anyway, and any sample that is still missing plays on the
  built-in synth while the download continues for next time.
- After transcribing audio, **Play the recording under the score** toggles the
  original recording underneath the notation. It is session-only and is not
  written into the score file.

## MIDI in and out

MIDI needs Web MIDI: Chromium (Chrome or Edge) on a secure origin. Safari has
no Web MIDI, and the app says so instead of failing silently.

- **Connect a MIDI keyboard** in the rail or the palette. Connected inputs are
  listed and can be muted individually; the refresh button re-reads the port
  list for a keyboard that is plugged in but never announced itself.
- **Monitor** makes notes sound as you press them, using the part's kit.
- The **octave** control shifts written notes for a controller that cannot
  reach the register; it applies to pitched parts only, since a drum pad's note
  number names a voice rather than a pitch.
- **Record a take** writes what you play at the cursor. With the click on, the
  click defines the grid and the take is anchored to the count-in downbeat;
  without it, the take starts on your first note and estimates its own tempo.
  The take can be re-read on another grid, have its detected tempo halved or
  doubled, be auditioned, retried or kept.
- **Step entry** writes each note you play at the cursor without recording a
  timed take.
- **Routing and control** narrows input to one channel, routes playback and
  played notes to a MIDI output, and learns a pedal or knob for record, step
  entry, monitoring, click, or octave up/down. Sustain (CC 64) is honoured
  unless deliberately rebound.
- **Play through** sends the score and your notes to a module; the built-in
  sounds can play alongside it or stay quiet. Output latency is kept per port.
- `.mid` import and export are in the File commands described above.

The MIDI paths have been exercised through simulated ports. They have not been
verified against a wide range of real hardware; drum aliases, pedals and latency
figures in particular may need adjustment on your kit.

## Audio transcription

`Ctrl/Cmd+K → Transcribe a recording` turns an audio file into notation.

1. Choose an MP3, WAV, OGG, M4A or FLAC file, up to 10 minutes and 60 MB.
2. Pick the instruments the score should contain. Pitched material is split
   across them; a drum kit uses a separate drum detector.
3. Choose note-detection sensitivity, rhythm grid and tempo (detect it or type
   it).
4. Choose how much AI, if any, should do:
   - **Built-in arranger only** — no AI request; the deterministic arranger
     writes the score.
   - **AI arranges** — Claude chooses key, time, tempo, part roles and octaves;
     the notes stay as detected. Needs your own API key.
   - **AI writes the notation** — Claude rewrites the detected notes as clean
     notation. Needs your own key, and never hears the audio; it reads the
     detector output.
5. Preview the result and accept it into the editor. The recording is kept for
   play-along in this session.

The audio is decoded and analysed in the browser and is never uploaded. Basic
Pitch and TensorFlow.js load lazily, and the model file (about 900 KB) is
fetched on first use. A drums-only score skips the pitch model.

Detection is a starting point. Dense mixes, quiet hi-hats under a snare, and
pitched instruments bleeding into drum detection can all produce hits to
correct with `↑`/`↓` and the drum letters.

## AI, with your own key

Every AI path uses your own Anthropic API key. There is no hosted WebScore key,
no server proxy, and no AI request from the app without a key.

- Add or change the key in any AI dialog, or in **Settings → AI**. The default
  is to keep it in this browser's `localStorage`.
- Tick **Keep the key only for this tab** to move it to `sessionStorage`, which
  the browser clears when the tab closes. This is the safer choice on a shared
  computer.
- **Forget key** removes it. Use a key you are willing to revoke: any script
  running on this origin can read browser storage.
- **Base URL** can point at anything that speaks the Anthropic Messages API,
  such as a local proxy. Leave it blank for Anthropic.
- The key is sent directly from the page to the endpoint; nothing is proxied
  through WebScore.

**Write a score with AI** takes a description, optional instruments and a length
(4, 8, 16, 24 or 32 bars), then previews the title, parts and any corrections
before you accept it into the editor. Accepting is undoable.

There is no selection-scoped AI editing, preview diff, regeneration, AI chord
symbol or lyric writing, or model choice yet.

## Optional cloud

Cloud is optional. The app is local-first, and every local feature works with no
backend configured.

### When cloud is not configured

- **Settings → Cloud** says: “Cloud sync is not configured in this build. Scores
  are saved on this device.”
- The library has only the **This device** tab and says: “Cloud sync is not set
  up in this build. Everything here stays on this device.”
- No sign-in button is offered in the masthead.

### When cloud is configured

- A **Sign in** button appears in the masthead, and Settings offers Google
  sign-in and sign-out.
- The library gains a **Cloud** tab listing scores saved to the signed-in
  account, newest first. A cloud score can be opened or deleted.
- Signing in is optional; the local copy remains the primary save.

### Save to your account

`Ctrl/Cmd+K → Save to your account` is the explicit cloud-save command. It is
separate from **Save now**, and `Ctrl/Cmd+S` always stays local.

| State | What the command shows |
| --- | --- |
| Cloud is not configured | Disabled, with “Cloud sync is not configured in this build” |
| Configured, signed out | Disabled, with “Sign in from Settings first” |
| Configured and signed in | Enabled, with “Copies this score to your account; local autosave still runs” |

Running it writes a new Supabase row when the score is not yet in the account,
and updates the row when the score came from the cloud or has been saved there
before. Local autosave continues throughout, so the device copy and the cloud
copy are independent. There are no share links, embeds or collaboration.

## Keyboard shortcuts

These are the shortcuts the current command registry and keyboard layer
implement. The in-app map (`?`) is the live version and relabels itself for the
selected part.

| Keys | Action |
| --- | --- |
| `Space` | Play / stop |
| `Ctrl/Cmd+Z` | Undo |
| `Ctrl/Cmd+Y` or `Ctrl/Cmd+Shift+Z` | Redo |
| `Ctrl/Cmd+S` | Save now |
| `Ctrl/Cmd+K` | Open the command palette |
| `Ctrl/Cmd+P` | Print / Save as PDF |
| `Ctrl/Cmd+,` | Open settings |
| `?` | Show / hide the keyboard map |
| `←` / `→` | Previous / next event |
| `↑` / `↓` | Transpose a semitone; on drums, previous / next voice |
| `Ctrl/Cmd+↑` / `Ctrl/Cmd+↓` | On tab, move the note to the string above / below |
| `Home` / `End` | Start / end of the current staff |
| `PageUp` / `PageDown` | Previous / next bar |
| `[` / `]` | Previous / next part |
| `Alt+Shift+↑` / `Alt+Shift+↓` | Upper / lower staff on a two-staff part |
| `R` | Write a rest |
| `Delete` / `Backspace` | Delete the selected event |
| `.` | Toggle the dot |
| `2`–`7` | Note length (on tab, use `Shift` + the digit) |
| `A`–`G` | Write a note on a pitched part |
| `Shift` + `A`–`G` | Add the note to the previous event as a chord |
| `K S X I H O T M F C V N P D W B` | Drum voices on a drum part |
| `Alt+↑` / `Alt+↓` | Move a part up / down when a part row has focus |
| `Esc` | Close a dialog, leave a field, or return focus to the score |
| Palette only | Set the lyric on this note (verse 1) |
| Palette only | Clear the lyric |
| Palette only | Set the tuning… |
| Palette only | Reset the tuning to factory |
| Palette only | Move the capo up a fret |
| Palette only | Move the capo down a fret |

On a Mac, the app displays `⌘` where the table says `Ctrl/Cmd`. `Ctrl/Cmd+K`,
`Ctrl/Cmd+S` and `Ctrl/Cmd+,` work even while a text field has focus; the other
editor keys do not. On a tab part, plain digits are frets — `0`, `1`, `8` and
`9` included — so note lengths move to `Shift` + `2`–`7`. The hand keys do
nothing on a one-staff part.

## Troubleshooting

| Symptom | What to try |
| --- | --- |
| No sound | Click once anywhere on the page (browsers block audio until a gesture), then press Play. Check the score is not empty and the browser tab is not muted. A sampled kit may still be loading; after 20 seconds anything missing plays on the built-in synth. |
| MIDI is not offered | Use Chrome or Edge over `https://` (or localhost). Safari and Firefox have no Web MIDI. If permission was refused, allow MIDI for the site and reconnect. Plugged in but missing? Press the refresh button beside **MIDI in**. |
| AI does nothing or says a key is needed | Add a key in the AI dialog or **Settings → AI**. If the key was session-only, it is gone after closing the tab. Check the base URL if you entered one, and that the key is valid and not out of credit. |
| A recovery banner appeared | The previous session closed without a clean save. **Restore** brings the draft back; **Discard** starts blank and leaves the record in the library. The record is not changed until you answer. |
| An import fails | Read the toast. `.webscore` rejects a newer schema and names an invalid field. MusicXML must be `score-partwise`. MIDI refuses SMPTE timing, a missing header/timebase, and files with no notes. The current score is left alone when parsing fails. |
| It will not autosave | Private/restricted browsing or a full storage quota can block IndexedDB. Export a `.webscore` file; the app warns when a write fails. |
| The app will not load offline | There is no service worker or PWA install yet, so a reload with no network cannot fetch the app. A tab that is already open keeps working. Samples, fonts, AI and cloud need the network. |
| Print looks wrong | There are no page-layout controls yet. Use the browser's print preview, choose **Save as PDF**, and adjust paper size/margins in the dialog. Long scores may paginate awkwardly. |
| Something crashes | The recovery screen offers **Export draft** (a JSON you can import back), **Reload**, and **Copy error details**. Nothing is sent anywhere automatically. |

## What is not here yet

These are real gaps, not bugs in the guide:

- No transposing instruments. Every part is stored and sounds at concert pitch;
  the fretted instruments are displayed and exported an octave above sounding,
  which is not instrument transposition.
- One voice per staff. A chord is still one rhythmic line, and a piano's hands
  are separate staves; there are no two independent voices on the same staff.
- No ties, slurs, dynamics or articulations.
- No repeats, endings, segno/coda, pickup bars, or bar insert/delete.
- No automatic piano hand splitting: you choose the hand and write it.
- No written chord symbols or chord diagrams.
- No lyric hyphenation, word grouping or automatic syllable splitting; one
  syllable per event per verse.
- No range selection, copy/cut/paste, or clipboard between parts.
- No loop, slow-down, count-in for ordinary playback, metronome during playback
  or mixer. (A click and count-in exist for MIDI recording.)
- No audio export (WAV/MP3), share links, collaboration, PWA/offline install
  or offline reload, dark mode, or in-app help beyond the command palette and
  keyboard map.
- No PDF layout engine: print output is the browser's pagination of the
  on-screen score, with no page size, margins or systems-per-page controls.
- MIDI has only been exercised through simulated ports and is not verified
  against a range of real keyboards, kits or modules.
- No automatic cloud sync. **Save to your account** is an explicit, optional
  command; the local copy is independent and needs no account.
