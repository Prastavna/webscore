# MIDI in and out

Play in, record a take, route control and exchange `.mid` files.

**Ctrl+K → "Connect a MIDI keyboard".** Play notes in, record a take against a
click — or free, and let it name its own tempo — send the score to a sound
module, and read or write `.mid` files.

Web MIDI needs a Chromium browser on a secure origin — Safari has none, and the
in-app copy says so rather than failing silently. Where the Permissions API is
available the app reconnects on load without prompting anyone who has no
keyboard plugged in.

Ports are supposed to announce themselves as they come and go, and the device
list keeps itself current when they do. When they do not — a port that arrives
while the tab is in the background, a driver that presents itself without firing
`statechange` — the only evidence is a keyboard that is plugged in and missing
from the list, and unplugging it to make it appear is not a fix. The **refresh
button** beside *MIDI in* (also `Ctrl+K → "Look for MIDI devices again"`) reads
the port lists again and attaches listeners to anything new, so a device that
never announced itself both appears and plays.

| Stage | Where | File |
| --- | --- | --- |
| Ports, permission, hot-plug, note and control parsing | Browser (Web MIDI) | `src/core/midi.ts` |
| Status, filtering, recording, routing | Pinia | `src/stores/midi.ts` |
| Monitoring, click, count-in, playing out | Web Audio + Web MIDI | `src/core/playback.ts` |
| Take → `ScoreEvent[]` | Browser, deterministic, shared with transcription | `src/core/arrange.ts` |
| Standard MIDI File read and write | Browser, deterministic | `src/core/smf.ts` |
| Naming the notes under the fingers | Browser | `src/core/chords.ts` |

`core/midi.ts` knows about hardware and nothing else — ports, bytes, and what is
still plugged in. It does not filter by device or channel, because which traffic
counts is a preference rather than a fact, and it never mentions the score. Every
feature below sits on top of one `onNote`/`onControl` subscription.

## Playing in

Each note is written at the armed duration; notes struck within 45 ms of each
other become one chord. The rail names what is held — `Cmaj7`, `Am/C` — spelled
the way the key signature spells it, and only when the shape matches exactly, on
the grounds that a wrong chord symbol reads as a claim rather than a guess.

Incoming notes are sounded through the app's own synth with the voice the part
plays back with, so a controller without speakers is audible and monitoring
agrees with playback. Velocity sets how loud that monitoring is; a take uses it
to weigh onsets, but no dynamic is written from it. Dynamics are a written mark
you add on the rail or in the palette.

The octave shift, for controllers too short to reach the register being written,
applies to pitched parts only. A drum pad's note number names a voice rather than
a register, so transposing it lands on a different drum. Kits also send more pads
than the sixteen voices the staff has, so `DEVICE_NOTE_ALIASES` in
`src/core/instruments.ts` folds the extras onto the voice they are notated as —
the 40/43/44 entries are measured off an Alesis Nitro Max, the rest are the
standard GM names and are untested against hardware.

Real devices can be checked without leaving the app: the
[MIDI hardware check](midi-compatibility.md) records ports, notes, pedal, pitch
bend, program change, hot-plug and observed jitter, then downloads a Markdown
report to paste into the compatibility matrix.

## Recording a take

With the click on, **the click defines the grid**: the take is anchored to the
count-in downbeat, not to your first note, because otherwise you play along to
one grid and are written onto another. The count-in and the click that follows it
are one unbroken pulse, and the downbeat is named on both the audio clock and
`performance.now()` at once so timer jitter cannot shift a whole take. Notes
played *during* the count-in are dropped: the score starts at bar one and has
nowhere to put anything before it.

With the click off, the older behaviour stands — nothing is captured until the
first note lands, so there is no dead air to trim — and **the take sets the
tempo**. There is no click to have followed, so the number in the tempo box is a
default rather than a fact, and notating a take at 96 as though it were at 120 is
not a rounding error but a different piece. The estimate comes from the same
onset autocorrelation audio import uses, plus two things a played-in take can
afford that a recording cannot: the peak is interpolated between bins, since MIDI
onsets are exact, and each candidate period is ranked by how squarely the playing
would sit on a grid at that tempo. That last one is what stops a bar of
sixteenths reading as a limp at the nearest ordinary tempo.

A take joining a score that already has notes in it does *not* set the tempo: it
has to fit the music already written, and re-timing the first part to suit the
second is not a decision a recording gets to make. Play the second take to the
click.

What survives of the old ambiguity is the metrical level. Above roughly 180 bpm a
take tends to be written half-time — eighths at 190 come out as sixteenths at 95
— because nothing in the onsets distinguishes the two and the faster reading is
the less usual one. It sounds identical on playback; only the notation differs.
Type the tempo in and record to the click if the distinction matters.

