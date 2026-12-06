// Chord symbols as text, and the one thing they need beyond a string:
// transposition.
//
// A chord is stored at concert pitch, like every other pitch in the model.
// A written-pitch part draws it transposed by the same offset as its notes,
// and a flat key spells the result with flats. The suffix is left alone: it is
// relative to the root ("m7♭5" stays "m7♭5" when the root moves).

import { nameChord } from "./chords";
import { pitchClassName } from "./pitch";

interface ParsedChord {
	root: number;
	suffix: string;
	bass?: number;
}

const LETTERS: Record<string, number> = {
	C: 0,
	D: 2,
	E: 4,
	F: 5,
	G: 7,
	A: 9,
	B: 11,
};

function accidentalOffset(value: string): number {
	if (value === "#" || value === "♯") return 1;
	if (value === "b" || value === "♭") return -1;
	return 0;
}

/** Trim and collapse whitespace, keeping the player's spelling. */
export function normalizeChord(text: string): string {
	return text.trim().replace(/\s+/g, " ").slice(0, 32);
}

/** "N.C." and "no chord" are directions, not transposable harmony. */
export function isNoChord(text: string): boolean {
	return /^(n\.?c\.?|no chord)$/i.test(text.trim());
}

/** Parse a symbol like "Cmaj7", "D/F♯" or "B♭m7". */
export function parseChord(text: string): ParsedChord | null {
	const clean = normalizeChord(text);
	if (!clean || isNoChord(clean)) return null;
	const match = /^([A-Ga-g])([#b♯♭]?)(.*?)(?:\/([A-Ga-g])([#b♯♭]?))?$/.exec(
		clean,
	);
	if (!match) return null;
	const [, letter, accidental, suffix, bassLetter, bassAccidental] = match;
	const root =
		(LETTERS[letter.toUpperCase()] + accidentalOffset(accidental) + 12) % 12;
	const parsed: ParsedChord = { root, suffix: suffix.trim() };
	if (bassLetter) {
		parsed.bass =
			(LETTERS[bassLetter.toUpperCase()] +
				accidentalOffset(bassAccidental ?? "") +
				12) %
			12;
	}
	return parsed;
}

/**
 * Move a chord symbol by semitones, spelled for the key that will read it.
 *
 * `keyFifths` is the written key the chart or staff is in. A flat key gets
 * flat roots, so transposing C major up a minor third in E flat reads E♭, not
 * D♯.
 */
export function transposeChord(
	text: string,
	semitones: number,
	keyFifths = 0,
): string {
	const clean = normalizeChord(text);
	if (!clean || semitones === 0 || isNoChord(clean)) return clean;
	const parsed = parseChord(clean);
	if (!parsed) return clean;
	const root = pitchClassName(parsed.root + semitones, keyFifths);
	const bass =
		parsed.bass === undefined
			? ""
			: `/${pitchClassName(parsed.bass + semitones, keyFifths)}`;
	return `${root}${parsed.suffix}${bass}`;
}

/**
 * The text drawn on the page: the stored concert chord moved into the part's
 * written key, or a concert chart left alone.
 */
export function chordForDisplay(
	text: string,
	writtenOffset: number,
	keyFifths: number,
): string {
	return transposeChord(text, writtenOffset, keyFifths);
}

/**
 * The chord symbol for a set of sounding notes, or null when nothing fits.
 *
 * `core/chords.ts` already names the harmony; this is the bridge from that
 * naming to the text a chart stores. It is deliberately only a suggestion for
 * the button in the rail — the person can type anything.
 */
export function chordTextFromNotes(
	midis: number[],
	keyFifths: number,
): string | null {
	return nameChord(midis, keyFifths);
}
