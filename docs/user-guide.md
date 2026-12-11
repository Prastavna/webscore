# WebScore user guide

WebScore is a notation and tab editor that runs in a browser tab. You write with
the keyboard, hear the score back, and keep it on your own device. No account,
installation or upload is required.

This guide describes the current M5 feature set: twenty instruments in seven
families, written pitch for transposing players, up to four voices on a staff,
ties, slurs, dynamics and articulations, repeat and ending marks, a pickup, real
print pages and eight starter cards. It also covers range selection and the
clipboard, selection-scoped AI editing, the practice loop, speed and click, the
per-part mixer, chord symbols and the chart view, offline WAV export, the
searchable local library, opt-in cloud versions, the installable offline app,
the tour and searchable help, and the diagnostics panel. The native file is
still local-first and still yours. Where something is deliberately not built
yet, it says so rather than describing a feature that is not there.

## Getting started

Open the app. The first time, a **What do you play?** dialog asks you to pick an
instrument before you write anything. The cards are grouped by the families in
the instrument registry:

- **Fretted** — Guitar, Bass Guitar, 5-String Bass or Ukulele, each with a staff
  and a tab stave.
- **Keys** — Piano and Organ on a grand staff (treble for the right hand, bass
  for the left), plus Synth and Marimba on a treble staff.
- **Percussion** — Drum Kit, a percussion staff with sixteen voices.
- **Vocal** — Voice, a treble staff with a lyric line.
- **Strings** — Violin and Double Bass on a treble or bass staff, Viola on the
  alto clef, Cello on the bass clef.
- **Winds** — Flute, Clarinet in B♭, Alto Sax in E♭ and Tenor Sax in B♭.
- **Brass** — Horn in F and Trumpet in B♭.

The dialog also offers four quick starting points — piano grand staff, drum
groove, lead sheet and string quartet — below the instrument cards. Choosing one
loads that score; it does not change your default instrument.

Click an instrument card, then **Use this instrument**. The choice is remembered
in this browser and is not asked again. **Skip for now**, the close button,
`Esc`, or a click outside the dialog all skip it; the fallback is Guitar.

Choosing an instrument sets what a **new** score starts as. If the score on
screen is still empty, it is rewritten for your answer; if it already has notes,
it is left alone. You can change the choice later in two places:

- **Settings** (`Ctrl/Cmd+,`) changes the default used by new scores and by the
  rail's Add picker.
- **Rail → Parts → Instrument** changes the instrument of the part you are
  editing.

Every instrument is also one click away in the rail. A new score begins with a
single empty part; press `A`–`G`, or click a staff to place the cursor and
then type. On a piano or organ part, click the staff you mean to write on. On a
voice part, write the notes first and add the syllables afterwards. The full
template shelf is under **File → Start from a template**, in the palette, or in
the rail. It has eight cards: blank, piano grand staff, drum groove, lead sheet,
band sketch, string quartet, B♭ clarinet wind etude, and march with first and
second endings. Every template is an ordinary score, so undo brings the old one
back.

The first-run dialog also offers **Take the 60-second tour** and **Open the
sample project**. The tour highlights the page, rail, transport and command
palette; the sample is a full band score you can play, edit and export without
writing anything. Both are available later from **Help** (`F1`) and the
command palette.

## The screen

- The **masthead** holds the score title and composer, the save status, the
  command palette, the keyboard map, settings, and — only when cloud is
  configured — a sign-in control.
- The **side rail** holds the parts, the **Practice** transport and the
  **Mixer**, the score settings, the **Form** controls for the bar under the
  cursor, the **Page** setup for print and WAV, the next note's length,
  **Expression** and **Charts** for the selected note, voices, and MIDI input.
  On a narrow screen it sits across the top and can be folded away with
  **Hide editing panels**.
- The **score** is the staves and, for fretted instruments, the linked tab
  stave. Piano and organ draw two staves joined by a brace. Lyrics, when a part
  has them, sit under its staff, and dynamics below it. Clicking a note selects
  it; clicking a staff also chooses that hand; clicking past the last note, or
  in an empty bar, puts the cursor at the append position.
- The **view controls** at the top right of the score set the score zoom from
  50% to 200%. On a window 1280 px or wider, the split button switches between
  one continuous score and two pages side by side. The same choices are in the
  command palette, and `Ctrl/Cmd` + `+`, `-` and `0` zoom in, out and reset.
- The **touch entry** sits above the status bar when it is on. It shows a piano
  keybed, a fretboard or drum pads for the part being written.
- The **status bar** says which part, bar/beat and voice you are on, whether the
  page is showing written or concert pitch, what is selected, and what length
  the next note will be.
- The **splitter** between rail and score can be dragged, or focused and moved
  with the arrow keys. `Home` and `End` go to the narrowest and widest, `Enter`
  or `Space` resets it, and double-clicking resets it too.

## Touch screens

The editor still works with a keyboard and mouse. On a phone or tablet, the
on-screen instrument gives a direct path:

- **Tap a key, fret or pad** to write that note or drum at the cursor and hear
  it. The keybed shifts by octave; the fretboard uses the part's current tuning
  and capo.
- **Tap a staff** to move the cursor. **Double-tap a staff position** to write
  the pitch at that height. The tap uses the clef and key signature; a tap on
  the tab lines or far off the staff is refused.
- **Long-press a note** to start a range selection, then drag sideways to
  extend it. A short drag scrolls the page instead.
- **Tap the piano button** in the masthead, or use
  `Ctrl/Cmd+K → "Show the touch entry"`, to show or hide the instrument.
