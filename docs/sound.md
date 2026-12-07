# Sound kits

The sampled kits, the synth fallback, and where the samples come from.

**Rail → Parts → "Sound for …".** Every part picks the voice it is played
with, independently of every other part. Two guitar parts in one score can be a
nylon acoustic and a distorted electric.

The choice belongs to the piece, so it is stored on the part (`Part.kitId`),
travels with the score through local save and `.webscore`, and is undoable.
MusicXML and MIDI carry the General MIDI program the kit stands for instead;
the sample set itself is a WebScore choice. What gets remembered *about you* is
only the last kit chosen per instrument, which seeds the next part you add:
`webscore.kitByInstrument` in `localStorage`.

| Instrument | Kits |
| --- | --- |
| Guitar / Ukulele | Nylon and steel acoustic, clean / jazz / muted electric, overdrive, distortion |
| Bass / 5-String Bass | Fingered, picked, upright, fretless, slap, synth |
| Piano | Concert grand, bright upright, Rhodes, FM electric, harpsichord, drawbar organ |
| Violin | Solo violin, cello, string ensemble, tremolo, pizzicato |
| Flute | Flute, piccolo, recorder, pan flute, clarinet, oboe, alto sax |
| Voice | Choir, voice oohs |
| Drums | LinnDrum LM-2, TR-808, TR-909, Casio RZ-1, CR-8000, MFB-512 |

The sampled kits above are the ones the original instruments ship with. The
new strings, winds and brass use **Built-in** until a kit is added for them;
they still export their General MIDI program, so another program opens them with
the expected sound.

**Built-in** is the default for every instrument and is what the app has always
had: the Karplus-Strong plucks, ADSR synth and synthesized drums in
`core/playback.ts`. It needs no network and is always ready, which is why it is
also the fallback — a kit that has not loaded, or will not load, plays as the
synth rather than as silence.

## Where the samples come from

All of them are free to redistribute and are fetched from their own hosts the
first time a kit is used, then kept in the Cache Storage API (`webscore-samples`)
so later sessions are instant. Loading goes through
[smplr](https://github.com/danigb/smplr) (MIT).

- Pitched kits are General MIDI programs from
  [Benjamin Gleitzman's pre-rendered soundfonts](https://github.com/gleitz/midi-js-soundfonts),
  FluidR3_GM bank. Roughly 1.6–2.9 MB each; the picker says how much before it
  fetches anything.
- Drum kits are sampled machines from `smpldsnds.github.io` — 0.2–1.4 MB each.

Nothing is bundled: the build grows by smplr itself (~36 kB gzipped) and not by
a byte of audio.

## What this costs and does not do

- **A kit is a sound, not a transposition.** Choosing Cello on a violin part
  plays cello samples at the written pitch; it does not move the part down or
  change its range. The staff, clef and range still come from the instrument.
- Pressing Play waits up to 20 seconds for a kit that is still downloading, so a
  piece does not open on the synth and change timbre a second in. Past that it
  starts anyway on the synth, and the download carries on for next time.
- Playing out to a MIDI module sends the kit's General MIDI program, and so does
  `.mid` export — a part set to Upright leaves as GM 33 rather than as the
  instrument's default. What a module makes of that is the module's business.
- Machines disagree about how many drums they have. The TR-808 and TR-909 each
  have one tom sample, so all three tom voices on the staff strike it; the
  CR-8000 and MFB-512 have no ride separate from their cymbal.
- Velocity reaches sampled kits (they were recorded at a range of levels) from
  the written dynamic, with the old default level where a note has none. Accent
  and marcato raise it; staccato shortens the note rather than changing level.
