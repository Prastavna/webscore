# MIDI hardware compatibility

What real keyboards and kits do, recorded by the people who plugged them in.

**No result has been recorded yet.** The in-app harness and this matrix exist,
but the results table ships empty on purpose. Everything in
[MIDI in and out](midi.md) was driven through simulated ports; the pass that
needs a real device is still to be done.

## Running the in-app check

1. Open WebScore over `https://` or `localhost` in a Chromium-based browser.
   Safari has no Web MIDI, and a plain `http://` page cannot ask for it.
2. Press `Ctrl/Cmd+K` and choose **Open privacy and diagnostics**.
3. Find **MIDI hardware check** and press **Start check**. Grant MIDI access if
   the browser asks.
4. Press a few keys or pads, hold and release the sustain pedal, move the pitch
   wheel, change a program, and play through the output if the device has one.
   With the check still running, unplug the device and plug it back in.
5. Press **Download report**. It saves a Markdown file named
   `webscore-midi-YYYY-MM-DD.md`.

The report contains the environment, every port seen, the checklist, counts, a
sample of captured messages, hot-plug changes and the observed timing. It never
contains score, file or account data. Device names and raw MIDI bytes are kept
because they are the evidence. The header records the report schema
(`webscore-midi-diagnostics/1`), so an old paste stays readable if the shape
changes.

### What the checklist means

| Check | Required | How to satisfy it |
| --- | --- | --- |
| Web MIDI available | Yes | Use a Chromium-based browser. |
| Secure origin | Yes | Load the app over `https://` or `localhost`. |
| Input port seen | Yes | Plug in the keyboard or kit and grant access. |
| Note-on captured | Yes | Press one key or pad while the check runs. |
| Note-off captured | Yes | Release it. Note-on with velocity 0 counts. |
| Sustain pedal captured | No | Press and release the pedal. |
| Pitch bend captured | No | Move the wheel from centre to an end and back. |
| Hot-plug add and remove observed | No | Unplug and replug while the check runs. |
| Output port seen | No | A module or synth appears in the output list. |

`Pass` and `Fail` apply to required checks. `Warn` marks an optional check that
was not seen, or a hot-plug test that only worked one way. `Untested` means the
check has not run, or access was never granted.

### What the timing numbers mean

The report gives the interval between successive note-ons and the jitter around
the median interval, both from the browser's own `timeStamp` and both in
milliseconds. It also shows how far handling trailed that timestamp. These are
observed timing figures, **not audio round-trip latency**: an input-only port
cannot measure how long a note took to reach the speakers. Judge that by ear and
record it in the notes column.

## Test matrix

Copy this header for each device, connection and browser/OS combination. A
keyboard that works over USB may behave differently over Bluetooth or through a
DIN interface, so those are separate rows.

| Date | Browser + version | OS | Device + connection | Ports detected | Note on/off | Velocity | Sustain pedal | Pitch bend | Modulation | Program change | Output routing | Hot-plug | Measured jitter | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |

## Protocol and quality checklist

Run these against each row. A required failure is worth investigating before a
device is called compatible.

- **Hot-plug both ways.** With the check running, unplug the device: the port
  should leave the list and no note should stay sounding. Plug it back in: it
  should reappear and play without reloading the page.
- **Pedal down and up.** Sustain should hold a note past its key release, and
  lifting the pedal should end the held notes. Note whether the pedal sends
  `0/127` or a continuous sweep.
- **Channel selection.** Send on channel 1 and on channel 16. The input filter
  should accept the chosen channel and ignore the others.
- **Velocity.** A soft press and a hard press should differ, and a note-on with
  velocity 0 must release the note rather than hang it.
- **Pitch bend.** Bend to both ends and return to centre. No note should stay
  bent after release.
- **Modulation, volume and pan.** CC 1, 7 and 10 should be reported. A device
  that sends a different CC for "modulation" is worth a note.
- **Program change.** For an input, record the program number it sends. For an
  output, confirm the program change is sent before the first note.
- **Output routing.** Choose the module as **Play through**, play the score, and
  stop mid-phrase. The remaining notes should be dropped and all-notes-off sent
  on every channel.
- **Stuck notes.** Hold a chord, stop playback, unplug the device, and change the
  route. Nothing should keep sounding.
- **Octave and transpose aliases.** Shift the octave through its full range.
  On a kit, confirm the pads that share a voice in `DEVICE_NOTE_ALIASES` land
  where the staff expects; a pad that writes nothing is a failure, not a
  preference.
- **Latency feel.** Play a short phrase and describe whether it feels early,
  late or correct. Record the measured jitter beside that judgement.
- **Connection type.** Mark USB, DIN through an interface, or Bluetooth. For
  Bluetooth, note reconnection behaviour and any wake-up delay.

## Recording a result

- One row per device, connection, browser and OS. Do not merge a USB pass with a
  Bluetooth failure.
- Put `pass`, `warn`, `fail` or `not tested` in each cell. Add the evidence in
  Notes rather than turning the cell into a paragraph.
- Keep the downloaded report with the row if the result is published. Review it
  first: it lists device names and identifiers.
- A pass on one unit is evidence for that unit, not a promise about every
  firmware revision of the same model.

## Results

No real result has been recorded yet. The row below is fabricated to show the
shape and must be replaced before publishing; do not leave it looking like
evidence.

| Date | Browser + version | OS | Device + connection | Ports detected | Note on/off | Velocity | Sustain pedal | Pitch bend | Modulation | Program change | Output routing | Hot-plug | Measured jitter | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2026-01-01 | Chromium 131 | Linux | Example Keys 49, USB | 1 in, 0 out | pass | 1–127 | pass | pass | pass | not tested | n/a | add only | 12 ms | **example — replace with a real result** |

## Known limits

- The table started empty. It stays honest only if every row came from a real
  device.
- The check cannot measure audio round-trip latency, and the report says so.
- System-exclusive permission is not requested; sysex messages may be absent
  even on a device that sends them to other software.
- Web MIDI is Chromium-only in practice, so a Safari or Firefox result is a
  check of the app's fallback copy, not of the device.
