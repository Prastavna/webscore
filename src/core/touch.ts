// Touch helpers: what a finger on the glass means before it reaches a store.
//
// The keyboard is still the first instrument, but a phone has no letter keys
// and no hover. These functions turn a screen position into a pitch, lay out a
// keybed, and name the few timings a touch gesture needs. Keeping the maths
// here means the canvas only has to supply geometry, and every mapping can be
// tested without a browser.

import type { Clef } from "./model";
import { midiToName, soundingFretMidi } from "./pitch";

/** A key on the on-screen keybed, positioned as a percentage of its width. */
export interface PianoKey {
	midi: number;
	label: string;
	black: boolean;
	/** Left edge, as a percentage of the whole keybed. */
	leftPct: number;
	/** Width, as a percentage of the whole keybed. */
	widthPct: number;
}

const WHITE_PITCH_CLASSES = new Set([0, 2, 4, 5, 7, 9, 11]);
/** Black keys sit on the boundary after these white pitch classes. */
const BLACK_WIDTH_RATIO = 0.62;

/** How long a finger must rest before a press becomes a selection. */
export const LONG_PRESS_MS = 500;
/** A press that wanders further than this is a scroll, not a tap. */
export const TAP_SLOP_PX = 8;
/** Two taps closer together than this are a double-tap. */
export const DOUBLE_TAP_MS = 320;
/** And this far apart. */
export const DOUBLE_TAP_SLOP_PX = 30;

/**
 * White and black keys for a keybed beginning on `startMidi`.
 *
 * The white keys divide the width evenly; black keys are centred over the
 * boundary after C, D, F, G and A. Both kinds are returned in pitch order, so
 * the caller can render white keys in a flexible row and black keys on top
 * without recomputing the arithmetic.
 */
export function pianoKeyboard(startMidi: number, octaves = 2): PianoKey[] {
	const count = Math.max(1, Math.floor(octaves));
	const whiteCount = count * 7;
	const whiteWidth = 100 / whiteCount;
	const blackWidth = whiteWidth * BLACK_WIDTH_RATIO;
	const keys: PianoKey[] = [];
	let whites = 0;
	for (let offset = 0; offset < count * 12; offset++) {
		const midi = Math.min(127, startMidi + offset);
		const pitchClass = ((midi % 12) + 12) % 12;
		const black = !WHITE_PITCH_CLASSES.has(pitchClass);
		if (black) {
			keys.push({
				midi,
				label: midiToName(midi),
				black,
				leftPct: whites * whiteWidth - blackWidth / 2,
				widthPct: blackWidth,
			});
		} else {
			keys.push({
				midi,
				label: midiToName(midi),
				black,
				leftPct: whites * whiteWidth,
				widthPct: whiteWidth,
			});
			whites++;
		}
	}
	return keys;
}

/** "C4–B5" for the two octaves beginning at `startMidi`. */
export function pianoRangeLabel(startMidi: number, octaves = 2): string {
	const count = Math.max(1, Math.floor(octaves));
	return `${midiToName(startMidi)}–${midiToName(startMidi + count * 12 - 1)}`;
}

/**
 * The sounding pitch of one fretboard cell.
 *
 * String 1 is the highest, as the tab staff is drawn. A capo raises the open
 * string, so a written fret is counted from the capo rather than from the nut.
 * A fret outside the board is refused rather than wrapped onto another pitch.
 */
export function fretboardMidi(
	tuning: number[],
	stringNumber: number,
	fret: number,
	capo = 0,
): number | null {
	if (!Number.isInteger(fret) || fret < 0 || fret > 24) return null;
	if (stringNumber < 1 || stringNumber > tuning.length) return null;
	return soundingFretMidi(tuning, stringNumber, fret, capo);
}

/**
 * The written pitch on the top line of each clef, as a diatonic number.
 *
 * A diatonic number counts letters rather than semitones: C4 is 28, D4 is 29,
 * and octaves add seven. That is what makes a staff position a subtraction
 * rather than a lookup table of ledger lines.
 */
export const STAFF_TOP_DIATONIC: Record<Exclude<Clef, "percussion">, number> = {
	treble: 38, // F5
	bass: 26, // A3
	alto: 32, // G4
	tenor: 30, // E4
};

const LETTER_SEMITONE = [0, 2, 4, 5, 7, 9, 11];
const SHARP_ORDER = [3, 0, 4, 1, 5, 2, 6]; // F C G D A E B
const FLAT_ORDER = [6, 2, 5, 1, 4, 0, 3]; // B E A D G C F

/**
 * Whether the key signature raises or lowers a letter.
 *
 * The order of sharps and flats is fixed, so a key with three sharps alters
 * F, C and G and leaves every other letter natural. This is what lets a tap on
 * the F line mean F sharp in G major without asking a second question.
 */
export function keySignatureStep(letter: number, fifths: number): -1 | 0 | 1 {
	if (fifths > 0) {
		return SHARP_ORDER.slice(0, Math.min(7, fifths)).includes(letter) ? 1 : 0;
	}
	if (fifths < 0) {
		return FLAT_ORDER.slice(0, Math.min(7, -fifths)).includes(letter) ? -1 : 0;
	}
	return 0;
}

/** The written MIDI pitch of a diatonic number, spelled by the key signature. */
export function diatonicMidi(diatonic: number, keyFifths: number): number {
	const octave = Math.floor(diatonic / 7);
	const letter = ((diatonic % 7) + 7) % 7;
	const semitone =
		LETTER_SEMITONE[letter] + keySignatureStep(letter, keyFifths);
	return Math.min(127, Math.max(0, (octave + 1) * 12 + semitone));
}

export interface StaffTap {
	/** Tap position, in the same coordinates as the stave geometry. */
	y: number;
	/** The stave's top line, from `Stave.getYForLine(0)`. */
	topLineY: number;
	/** The distance between two staff lines. */
	lineSpacing: number;
	clef: Clef;
	/** The written key signature on this staff. */
	keyFifths: number;
	/** Written minus sounding: what to subtract to store the pitch. */
	writtenOffset: number;
}

export interface TapPitch {
	/** Diatonic steps below the top line; negative is above it. */
	step: number;
	writtenMidi: number;
	soundingMidi: number;
}

/**
 * The pitch a tap on a staff denotes.
 *
 * A line is two diatonic steps from the next line; a space is one. The tap is
 * rounded to the nearest of those positions, the key signature spells it, and
 * the part's written offset turns the page's pitch back into the sounding pitch
 * the model stores. A percussion staff has no pitch to read, and a tap far
 * outside the stave is refused rather than clamped onto a note nobody aimed at.
 */
export function pitchFromStaffTap(input: StaffTap): TapPitch | null {
	if (input.clef === "percussion" || input.lineSpacing <= 0) return null;
	const step = Math.round((input.y - input.topLineY) / (input.lineSpacing / 2));
	// Two ledger lines beyond the staff is still a visible position; further
	// away the tap is more likely a scroll than an insertion.
	if (Math.abs(step) > 20) return null;
	const top = STAFF_TOP_DIATONIC[input.clef];
	const writtenMidi = diatonicMidi(top - step, input.keyFifths);
	const soundingMidi = Math.min(
		127,
		Math.max(0, writtenMidi - input.writtenOffset),
	);
	return { step, writtenMidi, soundingMidi };
}

/**
 * Whether the touch layout is offered on first visit.
 *
 * A phone or tablet gets it; a laptop keeps the rail and the keyboard until
 * asked, because an on-screen Octave row is noise when a real one is under the
 * hands.
 */
export function defaultTouchEntry(coarsePointer: boolean): boolean {
	return coarsePointer;
}
