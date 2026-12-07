// The touch surface is only as trustworthy as the maths beneath it.

import { describe, expect, it } from "vite-plus/test";

import {
	defaultTouchEntry,
	diatonicMidi,
	fretboardMidi,
	keySignatureStep,
	pianoKeyboard,
	pianoRangeLabel,
	pitchFromStaffTap,
} from "./touch";

describe("on-screen keybed", () => {
	it("lays out two octaves of white and black keys", () => {
		const keys = pianoKeyboard(60, 2);
		const whites = keys.filter((key) => !key.black);
		const blacks = keys.filter((key) => key.black);
		expect(whites).toHaveLength(14);
		expect(blacks).toHaveLength(10);
		expect(whites[0].label).toBe("C4");
		expect(whites[whites.length - 1].label).toBe("B5");
		expect(keys[0].midi).toBe(60);
		expect(keys[keys.length - 1].midi).toBe(83);
	});

	it("starts the keybed at the requested octave and names the range", () => {
		const keys = pianoKeyboard(36, 2);
		expect(keys[0].label).toBe("C2");
		expect(pianoRangeLabel(36, 2)).toBe("C2–B3");
	});

	it("centres each black key over the boundary it belongs to", () => {
		const keys = pianoKeyboard(60, 1);
		const cSharp = keys.find((key) => key.label === "C#4");
		expect(cSharp?.black).toBe(true);
		// Seven white keys: the C/D boundary is one seventh across.
		expect((cSharp?.leftPct ?? 0) + (cSharp?.widthPct ?? 0) / 2).toBeCloseTo(
			100 / 7,
			5,
		);
		expect(cSharp?.leftPct).toBeLessThan(100 / 7);
	});
});

describe("fretboard touch", () => {
	// Standard guitar, string 1 first.
	const guitar = [64, 59, 55, 50, 45, 40];

	it("maps a string and fret to sounding pitch, capo included", () => {
		expect(fretboardMidi(guitar, 1, 0)).toBe(64);
		expect(fretboardMidi(guitar, 2, 1)).toBe(60);
		expect(fretboardMidi(guitar, 6, 3)).toBe(43);
		expect(fretboardMidi(guitar, 2, 1, 2)).toBe(62);
	});

	it("refuses a fret or string outside the board", () => {
		expect(fretboardMidi(guitar, 1, 25)).toBeNull();
		expect(fretboardMidi(guitar, 7, 0)).toBeNull();
		expect(fretboardMidi(guitar, 1, 1.5)).toBeNull();
	});
});

describe("staff tap to pitch", () => {
	const treble = {
		topLineY: 40,
		lineSpacing: 10,
		clef: "treble" as const,
		keyFifths: 0,
		writtenOffset: 0,
	};

	it("reads the top line, spaces and lines of the treble staff", () => {
		expect(pitchFromStaffTap({ ...treble, y: 40 })?.writtenMidi).toBe(77);
		// A space down is one letter down: E5.
		expect(pitchFromStaffTap({ ...treble, y: 45 })?.writtenMidi).toBe(76);
		// A line down is two: D5.
		expect(pitchFromStaffTap({ ...treble, y: 50 })?.writtenMidi).toBe(74);
	});

	it("reads bass clef from its own top line", () => {
		const pitch = pitchFromStaffTap({
			...treble,
			clef: "bass",
			y: 40,
		});
		expect(pitch?.writtenMidi).toBe(57); // A3
	});

	it("spells the tap according to the written key signature", () => {
		// G major raises F, so the top line of the treble staff is F sharp.
		expect(
			pitchFromStaffTap({ ...treble, y: 40, keyFifths: 1 })?.writtenMidi,
		).toBe(78);
		// F major lowers B; a B on the middle line sounds as B flat.
		expect(
			pitchFromStaffTap({ ...treble, y: 60, keyFifths: -1 })?.writtenMidi,
		).toBe(70);
	});

	it("turns written pitch back into the part's sounding pitch", () => {
		const guitar = pitchFromStaffTap({
			...treble,
			y: 40,
			writtenOffset: 12,
		});
		expect(guitar?.writtenMidi).toBe(77);
		expect(guitar?.soundingMidi).toBe(65);
	});

	it("refuses a percussion staff and a tap far off the staff", () => {
		expect(
			pitchFromStaffTap({ ...treble, clef: "percussion", y: 40 }),
		).toBeNull();
		expect(pitchFromStaffTap({ ...treble, y: 500 })).toBeNull();
	});
});

describe("key signatures", () => {
	it("raises the letters in the order of sharps", () => {
		expect(keySignatureStep(3, 1)).toBe(1); // F
		expect(keySignatureStep(0, 1)).toBe(0); // C
		expect(keySignatureStep(0, 2)).toBe(1); // C in D major
		expect(diatonicMidi(38, 1)).toBe(78); // F#5
	});

	it("lowers the letters in the order of flats", () => {
		expect(keySignatureStep(6, -1)).toBe(-1); // B
		expect(keySignatureStep(3, -1)).toBe(0); // F
		expect(diatonicMidi(34, -1)).toBe(70); // B♭4
	});
});

describe("touch entry default", () => {
	it("is offered on a coarse pointer and not on a fine one", () => {
		expect(defaultTouchEntry(true)).toBe(true);
		expect(defaultTouchEntry(false)).toBe(false);
	});
});
