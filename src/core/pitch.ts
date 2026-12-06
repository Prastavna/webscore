// Pitch helpers: MIDI <-> note names, VexFlow keys, fretboard mapping.

const SHARP_NAMES = [
	"c",
	"c#",
	"d",
	"d#",
	"e",
	"f",
	"f#",
	"g",
	"g#",
	"a",
	"a#",
	"b",
];
const FLAT_NAMES = [
	"c",
	"db",
	"d",
	"eb",
	"e",
	"f",
	"gb",
	"g",
	"ab",
	"a",
	"bb",
	"b",
];

const LETTER_SEMITONE: Record<string, number> = {
	c: 0,
	d: 2,
	e: 4,
	f: 5,
	g: 7,
	a: 9,
	b: 11,
};

export function midiOctave(midi: number): number {
	return Math.floor(midi / 12) - 1;
}

/** Keep a transposed pitch within the MIDI range rather than off the end. */
export function clampMidi(midi: number): number {
	return Math.min(127, Math.max(0, midi));
}

/** The pitch a player reads, from the sounding pitch a note stores. */
export function toWrittenMidi(
	soundingMidi: number,
	writtenTranspose: number,
): number {
	return clampMidi(soundingMidi + writtenTranspose);
}

/** The sounding pitch, from a written pitch read out of a file or the staff. */
export function toSoundingMidi(
	writtenMidi: number,
	writtenTranspose: number,
): number {
	return clampMidi(writtenMidi - writtenTranspose);
}

/**
 * The offset the staff is drawn with. Concert view is a reading of the same
 * sounding notes, so it always draws them at zero; otherwise a part is drawn
 * the way its player reads it.
 */
export function writtenViewOffset(
	writtenTranspose: number,
	concertPitch: boolean,
): number {
	return concertPitch ? 0 : writtenTranspose;
}

/**
 * The key signature a player reads, from the concert key.
 *
 * A written offset moves the staff around the circle of fifths by the
 * interval's own spelling, not by its semitone count: a major second up adds
 * two sharps, a major sixth up adds three, a perfect fifth up adds one. That
 * mapping repeats every octave, so only the offset within an octave matters.
 * Guitar and double bass therefore keep the concert key, as an octave does.
 */
export function writtenKeyFifths(
	concertFifths: number,
	writtenTranspose: number,
): number {
	const semitones = ((writtenTranspose % 12) + 12) % 12;
	const shift = (7 * semitones) % 12;
	return concertFifths + (shift > 6 ? shift - 12 : shift);
}

/** VexFlow key like "c#/4" plus the accidental glyph to attach, if any. */
export function midiToVexKey(
	midi: number,
	keyFifths: number,
): { key: string; accidental?: string } {
	const useFlats = keyFifths < 0;
	const name = (useFlats ? FLAT_NAMES : SHARP_NAMES)[((midi % 12) + 12) % 12];
	const octave = midiOctave(midi);
	const accidental =
		name.length > 1 ? (name[1] === "#" ? "#" : "b") : undefined;
	return { key: `${name}/${octave}`, accidental };
}

/**
 * Parse a written pitch like "F#3", "Bb5" or "C4" into a MIDI number. Returns
 * null for anything unparseable — callers decide whether that is fatal.
 */
