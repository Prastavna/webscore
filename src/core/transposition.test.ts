// Written vs sounding pitch: registry offsets, the global view, and letter
// entry reading the page instead of the model's sounding numbers.
import { describe, expect, it } from "vite-plus/test";

import {
	getInstrument,
	instrumentWrittenTranspose,
	writtenTransposeFor,
} from "./instruments";
import {
	describeWrittenOffset,
	midiToName,
	nearestSoundingForLetter,
	toSoundingMidi,
	toWrittenMidi,
	writtenKeyFifths,
	writtenViewOffset,
} from "./pitch";

describe("written transpose registry", () => {
	it("keeps the octave conventions and the chromatic transpositions apart", () => {
		expect(writtenTransposeFor({ instrumentId: "piano" })).toBe(0);
		expect(writtenTransposeFor({ instrumentId: "guitar" })).toBe(12);
		expect(writtenTransposeFor({ instrumentId: "doublebass" })).toBe(12);
		expect(writtenTransposeFor({ instrumentId: "clarinet" })).toBe(2);
		expect(writtenTransposeFor({ instrumentId: "trumpet" })).toBe(2);
		expect(writtenTransposeFor({ instrumentId: "altsax" })).toBe(9);
		expect(writtenTransposeFor({ instrumentId: "horn" })).toBe(7);
		expect(writtenTransposeFor({ instrumentId: "tenorsax" })).toBe(14);
	});

	it("adds the octave convention to a chromatic transpose", () => {
		expect(instrumentWrittenTranspose(getInstrument("doublebass"))).toBe(12);
		expect(instrumentWrittenTranspose(getInstrument("clarinet"))).toBe(2);
	});

	it("lets an imported part override the registry", () => {
		expect(
			writtenTransposeFor({ instrumentId: "clarinet", writtenTranspose: 3 }),
		).toBe(3);
		expect(
			writtenTransposeFor({ instrumentId: "piano", writtenTranspose: -12 }),
		).toBe(-12);
	});
});

describe("written view offset", () => {
	it("draws written pitch by default and zero in concert view", () => {
		expect(writtenViewOffset(2, false)).toBe(2);
		expect(writtenViewOffset(2, true)).toBe(0);
		expect(writtenViewOffset(12, true)).toBe(0);
		expect(writtenViewOffset(0, false)).toBe(0);
	});
});

describe("written pitch conversion", () => {
	it("round-trips sounding and written numbers", () => {
		for (const offset of [2, 7, 9, 12, 14, 21, -12]) {
			const written = toWrittenMidi(60, offset);
			expect(toSoundingMidi(written, offset)).toBe(60);
		}
	});

	it("names a written D on a Bb clarinet as D, sounding C", () => {
		const sounding = 60;
		const written = toWrittenMidi(sounding, 2);
		expect(midiToName(written)).toBe("D4");
		expect(toSoundingMidi(written, 2)).toBe(sounding);
	});
});

describe("letter entry in written view", () => {
	it("writes the sounding pitch that draws as the letter pressed", () => {
		// Reference is sounding C4. A Bb clarinet reads a major second higher,
		// so the staff shows D4 and pressing C picks the written C below it.
		const sounding = nearestSoundingForLetter("c", 60, 2);
		expect(sounding).toBe(58);
		expect(midiToName(toWrittenMidi(sounding, 2))).toBe("C4");
	});

	it("stays octave-for-octave on an instrument written an octave up", () => {
		// Guitar: the reference sounds C4 and draws C5, so pressing C is still
		// sounding C4 — the same note entry has always written.
		expect(nearestSoundingForLetter("c", 60, 12)).toBe(60);
		expect(nearestSoundingForLetter("g", 60, 12)).toBe(55);
	});

	it("is concert-pitch entry when the view offset is zero", () => {
		expect(nearestSoundingForLetter("c", 60, 0)).toBe(60);
		expect(nearestSoundingForLetter("e", 60, 0)).toBe(64);
	});
});

describe("describing a transposition", () => {
	it("names simple and compound intervals", () => {
		expect(describeWrittenOffset(2)).toBe("a major second above sounding");
		expect(describeWrittenOffset(9)).toBe("a major sixth above sounding");
		expect(describeWrittenOffset(12)).toBe("an octave above sounding");
		expect(describeWrittenOffset(14)).toBe(
			"an octave and a major second above sounding",
		);
		expect(describeWrittenOffset(21)).toBe(
			"an octave and a major sixth above sounding",
		);
		expect(describeWrittenOffset(-12)).toBe("an octave below sounding");
		expect(describeWrittenOffset(0)).toBe("at concert pitch");
	});
});

describe("written key signatures", () => {
	it("moves the key by the interval's spelling, not its semitones", () => {
		// Clarinet/trumpet: written a major second up, two fifths sharper.
		expect(writtenKeyFifths(-2, 2)).toBe(0);
		expect(writtenKeyFifths(0, 2)).toBe(2);
		// Alto sax: major sixth up, three fifths sharper.
		expect(writtenKeyFifths(0, 9)).toBe(3);
		// Horn: perfect fifth up, one fifth sharper.
		expect(writtenKeyFifths(0, 7)).toBe(1);
		// Tenor sax: major ninth up, the same as a major second.
		expect(writtenKeyFifths(0, 14)).toBe(2);
		// Octave instruments keep the concert key.
		expect(writtenKeyFifths(-3, 12)).toBe(-3);
		// A minor third-up instrument reads a key three fifths flatter.
		expect(writtenKeyFifths(0, 3)).toBe(-3);
	});
});
