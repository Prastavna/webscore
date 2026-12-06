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
	return KEY_SIGNATURES.find((k) => k.fifths === fifths)?.vex ?? "C";
}