export function midiFromName(name: string): number | null {
	const match = /^([A-Ga-g])([#b]?)(-?\d)$/.exec(name.trim());
	if (!match) return null;
	const [, letter, accidental, octave] = match;
	const offset = accidental === "#" ? 1 : accidental === "b" ? -1 : 0;
	const midi =
		(Number(octave) + 1) * 12 + LETTER_SEMITONE[letter.toLowerCase()] + offset;
	return midi >= 0 && midi <= 127 ? midi : null;
}

/**
 * The letter for a pitch class, spelled the way the key signature spells it.
 *
 * Chord symbols read wrong in the other spelling — a piece in E flat calls the
 * note B flat, never A sharp — so anything naming a pitch without an octave
 * goes through here rather than assuming sharps.
 */
export function pitchClassName(pc: number, keyFifths = 0): string {
	const names = keyFifths < 0 ? FLAT_NAMES : SHARP_NAMES;
	const name = names[((pc % 12) + 12) % 12];
	return (
		name[0].toUpperCase() + name.slice(1).replace("#", "♯").replace("b", "♭")
	);
}

/** Human-readable name like "F#3". */
export function midiToName(midi: number): string {
	const name = SHARP_NAMES[((midi % 12) + 12) % 12].toUpperCase();
	return `${name}${midiOctave(midi)}`;
}

/**
 * MuseScore-style letter entry: pick the octave placing the note closest to a
 * reference pitch.
 */
export function nearestMidiForLetter(letter: string, refMidi: number): number {
	const semitone = LETTER_SEMITONE[letter.toLowerCase()];
	if (semitone === undefined) return refMidi;
	const refOctave = Math.floor(refMidi / 12);
	let best = refOctave * 12 + semitone;
	for (const oct of [refOctave - 1, refOctave + 1]) {
		const candidate = oct * 12 + semitone;
		if (Math.abs(candidate - refMidi) < Math.abs(best - refMidi)) {
			best = candidate;
		}
	}
	return Math.min(127, Math.max(0, best));
}

/**
 * The sounding pitch for a letter pressed while the staff is drawn transposed.
 *
 * Letter entry works on the pitch the reader sees, so the reference and the
 * chosen letter are both written pitches; the result goes back to sounding
 * before it is stored. With an offset that is a whole number of octaves this
 * is the same note as before transposition support, which is why guitar entry
 * keeps working.
 */
export function nearestSoundingForLetter(
	letter: string,
	refSoundingMidi: number,
	writtenTranspose: number,
): number {
	const written = nearestMidiForLetter(
		letter,
		refSoundingMidi + writtenTranspose,
	);
	return toSoundingMidi(written, writtenTranspose);
}

const INTERVAL_NAMES = [
	"a minor second",
	"a major second",
	"a minor third",
	"a major third",
	"a perfect fourth",
	"a tritone",
	"a perfect fifth",
	"a minor sixth",
	"a major sixth",
	"a minor seventh",
	"a major seventh",
];

/**
 * How a written offset reads to the player: "a major second above sounding".
 *
 * Used wherever an instrument's transposition is explained rather than shown,
 * so the same wording appears in the rail, the status bar and the first run.
 */
export function describeWrittenOffset(semitones: number): string {
	if (semitones === 0) return "at concert pitch";
	const direction = semitones > 0 ? "above" : "below";
	const distance = Math.abs(semitones);
	const octaves = Math.floor(distance / 12);
	const remainder = distance % 12;
	const parts: string[] = [];
	if (octaves > 0) {
		parts.push(octaves === 1 ? "an octave" : `${octaves} octaves`);
	}
	if (remainder > 0) parts.push(INTERVAL_NAMES[remainder - 1]);
	return `${parts.join(" and ")} ${direction} sounding`;
}

/**
 * Find a playable (string, fret) for a sounding midi pitch. Prefers the lowest
 * fret; avoids strings already used in the chord.
 *
 * `capo` raises every open string by that many semitones, so a written fret is
 * counted from the capo rather than from the nut. Reentrant tunings (a ukulele
 * is not low-to-high) still work: the search asks which string can sound the
 * pitch at the lowest fret, not which string is nearest the bottom.
 */
export function findStringFret(
	midi: number,
	strings: number[],
	usedStrings: number[] = [],
	capo = 0,
): { string: number; fret: number } | null {
	let best: { string: number; fret: number } | null = null;
	for (let i = 0; i < strings.length; i++) {
		const stringNum = i + 1;
		if (usedStrings.includes(stringNum)) continue;
		const fret = midi - strings[i] - capo;
		if (fret < 0 || fret > 24) continue;
		if (!best || fret < best.fret) best = { string: stringNum, fret };
	}
	return best;
}

/** The sounding pitch of a written (string, fret), capo included. */
export function soundingFretMidi(
	strings: number[],
	stringNum: number,
	fret: number,
	capo = 0,
): number | null {
	const open = strings[stringNum - 1];
	if (open === undefined) return null;
	return open + capo + fret;
}

export const KEY_SIGNATURES: { fifths: number; name: string; vex: string }[] = [
	{ fifths: -4, name: "A♭ major", vex: "Ab" },
	{ fifths: -3, name: "E♭ major", vex: "Eb" },
	{ fifths: -2, name: "B♭ major", vex: "Bb" },
	{ fifths: -1, name: "F major", vex: "F" },
	{ fifths: 0, name: "C major", vex: "C" },
	{ fifths: 1, name: "G major", vex: "G" },
	{ fifths: 2, name: "D major", vex: "D" },
	{ fifths: 3, name: "A major", vex: "A" },
	{ fifths: 4, name: "E major", vex: "E" },
];

export function vexKeySignature(fifths: number): string {
	return (
		{
			[-7]: "Cb",
			[-6]: "Gb",
			[-5]: "Db",
			[-4]: "Ab",
			[-3]: "Eb",
			[-2]: "Bb",
			[-1]: "F",
			0: "C",
			1: "G",
			2: "D",
			3: "A",
			4: "E",
			5: "B",
			6: "F#",
			7: "C#",
		}[fifths] ?? "C"
	);
}