- **Hide editing panels** folds the rail on a narrow screen, so the score gets
  the height.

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
the staff spells the result; this is key-signature spelling, not a full
enharmonic engine.

The letter names the pitch on the page. On a transposing instrument the page is
written pitch, so the stored sounding pitch is derived from it. MIDI input is
different: a played note is already a sounding pitch and is stored as one.

Changing the duration or dot while an existing note is selected also changes
that note. Chords are simultaneous notes in one event. Independent lines on the
same staff are separate voices — see [Voices](#voices).

### Grand staff and hands

Piano and Organ are written on two staves joined by a brace: treble above for
the right hand, bass below for the left. Each staff has its own timeline, so a
whole note in one hand can sit against four quarters in the other. Measures
still line up across the system, and playback starts both hands together.

Choose which hand you are writing:

- Click the staff you want. The cursor moves to that hand.
- Use **Rail → Parts → Staff** and pick **Treble** or **Bass**.
- Press `Alt+Shift+↑` for the upper staff or `Alt+Shift+↓` for the lower one.

The hand keys do nothing on a one-staff part, and the commands are disabled
rather than switching to a hand that does not exist. Writing, deleting,
transposing and moving all apply to the selected hand only; the other hand is
untouched.

### Voices

A staff can carry up to four independent voices. Each voice has its own
timeline, rests, stems, beams, tuplets, ties, slurs, dynamics and lyrics. Voice 1
is the staff's own line; voices 2–4 are added on top of it.

- In **Rail → Parts**, use the **Voice** buttons to select a voice, or press
  `Alt+1` to `Alt+4`.
- Press **Add a voice** (the plus button) or use the palette. A staff carries at
  most four voices in total.
- Press the minus button to remove the selected voice. Voice 1 cannot be
  removed, and a voice with notes must be emptied first.
- With more than one voice, voice 1 draws its stems up and later voices draw
  down. A declared voice with nothing in a bar draws a whole-measure rest.
- The tab stave shows voice 1 only. On playback and MIDI, a part's voices are
  merged onto its one channel.

Imported MusicXML can declare more voices than four; the four-voice ceiling
applies to voices you add in the editor.

### Transposing instruments

The score stores sounding pitch. By default the page is drawn at **written
pitch**, the way the player reads it:

- Guitar, Bass Guitar, 5-String Bass, Ukulele and Double Bass are written an
  octave above sounding. That is their written convention, not chromatic
  transposition.
- Clarinet in B♭ and Trumpet in B♭ are written a major second above sounding.
- Alto Sax in E♭ is written a major sixth above; Tenor Sax in B♭ a major ninth;
  Horn in F a perfect fifth.
- Viola uses the alto clef; cello and double bass use the bass clef. The tenor
  clef is understood and is exported and imported, even though no instrument in
  the registry starts on it.

On a part that transposes, the status bar shows **Written** or **Concert**.
Click it, or use `Ctrl/Cmd+K → Show concert pitch`, to draw every part at
sounding pitch. The key
picker edits the concert key; the written key on a transposing staff is derived
from it. Keyboard letter entry follows the written page, so pressing `C` on a
clarinet writes a sounding B♭. MIDI input stays sounding. Range warnings compare
the sounding note with the instrument's sounding range.

MusicXML exports and imports written pitch, including `<transpose>` and the
transposed key signature. Only the first `<transpose>` in a part is read, so a
score that changes transposition mid-piece comes back with one reading.
MusicXML `<double>` is not modelled either.

### Expression

Select a note and open **Rail → Expression**, or use the palette:

- **Dynamic** — `ppp`, `pp`, `p`, `mp`, `mf`, `f`, `ff` or `fff`. The mark sets
  the playback and MIDI velocity, from 24 to 127. It applies to that note only;
  it does not carry forward to later notes.
- **Tie** — holds the same pitch into the next note. A tie across a barline
  plays and exports as one held sound. A tie to a different pitch keeps the
  written mark but merges only the pitches that actually continue.
- **Slur** — draws a curved phrase mark to the next note. Start and end are two
  independent marks, so an edit can leave one dangling; the app pairs the
  nearest end and draws that. Nested or overlapping slurs are not modelled.
- **Articulations** — staccato, accent, tenuto and marcato. Accent and marcato
  raise velocity; staccato halves the sounding length; tenuto holds the written
  length.

A tie or slur that crosses a system break is not drawn, but a tie still plays
and exports correctly. The palette has the same commands, and MusicXML carries
ties, slurs, dynamics and articulations both ways.

### Charts

**Rail → Charts** writes a chord symbol on the note under the cursor. Type a
symbol such as `Cmaj7`, `D/F♯`, `B♭m7` or `N.C.`, or press **Name from notes**
to use the harmony the selected notes spell. The symbol is stored at concert
pitch; on a transposing part the page and the chart show it in the part's written
key. A chord is a text label and does not change playback.

**Chart view** opens the whole piece as either:

- **Lead sheet** — one cell per bar with the chord, verse-1 lyrics and the
  written melody note names.
- **Chord chart** — larger chord symbols, one cell per bar, without the lyrics
  or melody names.

The chart follows the part that carries the chords, or the part being edited.
It reads the first staff's voice 1, which is where chords are normally written.
It transposes with the written/concert view. MusicXML exports `<harmony>` in the
part's written key and imports the spelling another program printed.

### Bars and form

Bars are implicit: the model fills measures from event lengths rather than
storing barlines. The **Form** section edits the bar under the cursor:

- **Insert before** / **Insert after** adds a full bar of rests to every part,
  staff and voice.
- **Delete** removes the bar from every part.
- **Split** fills the space before the cursor with rests, so the selected event
  starts a new bar. It adds silence; it does not rebar the notes that are
  already there.
- **Join next** removes the next bar only when it is empty. A bar with music is
  refused rather than deleted.
- **Pickup** sets an anacrusis in beats; 0 clears it. The pickup is bar 0 and the
  first full bar is 1.

The same section marks **Repeat start**, cycles **Repeat end** through 2, 3, 4
passes and off, and adds first and second endings. It also toggles **Segno**,
**Coda**, **To Coda**, **Fine**, **D.C. al Fine** and **D.S. al Coda**, and
takes a rehearsal letter, section label, free text and bar tempo. Playback,
MIDI export and the playhead follow repeats, endings and one D.C. or D.S. jump.
Nested repeats are not modelled: repeats are read as sections, and endings as
ranges. A bar tempo is drawn, exported and written into MIDI, but in-app
playback uses the global tempo instead.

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
| `Alt+1` – `Alt+4` | Select voice 1–4 on the current staff |
| `Esc` | Close a dialog, leave a text field, or return focus to the score |

Clicking a note or a bar also moves the cursor; clicking a staff chooses that
hand. The status bar names the part, bar and beat so the caret is never the
only clue.

## Selecting, copying and pasting

A selection is a contiguous range of events inside one staff and voice. It is
the basis for deleting a phrase, copying it to another part, looping it or
asking AI to edit it.

- **Start** — click a note. This puts the caret there and selects that event.
- **Extend** — shift-click another note, or hold `Shift` and use `←`/`→`
  (one event), `Home`/`End` (the edge of the voice) or `PageUp`/`PageDown`
  (whole bars). `Ctrl/Cmd+A` selects the whole voice. A plain click or arrow
  without `Shift` clears the range.
- **Copy, cut, paste, duplicate** — `Ctrl/Cmd+C`, `X`, `V`, `D`. Delete removes
  the range. Each operation is one undo step.
- **Where paste lands** — at the caret. The copied events keep their concert
  pitches; a fretted destination re-fingers them against its tuning and capo, a
  drum destination maps pitches to the nearest kit voice, and a pitched
  destination drops tab positions and drum keys.
- **Across parts** — copy in one part, change part with `[`/`]` or the rail,
  then paste. The clipboard is session-only and does not use the operating
  system clipboard.
- **Loop it** — `Shift+L` loops the written bars the selection touches.
- **Edit it with AI** — `Ctrl/Cmd+Shift+A` or the rail's **Edit the selection
  with AI**.

A range stays in one lane. A piano passage that needs both hands is two
selections, copied and pasted one hand at a time; the status bar says which
staff and voice the range belongs to.

## Parts

Each part has one instrument, one or two staves (piano and organ have two),
plus a linked tab stave for fretted instruments, its own notes, and its own
sound.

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
  are counted, tab positions may be re-fingered or cleared, a piano or organ
  gains an empty bass staff, and a lower staff with music in it is kept even
  when the new instrument has only one. An empty extra staff is dropped. The
  notes are kept; cancelling puts the control back.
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

The key picker edits the **concert key**, the key the music sounds in. A
transposing staff derives its own written key from that. The **Written/Concert**
button in the status bar switches the whole score between the player's page and
sounding pitch; the palette has the same command. The pickup is set in the
rail's **Form** section, not here, because it is a property of the first bar.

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

**Scores** in the masthead, or `Ctrl/Cmd+K → Open a saved score`, lists the
records on this device with the musical facts a browse needs: instruments,
tempo, key and bar count, plus any tags and folder you add. The palette also
shows the five most recent scores above the commands when the search box is
empty.

The library is a full screen with a section rail:

- **Scores** — the records on this device.
- **Cloud** — only when a backend is configured; the scores saved to your
  account.
- **Backups** — whole-library backup and restore, plus this browser's storage
  use.
- **Account** — only when a backend is configured; sign-in, sign-out, export and
  account deletion.

- **Search** matches titles, tags, folders and instrument names.
- **Sort** by recent (last opened), last saved, title or creation time.
- **Folders** filter the list; **Unfiled** shows records with no folder.
- **Tags** are free-form, comma-separated labels. They are library facts, not
  score facts: editing them does not mark the music dirty.
- Each row can be **opened**, **renamed**, **duplicated**, given **tags**, filed
  in a **folder**, or **deleted**. Duplicating copies the tags and folder.
- Opening replaces the editor's score; `Ctrl/Cmd+Z` can bring the previous one
  back. Opening also moves the record to the top of **Recent** without
  pretending the notes changed.
- Deleting the score that is open leaves its notes on screen but detaches them
  from storage; they are **Unsaved** until the next edit creates a new record.

Tags and folders live with the local record, not in the `.webscore` file. A
folder is one shared name, so two scores are in the same folder when they use the
same text.

### Backing up the whole library

The library's **Backups** section has **Back up every score** and **Restore a
backup**, and reports how much room this browser is using.

- A backup is one JSON file named `webscore-library-YYYY-MM-DD.json`. It holds
  every record's score, title, timestamps, tags and folder.
- Restoring validates every score through the same reader as a `.webscore`
  import before it writes anything. A damaged backup names the entry it could
  not read.
- Restore is additive: it adds ids that are missing and skips ids already on the
  device, so restoring an old backup never overwrites newer work. Restoring the
  same file twice is harmless.
- Cloud identity is deliberately not part of a backup. A restored score is a
  local record; save it to an account again if you want a cloud copy.
- This is a backup, not sync. It is the quickest way to move a whole library to
  another browser or to recover after clearing site data.

### Where the data lives

Scores live in the browser's IndexedDB database `webscore`, in an object store
called `scores`. Small preferences and the pointers to the last score and the
clean-close flag live in `localStorage`. Clearing the site's data in the
browser erases all of it, so back up the library or export a `.webscore` file
for anything you want to keep. Private or restricted browsing modes can refuse
storage; the app keeps working in memory but warns that it could not autosave.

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
| **`.webscore`** | Backup, moving a score, the exact project file | The whole model: title, composer, tempo, time, key, parts, staves, voices, kits, notes, chords, rests, dots, triplets, grace notes, tremolo, alternate tunings, capo, lyrics and all sixteen drum voices, tab string/fret positions, ties, slurs, dynamics, articulations, chord symbols, pickup, form marks, page layout and mixer levels |
| **MusicXML** | Opening the score in Sibelius, Dorico, MuseScore and similar; import accepts `.musicxml`, `.xml` and the compressed `.mxl` | Staff notation including grand-staff parts as two staff lanes, independent voices as `<voice>` lanes, written pitch and `<transpose>`, parts, chords, rests, dots, triplets, tab string/fret, tuning and capo, lyrics, drums as unpitched notes with their exact voice, tempo/time/key, ties, slurs, dynamics, articulations, `<harmony>` chord symbols, pickup, repeats/endings/jumps and bar text; grace notes and tremolo on export only |
| **MIDI** | A DAW, sequencer, sampler or hardware module | Pitches and exact tick timing at 480 PPQ, repeats expanded into performance order, one track per part with its staves and voices merged, written velocities scaled by the mixer, GM programs from the kit, drums on channel 10 with their exact GM voice, bar tempi |
| **WAV** | Listening away from the app, a quick mix, or stems for a DAW | A stereo 16-bit render at 44.1 kHz of the performed score, with repeats, ties, dynamics, articulations, voices, mixer levels and master level; one mix or one file per audible part |
| **SVG** | A scalable picture for a page, slide or another app | The drawn staves, notes, tab, lyrics, chord symbols and part names; white paper background; selection colour turned back to ink |
| **PNG** | A high-resolution picture | The same drawing at 2× the on-screen size, with the notation fonts embedded when they can be fetched |
| **Print / Save as PDF** | Paper or a PDF to send | Real pages with page size, margins, systems per page, the title/composer block and page numbers |
| **Chart view** | A lead sheet or chord chart for a band | Bar-by-bar chords, verse-1 lyrics and written melody names in the part's key; a screen view, not a stored file |

### `.webscore`

**Export .webscore file** writes JSON with a `schemaVersion` (currently 4), the
app name, a timestamp and the score. It is the only lossless format.
**Import .webscore file** accepts the wrapped file or a bare score, validates
it, and refuses a file from a newer schema with a readable message. A malformed
field is named in the error rather than opening a half-drawn score. Version-1,
version-2 and version-3 files still open and migrate; M4 adds chord symbols and
the mixer levels.

Version-1 and version-2 files still open. A version-1 flat event list becomes
the part's first staff, and a multi-staff instrument gains a staff the older file
did not name. The current format round-trips staves and their voices, per-part
tuning and capo, lyrics on every event, all sixteen drum voices, the written
transposition override an import may set, ties, slurs, dynamics and
articulations, the pickup, the form marks and the page layout.

The crash screen's **Export draft** downloads the same kind of JSON as
`webscore-draft-YYYY-MM-DD.json`; the `.webscore` import picker accepts
`.json`, so the draft can be brought back in.

### MusicXML

Export is a full `score-partwise` document. A multi-staff part exports as one
`<part>` with numbered staves: `<staves>`, a `<staff>` on each note, and a
`<backup>` of one bar between staff lanes, so a piano grand staff stays two
staves. Independent voices export as their own `<voice>` lanes with a `<backup>`
between them. Lyrics export as `<lyric>` with verse numbers and an `<extend/>`
for a melisma; fretted parts write `<staff-details>` with `<staff-tuning>` and
`<capo>`; drums name each used voice in the part list with its
`<midi-unpitched>` number, and each hit carries `<instrument>` and a cross
notehead where the voice has one.

Pitched notes are written at staff pitch. Guitar, bass and double bass export an
octave above sounding; the transposing winds and brass export their written
pitch with `<transpose><chromatic>`/`<octave-change>` and a transposed key
signature, and import turns that back into sounding pitch. Ties write both
`<tie>` and `<tied>`, slurs write `<slur>`, dynamics write a `<direction>`, and
articulations write their MusicXML elements. A pickup is measure 0 with
`implicit="yes"`; repeats, endings, segno/coda, fine, D.C./D.S., rehearsal marks,
text and bar tempos write their barline and direction elements.

Import is best effort and accepts `score-partwise` only, as plain `.musicxml`
or `.xml` and in the compressed `.mxl` archive a notation program usually hands
out. It guesses each part's instrument from its name, reads notes, chords,
rests, durations, key, time, tempo and tab positions, routes notes to the staff
and voice named in `<staff>`/`<voice>`, and reads lyrics, tuning, capo and each
drum's MIDI voice. It reads ties, slurs, dynamics and articulations, the pickup,
and the form marks above. Only the first `<transpose>` in a part is read; a mid-piece transposition
change and `<double>` are not modelled. It skips grace notes and cues. Tremolo
is written on export but not read on import. Use `.webscore` for a backup and
MusicXML to move the music into another notation program.

### MIDI

Writing is exact: the model already counts at 480 PPQ, a legal MIDI division.
Format 1 keeps one track per part, and a part's staves and voices are merged by
absolute tick rather than played one lane after another. Repeats, endings and
jumps are expanded first, so the file follows the performance order. Ties are
merged and written dynamics become velocities; a bar tempo is written at every
occurrence. Program changes come from the chosen kit, and percussion is pinned
to channel 10 with its exact GM voice.

Reading is quantized through the same path as a played-in take. A format 0 file
is split by track and channel; leading rests are trimmed by whole bars; SMPTE-
timed files and files with no header, timebase or notes are refused with a
message. A humanised performance is straightened to the nearest grid, and a
detached note becomes a note plus a rest. An imported note held across a barline
comes back as separate events, not a tie, and an imported file lands in a
single voice lane on each staff.

### Print and PDF

The rail's **Page** section controls paper output:

| Setting | Range |
| --- | --- |
| Size | A4 or Letter |
| Orientation | Portrait or landscape |
| Margin | 0–200 px |
| Systems / page | 1–12 |
| Title block | On or off; page 1 only |
| Page numbers | On or off |

**Print / Save as PDF** (or `Ctrl/Cmd+P`) builds real pages from the score
already drawn on screen: each page is a crop of the drawing on a system
boundary, not a re-engraving or a reflow. The title and composer sit on page 1,
and the page number sits at the foot. A very wide system is scaled down to fit
the page. When the title block is on, the first page carries one fewer system.
Choose **Save as PDF** in the browser's print dialog to make the file.

The browser's print dialog still controls paper handling beyond these settings,
and pagination varies between browsers. Firefox and Safari print pagination has
not been validated. This is bandmate-ready output, not publication engraving.

SVG and PNG still capture the drawn score, not the masthead; the title block is
added only for print.

## Playback

Press `Space` or the status bar's **Play**. Playback starts from the top, draws
a playhead down the whole system, and stops at the end. A grand staff's two
hands play together rather than one after the other. Repeats, endings and one
D.C. or D.S. jump are followed, and the playhead moves with them. Ties are held
as one sound, written dynamics set the level, and staccato shortens the note.

While the score plays, the page follows the playhead. A manual scroll keeps the
part you chose and stops the following. A **Follow playhead** button then
appears at the top right; press it to bring the view back and follow again.

- If the score is empty, the app says there is nothing to play.
- If the browser blocks audio, click anywhere on the page and press Play again.
  Browsers require a gesture before sound.
- A sampled kit that is still downloading is given up to 20 seconds; after that
  playback starts anyway, and any sample that is still missing plays on the
  built-in synth while the download continues for next time.
- After transcribing audio, **Play the recording under the score** toggles the
  original recording underneath the notation. It is session-only and is not
  written into the score file. The recording plays straight through; it does not
  follow repeats or jumps.

### Practice

**Rail → Practice** turns the transport into a practice room:

- **From cursor** (or `Shift+Space`) starts at the note under the caret.
- **Loop this bar** loops the bar under the cursor. **From** and **To** set a
  written-bar range; a loop follows repeats and jumps in performance order.
  **Shift+L**, or the rail's **Loop** button, uses the bars the current
  selection touches. A selection that covers part of a bar loops that bar.
- **Count-in** plays one bar of click before the first note.
- **Click** keeps a metronome going during playback. 6/8 and other compound
  meters click the written beat.
- The speed slider runs from 50% to 120% without changing the notation.
- The status bar names the current loop, speed and click when they are on.
- Play-along uses the recording for a straight read; looping is score-side, so
  the recording stays out of a loop rather than drifting.

## Mixer

**Rail → Mixer** has mute, solo and a level for each part, plus a master level.
Solo silences every part that is not soloed; mute wins over solo. The mix is
saved with the score and survives `.webscore`, but it is not notation: print,
PNG/SVG, MusicXML and editing ignore it. MIDI export skips muted parts and
scales velocities, and WAV uses the same levels. Changes apply when playback
starts rather than to notes already scheduled.

## Audio export

**Ctrl/Cmd+K → Export a WAV file** or **Rail → Page → Export WAV** renders the
score offline in this browser. Choose **One mix** or **One file per part**. The
dialog shows the duration and part count, reports loading/rendering progress and
can cancel before a file is written.

- The result is stereo 16-bit WAV at 44.1 kHz, with a short tail so a crash or
  release is not clipped.
- The built-in voices use the same synthesiser as the live player. A sampled
  kit is loaded through the same sample cache; if a sample cannot be fetched,
  that part falls back to the synth rather than failing the export.
- Mute, solo, per-part level and master level are applied.
- Repeats, ties, dynamics, articulations and voices are read from the same
  performance path as playback.
- Bar-tempo changes are not applied, matching local playback.

### Install and offline

In a production build the app registers a service worker and offers an install
prompt from the browser. Once the shell and its chunks are cached, the editor
opens without a network; the score, library and samples were already local. An
install adds a home-screen/standalone window but does not change where scores
are stored. A cloud save that fails offline is remembered and retried when the
browser reports a connection.

## MIDI in and out

MIDI needs Web MIDI: Chromium (Chrome or Edge) on a secure origin. Safari has
no Web MIDI, and the app says so instead of failing silently.

- **Connect a MIDI keyboard** in the rail or the palette. Connected inputs are
  listed and can be muted individually; the refresh button re-reads the port
  list for a keyboard that is plugged in but never announced itself.
- **Monitor** makes notes sound as you press them, using the part's kit.
  Velocity sets how loud monitoring is, but a take does not write a dynamic from
  it; add dynamics on the rail.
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
   - **AI arranges** — the model chooses key, time, tempo, part roles and
     octaves; the notes stay as detected. Needs your own provider key.
   - **AI writes the notation** — the model rewrites the detected notes as clean
     notation. Needs your own key, and never hears the audio; it reads the
     detector output.
5. Preview the result and accept it into the editor. The recording is kept for
   play-along in this session.

The audio is decoded and analysed in the browser and is never uploaded. Basic
Pitch and TensorFlow.js load lazily, and the model file (about 900 KB) is
fetched on first use. A drums-only score skips the pitch model.

Detection is a starting point. Dense mixes, quiet hi-hats under a snare, and
pitched instruments bleeding into drum detection can all produce hits to
correct with `↑`/`↓` and the drum letters. The drum detector still classifies
the original nine voices; the staff has sixteen, and the extra voices come from
the drum keys, the rail and imported files.

## AI, with your own key

Every AI path uses your own provider key. There is no hosted WebScore key, no
server proxy, and no AI request from the app without a configured provider.

- Choose a **Provider** and a **Model** in any AI dialog, or in **Settings →
  AI**. Presets cover OpenAI, Anthropic, Google Gemini, OpenRouter, Groq,
  DeepSeek, Mistral, xAI, Together, Fireworks, Cerebras, Perplexity, Nebius,
  Hyperbolic, Novita, Ollama, LM Studio, llama.cpp and vLLM. **Custom
  (OpenAI-compatible)** accepts any other endpoint.
- The model is a text field, seeded with suggestions for the preset. Any model
  id the provider accepts works.
- Add the API key for a hosted provider. Local runtimes accept any bearer, so
  the key can stay empty.
- The provider, model and key are kept in this browser's `localStorage` by
  default.
- Tick **Keep this only for this tab** to move them to `sessionStorage`, which
  the browser clears when the tab closes. This is the safer choice on a shared
  computer, and changing provider clears the key either way.
- **Forget key** removes the key. Use one you are willing to revoke: any script
  running on this origin can read browser storage.
- **Base URL** is normally left blank. It can point at a gateway, proxy or local
  server that speaks the selected protocol.
- The request goes directly from the page to the provider; nothing is proxied
  through WebScore.

**Write a score with AI** takes a description, optional instruments and a length
(4, 8, 16, 24 or 32 bars), then previews the title, parts and any corrections
before you accept it into the editor. Accepting is undoable.

**Edit the selection with AI** (`Ctrl/Cmd+Shift+A`, or the rail button that
appears when a range is selected) sends the selected bars and one bar either
side, never the whole file. Choose a job:

| Job | What comes back |
| --- | --- |
| **Reharmonize** | New chord symbols over the selected bars, keeping the notes |
| **Suggest chords** | One chord per selected bar, from the melody and key |
| **Simplify this rhythm** | Fewer, longer notes while keeping the shape and words |
| **Countermelody** | A second line that sits against the phrase |
| **Continue this phrase** | Music that answers the selection |
| **Fix this transcription** | Stray notes, unmusical leaps and unclear rhythm cleaned up |
| **Vary the drum groove** | A new bar pattern for a drum part |
| **Suggest lyric stresses** | Where the words should land, without rewriting notes |
| **Suggest a voicing** | The chord on the first selected note turned into playable notes |

The dialog shows the passage, the task, an optional instruction, and a rough
input/output token estimate before the request. A preview then shows
each bar before and after, the bars that changed, any corrections the parser
made, and the model's one-sentence explanation. **Apply to the selection**
replaces only that passage and is one undo step; **Adjust request** or closing
the dialog keeps the original.

Part doubling is deterministic: **Ctrl/Cmd+K → Double the part an octave up** or
**down** adds an independent copy, re-fingers it for the instrument and keeps it
muted/solo state clear. Drum parts use **Duplicate the part** instead.

There is no automatic regeneration, model choice, whole-score expression writing
or hosted AI endpoint yet. Every request uses your key.

## Optional cloud

Cloud is optional. The app is local-first, and every local feature works with no
backend configured.

### When cloud is not configured

- **Settings → Cloud and account** says: “Cloud sync is not configured in this
  build. Scores are saved on this device.”
- The library has only **Scores** and **Backups**; there is no Cloud or Account
  section, and the local-only state is explained where it matters.
- No sign-in button is offered in the masthead.

### When cloud is configured

- A **Sign in** button appears in the masthead, and **Scores → Account** and
  Settings offer Google sign-in and sign-out.
- The library gains **Cloud** and **Account** sections. **Cloud** lists scores
  saved to the signed-in account, newest first; a cloud score can be opened or
  deleted. **Account** holds sign-out, export and delete.
- Signing in is optional; the local copy remains the primary save.

### Save to your account

`Ctrl/Cmd+K → Save to your account` is the explicit cloud-save command. It is
separate from **Save now**, and `Ctrl/Cmd+S` always stays local.

| State | What the command shows |
| --- | --- |
| Cloud is not configured | Disabled, with “Cloud sync is not configured in this build” |
| Configured, signed out | Disabled, with “Sign in from Scores → Account first” |
| Configured and signed in | Enabled, with “Copies this score to your account; local autosave still runs” |

Running it writes a new Supabase row when the score is not yet in the account,
and updates the row when the score came from the cloud or has been saved there
before. Local autosave continues throughout, so the device copy and the cloud
copy are independent. If the browser is offline, the failure is remembered and
the current score is retried when the connection returns; there are no share
links, embeds or collaboration.

### Opting a score in or out

The cloud copy is per score. **Settings → Cloud and account** shows whether the
score in the editor has one. **Keep a cloud copy** saves it explicitly; **Stop
keeping a cloud copy** deletes the cloud row and leaves the device copy
untouched. A build without Supabase never offers either control.

### Conflicts, versions and leaving

Every save sends the version it last saw. If another tab or device saved first,
the app does not overwrite either side. A **This score changed in the cloud**
dialog shows both versions and offers:

- **Overwrite the cloud copy** — keep this device's version.
- **Open the cloud copy** — replace the editor with the server version; undo
  brings the device version back.
- **Save mine as a copy** — keep both rows, with the device version as a new
  cloud score.

Each replacement of a cloud row archives the previous one. The library's
**Versions** button lists those earlier copies; **Restore** loads one into the
editor without saving it over the current row until you press Save. **Scores →
Account**, or the same panel in Settings, can **Export every cloud score** as
one JSON archive or **Delete account**; deletion removes the account, its cloud
scores and its version history from the server.

The remote path is implemented but has not been exercised against a live
project in this repository's current state. The unconfigured build remains the
supported local-first default.

## Help and onboarding

- **Help** (`F1`, or **Ctrl/Cmd+K → Open help**) is searchable: try a word such
  as “clipboard”, “offline”, “mixer” or “cloud”. It also opens the tour and the
  sample project.
- **Take the 60-second tour** walks the live page: the score, rail, transport,
  selection and command palette. Finish or skip; the app remembers the answer.
  **Settings → Help and onboarding → Replay the tour** runs it again.
- Contextual tips appear one at a time under the masthead. Closing one remembers
  that choice; **Show contextual tips again** resets them.
- **Read the score as text** (in Help or the command palette) lists every part,
  bar, duration, pitch, chord and lyric in reading order. It is the
  screen-reader-friendly view of an SVG that cannot be walked like a document.

## Privacy and diagnostics

Nothing is sent to an analytics service. **Settings → Privacy and diagnostics**
has an opt-in switch for anonymous usage events — action names and counts, no
score, title, note, key or account. It is off by default and stored in this
browser.

**Open the local log** shows the activation funnel (wrote a note, heard it,
saved it, sent it out), the event counts by name, and the recent error log.
Error details are recorded locally through the crash path and redacted for
emails, API keys and bearer tokens. **Export** writes a JSON bundle; **Copy
summary** copies the headline numbers; **Clear** deletes the local log. A build
may name an endpoint with `VITE_DIAGNOSTICS_ENDPOINT`, but **Send now** still
exists only when the person has enabled sharing.

## Keyboard shortcuts

These are the shortcuts the current command registry and keyboard layer
implement. The in-app map (`?`) is the live version and relabels itself for the
selected part.

| Keys | Action |
| --- | --- |
| `Space` | Play / stop |
| `Shift+Space` | Play from the cursor |
| `L` | Loop the bar under the cursor / clear the loop |
| `Shift+L` | Loop the bars the selection touches |
| `M` | Metronome during playback |
| `Ctrl/Cmd+Z` | Undo |
| `Ctrl/Cmd+Y` or `Ctrl/Cmd+Shift+Z` | Redo |
| `Ctrl/Cmd+S` | Save now |
| `Ctrl/Cmd+K` | Open the command palette |
| `Ctrl/Cmd+P` | Print / Save as PDF |
| `Ctrl/Cmd++` / `Ctrl/Cmd+-` | Zoom the score in / out |
| `Ctrl/Cmd+0` | Reset the score zoom to 100% |
| `Ctrl/Cmd+,` | Open settings |
| `Ctrl/Cmd+A` | Select the whole current voice |
| `Ctrl/Cmd+C` / `X` / `V` / `D` | Copy / cut / paste / duplicate the selection |
| `Ctrl/Cmd+Shift+A` | Edit the selection with AI |
| `Shift+←` / `Shift+→` | Extend the selection one event |
| `Shift+Home` / `Shift+End` | Extend the selection to the edge of the voice |
| `Shift+PageUp` / `Shift+PageDown` | Extend the selection by whole bars |
| `?` | Show / hide the keyboard map |
| `F1` | Open searchable help |
| `←` / `→` | Previous / next event |
| `↑` / `↓` | Transpose a semitone; on drums, previous / next voice |
| `Ctrl/Cmd+↑` / `Ctrl/Cmd+↓` | On tab, move the note to the string above / below |
| `Home` / `End` | Start / end of the current staff |
| `PageUp` / `PageDown` | Previous / next bar |
| `[` / `]` | Previous / next part |
| `Alt+Shift+↑` / `Alt+Shift+↓` | Upper / lower staff on a two-staff part |
| `Alt+1` – `Alt+4` | Select voice 1–4 on the current staff |
| `R` | Write a rest |
| `Delete` / `Backspace` | Delete the selection, or the event under the caret |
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
`Ctrl/Cmd+S`, `Ctrl/Cmd+,` and the zoom keys work even while a text field has
focus; the other editor keys do not. On a tab part, plain digits are frets —
`0`, `1`, `8` and `9` included — so note lengths move to `Shift` + `2`–`7`. The
hand keys do nothing on a one-staff part.

## Troubleshooting

| Symptom | What to try |
| --- | --- |
| No sound | Click once anywhere on the page (browsers block audio until a gesture), then press Play. Check the score is not empty and the browser tab is not muted. A sampled kit may still be loading; after 20 seconds anything missing plays on the built-in synth. |
| MIDI is not offered | Use Chrome or Edge over `https://` (or localhost). Safari and Firefox have no Web MIDI. If permission was refused, allow MIDI for the site and reconnect. Plugged in but missing? Press the refresh button beside **MIDI in**. |
| AI does nothing or says a key is needed | Add a key in the AI dialog or **Settings → AI**. If the key was session-only, it is gone after closing the tab. Check the base URL if you entered one, and that the key is valid and not out of credit. |
| A recovery banner appeared | The previous session closed without a clean save. **Restore** brings the draft back; **Discard** starts blank and leaves the record in the library. The record is not changed until you answer. |
| A cloud save says the score changed elsewhere | Another tab or device saved that row first. The conflict dialog shows both versions; overwrite, open the cloud copy, or save yours as a new copy. Nothing is discarded until you choose. |
| A cloud feature says it is not configured | This build has no Supabase project. Every local feature still works; check **Settings → Cloud and account** for the exact state. If cloud is wanted again, apply `supabase/migrations/` to a project and set the two `VITE_SUPABASE_*` secrets. |
| I want to know what the app recorded | **Settings → Privacy and diagnostics → Open the local log**. Usage events are off unless you ticked the box; errors are local and can be exported or cleared. |
| An import fails | Read the toast. `.webscore` rejects a newer schema and names an invalid field. MusicXML must be `score-partwise`, and a `.mxl` archive must hold a score it can find. MIDI refuses SMPTE timing, a missing header/timebase, and files with no notes. The current score is left alone when parsing fails. A MusicXML part with more than one `<transpose>` keeps only the first. |
| It will not autosave | Private/restricted browsing or a full storage quota can block IndexedDB. Export a `.webscore` file; the app warns when a write fails. |
| The app will not load offline | Install it once from a production build (`chrome://apps` or the browser's install control) and open it online once so the service worker can cache the shell and chunks. A dev server does not register the worker. Samples and fonts are cached as they are used; AI and cloud always need the network. |
| WAV export is slow or quiet | Rendering runs offline and can take a few seconds for a long score. A sampled kit that is not cached falls back to the synth, which is quieter than the recorded kit. Check the mixer and master levels first; a muted part is omitted. |
| Print looks wrong | Set the page size, orientation, margin and systems per page in the rail's **Page** section first. Then use the browser's print preview and choose **Save as PDF**. Pagination can vary between browsers; Firefox and Safari have not been validated. |
| Something crashes | The recovery screen offers **Export draft** (a JSON you can import back), **Reload**, and **Copy error details**. Nothing is sent anywhere automatically. |

## What is not here yet

These are real gaps, not bugs in the guide:

- No transposition change mid-piece. MusicXML import reads only the first
  `<transpose>` in a part, and `<double>` is not modelled.
- Ties merge only the pitches that continue. A tie to a different pitch keeps
  the mark but does not hold that new pitch. A tie or slur that crosses a
  system break is not drawn, though a tie still plays and exports.
- Dynamics apply to the note that carries them and do not carry forward.
  Slurs are two flags paired to the nearest end; nested or overlapping slurs
  are not modelled.
- Four voices is the editor's ceiling per staff. Imported files can declare
  more, and the tab stave shows voice 1 only.
- Split adds rests rather than rebarring the notes already there. Join only
  removes an empty next bar. Nested repeats are not modelled, only one D.C. or
  D.S. jump is applied, in-app playback ignores bar tempo, and play-along audio
  ignores repeats and jumps.
- A practice loop is a written-bar range or the bars a selection touches. A
  selection stays in one staff and voice, so a two-hand passage is selected one
  hand at a time. Play-along stays out of a loop, and the mixer applies when
  playback starts, not to notes already scheduled.
- Chord symbols are text labels: they do not change playback, and detection
  only names the common triads and sevenths. The chart view is a screen view,
  not a stored file or a printed page.
- AI selection editing replaces the selected passage as one undo step, but there
  is no automatic regeneration, model choice, or AI-written expression marks.
  The cost figure is an estimate, not a bill.
- WAV export renders at the global tempo and ignores bar-tempo changes. It is
  stereo 44.1 kHz 16-bit WAV; there is no MP3, no reverb or mastering, and a
  sampled kit that cannot be loaded falls back to the synth.
- The PWA/service worker path has been validated in Chromium. Firefox and
  Safari offline caching and install behaviour are not guaranteed. Tags and
  folders are local library facts and do not travel in `.webscore`.
- Automatic cloud sync is still not implemented. An explicit cloud save that
  fails offline retries the current score on reconnect. Version conflicts,
  history restore and account deletion are implemented but not exercised
  against a live Supabase project in this repository's current state.
- Diagnostics are local and opt-in. There is no hosted analytics dashboard; the
  in-app activation summary and the JSON export are the measurement path.
- No automatic piano hand splitting: you choose the hand and write it.
- No lyric hyphenation, word grouping or automatic syllable splitting; one
  syllable per event per verse.
- No multi-lane range selection or operating-system clipboard; the internal
  clipboard carries one lane at a time.
- Print crops the screen engraving; it does not re-engrave or reflow measures.
  Browser print dialogs vary, and Firefox and Safari pagination is unvalidated.
- The audio drum detector still classifies the original nine voices; the staff
  has sixteen.
- MIDI has only been exercised through simulated ports and is not verified
  against a range of real keyboards, kits or modules.
- No share links, collaboration or automatic cloud sync. **Save to your
  account** is an explicit, optional command; the local copy is independent and
  needs no account.