- **Sustain pedal** (CC 64) defers note-off rather than obeying it, so a pedalled
  chord notates as held instead of as a row of staccato blips.
- **Input latency** pulls every captured hit earlier by one figure, covering both
  the delay before the message arrives and the player's own compensation.
- **Quantization** is the same machinery audio transcription uses, at an eighth,
  sixteenth or thirty-second grid — or, by default, at whichever of the three the
  take turns out to be in. That is read off the shortest gap you played
  *repeatedly*, taken as the 15th percentile of the gaps between onsets so that
  one flam or one crosstalked pad cannot drag the whole take onto a finer grid
  than it deserves. Quantizing finer than what was played is not free: every hair
  of human timing survives as a thirty-second figure nobody intended.

Because that machinery is literal about what was played, a detached note becomes
a note plus a rest — 400 ms of a 500 ms beat is a dotted eighth and a sixteenth
rest, not a quarter. Play legato if you want quarters.

## Routing and control

Each input can be muted on its own and the whole stream narrowed to one channel,
which is what makes a keyboard and a kit on the same computer usable: without it
the kit's pads land in whichever part the cursor happens to be in.

A footswitch or knob can be bound to start/stop recording, writing hits,
monitoring, the click, or an octave either way. Binding is by learning — arm an
action and press the pedal — because nobody knows what their pedal sends.
Bindings fire on the press and ignore the release, since a switch sends both
edges. CC 64 keeps meaning sustain unless it is deliberately bound to something
else.

## Playing out to a module

Choosing **Play through** sends both the score and the notes you play to a MIDI
output. Messages carry timestamps and the browser holds them until due, so the
same rolling lookahead that builds audio nodes hands whole phrases to the port
early and they still arrive in time.

- Percussion is pinned to channel 10 where General MIDI expects it; the same
  allocator serves playback and `.mid` export (`gmChannels`).
- Program changes go out before the first note.
- Drum notes are gated at 100 ms — percussion ignores note-off, and a module that
  does not would hold a kick written as a whole note for two seconds.
- The built-in sounds go quiet unless **Sounding here too** is on, since two
  copies of a note a few milliseconds apart is usually a fault.
- **Output latency** is kept per port, because it is a fact about the hardware.
  Playback compensates by sending early — and widens its pre-roll so that
  "earlier" is still in the future. Monitoring cannot, since a message cannot be
  sent before the key is pressed, so it holds the *local* note back instead.

Stopping is deliberate: the rest of the piece is already queued on the port, so
stop drops what is pending and sends all-notes-off on all sixteen channels. The
same happens when the route changes, when MIDI is switched off, and when the
module is unplugged — which also puts playback back on the built-in synth.

## `.mid` files

**Ctrl+K → "Export a MIDI file" / "Import a MIDI file".**

Writing is exact. The model already counts time in ticks at 480 PPQ, which is a
legal SMF division, so every event lands on the tick it was written on. Format 1
keeps one track per part. Repeats, endings and jumps are expanded first, ties are
merged into single notes and voices are combined, so a DAW hears the performance
the score describes. Written dynamics become note velocities, and a bar tempo is
written at every occurrence.

Reading cannot be exact and does not pretend to be: a file holds overlapping
notes at arbitrary ticks, while an imported track is quantized into one voice per
staff. Imported tracks go through the same quantizer a played-in take does, so a
file already on the grid survives unchanged and a humanised one is straightened.
A note held across a barline comes back as separate events rather than a tie.
Notes are grouped by track **and** channel, so a format 0 file comes back as
separate parts. Writing merges a part's staves by absolute tick, so a grand
staff leaves as one simultaneous track rather than two in sequence.

Silence is the awkward part, since a file records it only by omission. Leading
rests are trimmed by whole bars — trimming to the first note would delete an
anacrusis — and a track is written to its part's full length so trailing rests
survive, with the importer padding to that length up to one bar.

SMPTE-timed files are refused with a sentence saying so, as are files with no
header, no timebase, and no notes.

## What this does not do

- **No hardware result has been recorded yet.** The in-app
  [MIDI hardware check](midi-compatibility.md) and its compatibility matrix now
  exist, but the matrix ships empty; everything above was driven through
  simulated ports. The drum aliases, pedal and latency figures in particular
  still want a pass with a keyboard and a kit actually plugged in.
- No dynamics are captured from playing. A take's velocity is heard while
  monitoring and used to weigh onsets, but the written score keeps no dynamic
  from it; the notes play at the default level until you add one. Written
  dynamics are sent and exported.
- No MIDI clock, and the metronome is not sent out — the click is a local aid.
