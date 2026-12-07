# Writing

How notes, chords, voices, expression and bars are entered.

Writing is keyboard-first. `A`–`G` write notes in the nearest octave;
`Shift`+letter adds one to the previous event as a chord; `2`–`7` choose the
length; `.` makes it dotted; `R` writes a rest. Guitar, bass, 5-string bass and
ukulele add a tab stave, where digits are frets and `Shift` + a digit is a
length; the tab follows the part's tuning and capo. A drum part uses letter
shortcuts for its sixteen voices. A piano or organ part writes one hand at a
time: click a staff, use the rail's **Staff** selector, or press
`Alt+Shift+↑/↓`, and the other hand keeps its own rhythm. A voice part takes a
syllable per note in the rail, with verses 1–4 and a melisma hold. Arrow keys
move, `PageUp`/`PageDown` change bar, `[`/`]` change part, `Alt+1`–`Alt+4`
switch voices, and `?` opens a live keyboard map labelled for whatever part is
selected.

The editor lets one staff carry up to four voices. Add one in the rail or the palette, then
write into it as usual; the rail and status bar name the voice you are on. Each
voice has its own timeline, rests, beams, tuplets, ties, slurs, dynamics and
lyrics. The tab stave shows voice 1 only, and playback merges the voices on the
part's MIDI channel rather than splitting them.

Expression lives on the note under the cursor. **Rail → Expression** sets a
dynamic from `ppp` to `fff`, toggles staccato, accent, tenuto and marcato, and
writes a tie to the next note or a slur to a later one. A tie merges the same
pitch into one sounding note, including across a barline. A dynamic applies to
the note that carries it; it does not carry forward until the next mark. The
palette has the same commands.

A range is a contiguous run in one staff and voice. Click a note, then
shift-click another, or hold `Shift` with arrows, Home/End or PageUp/PageDown.
`Ctrl/Cmd+A` selects the whole voice; plain movement clears it. `Ctrl/Cmd+C`,
`X`, `V` and `D` copy, cut, paste and duplicate; Delete removes the range. Paste
keeps concert pitch and adapts tab fingering or drum voices for the destination,
so a phrase can move from a guitar to a piano or a kit. `Shift+L` loops the bars
the range touches, and `Ctrl/Cmd+Shift+A` opens the AI editor for it. A piano
passage that needs both hands is selected one hand at a time; the status bar
always names the lane.

**Rail → Charts** writes a chord symbol on the note under the cursor, or names
the chord the selected notes spell. The symbol is stored at concert pitch and
drawn in the part's written key, with slash basses and accidentals intact. It is
a text label: playback follows the notes, not the symbol. **Chart view** shows
the piece as a lead sheet with verse-1 lyrics, or as a chord chart one bar per
cell.

Bars are implicit in the model, but the **Form** section edits them directly.
Insert adds a bar of rests across every part, staff and voice; delete removes
one; split fills the rest of the bar before the cursor with rests; join removes
only an empty next bar. A pickup is bar 0 and the first full bar is 1. The same
section marks repeat starts and ends, first and second endings, segno, coda, To
Coda, Fine, D.C. al Fine and D.S. al Coda, plus rehearsal letters, section
labels, free text and a bar tempo. Playback follows repeats and one D.C./D.S.
jump; a bar tempo is drawn, exported and written into MIDI but local playback
uses the global tempo.

Every part can be renamed (double-click), reordered (row buttons, `Alt+↑/↓` on
a focused row, or the palette), duplicated, given a different instrument with a
warning about range, re-fingering and staves, or removed. Changing instrument
can add a piano or organ bass staff, keep a lower staff that has music in it, or
drop an empty one. Each part picks its own sound kit. All of it is undoable, and
the undo label says what it will take back — “Undo: Move the part” rather than
“Undo”.

Actions that are not worth a permanent button live in the command palette:
`Ctrl/Cmd+K`, then type what you want to do. The palette, the keyboard and the
rail read the same command registry, which is why a shortcut and its menu entry
cannot drift apart.
