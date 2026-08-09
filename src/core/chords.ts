// Naming the notes under the fingers.
//
// The rail shows what is being held while you play, and letters stop being
// readable at three notes: "C4 E4 G4 B4" is a shape you decode, "Cmaj7" is one
// you recognise. So this turns held pitches into a chord symbol.
//
// Only exact matches are named. A wrong symbol is worse than none — it reads as
// a claim about the harmony rather than as a guess — so anything the table
// below does not cover returns null and the caller keeps showing letters.

import { pitchClassName } from "./pitch";

/**
 * Chord shapes, as semitone intervals above the root.
 *
 * Written as sorted, deduplicated pitch classes, which is also how a held set
 * is reduced before lookup: voicing, octave and doubling are exactly what a
 * chord symbol throws away, so "C3 E4 G4 C5" and "E3 G3 C4" both find C major.
 */
const SHAPES: Record<string, string> = {
	// Two notes. Only the fifth is unambiguous enough to name; a bare third
	// could be either mode's, and naming one of them would be a coin toss.
	"0,7": "5",

	// Triads.
	"0,4,7": "",
	"0,3,7": "m",
	"0,3,6": "dim",
	"0,4,8": "aug",
	"0,5,7": "sus4",
	"0,2,7": "sus2",

	// Sevenths and sixths.
	"0,4,7,11": "maj7",
	"0,4,7,10": "7",
	"0,3,7,10": "m7",
	"0,3,7,11": "m(maj7)",
	"0,3,6,10": "m7♭5",
	"0,3,6,9": "dim7",
	"0,4,7,9": "6",
	"0,3,7,9": "m6",
	"0,2,4,7": "add9",
	"0,5,7,10": "7sus4",
	"0,4,6,10": "7♭5",
	"0,4,8,10": "7♯5",

	// Ninths, with the fifth present. The rootless and fifthless voicings a
	// pianist actually plays are deliberately absent: they are ambiguous
	// without a bass player, and this only sees one pair of hands.
	"0,2,4,7,10": "9",
	"0,2,4,7,11": "maj9",
	"0,2,3,7,10": "m9",
};

/**
 * Name a set of sounding MIDI notes, or null when nothing fits.
 *
 * Inversions are named as slash chords against the lowest note, which is what
 * the player's left hand is actually doing — an A minor triad over C is "Am/C"
 * and not, misleadingly, "C6".
 */
export function nameChord(midis: number[], keyFifths = 0): string | null {
	if (midis.length < 2) return null;

	const bass = Math.min(...midis);
	const classes = [...new Set(midis.map((m) => ((m % 12) + 12) % 12))].sort(
		(a, b) => a - b,
	);
	if (classes.length < 2) return null;

	// The bass is tried first so a root-position chord never comes back as an
	// inversion of some other chord that happens to also match.
	const bassClass = ((bass % 12) + 12) % 12;
	const roots = [bassClass, ...classes.filter((c) => c !== bassClass)];

	for (const root of roots) {
		const key = classes
			.map((c) => (c - root + 12) % 12)
			.sort((a, b) => a - b)
			.join(",");
		const quality = SHAPES[key];
		if (quality === undefined) continue;
		const name = pitchClassName(root, keyFifths) + quality;
		return root === bassClass
			? name
			: `${name}/${pitchClassName(bassClass, keyFifths)}`;
	}
	return null;
}
