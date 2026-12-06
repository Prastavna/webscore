// Chord symbols transpose as text without touching their quality.

import { describe, expect, it } from "vite-plus/test";

import {
	chordForDisplay,
	chordTextFromNotes,
	isNoChord,
	normalizeChord,
	parseChord,
	transposeChord,
} from "./chord-symbol";

describe("chord parsing", () => {
	it("reads root, quality and slash bass", () => {
		expect(parseChord("Cmaj7")).toEqual({ root: 0, suffix: "maj7" });
		expect(parseChord("D/F♯")).toEqual({ root: 2, suffix: "", bass: 6 });
		expect(parseChord("B♭m7")).toEqual({ root: 10, suffix: "m7" });
	});

	it("leaves directions alone", () => {
		expect(parseChord("N.C.")).toBeNull();
		expect(isNoChord("n.c.")).toBe(true);
		expect(isNoChord("no chord")).toBe(true);
	});

	it("normalises spacing and trims", () => {
		expect(normalizeChord("  C   maj7 ")).toBe("C maj7");
	});
});

describe("chord transposition", () => {
	it("moves the root and slash bass", () => {
		expect(transposeChord("C", 2)).toBe("D");
		expect(transposeChord("D/F♯", 2)).toBe("E/G♯");
		expect(transposeChord("Cmaj7", 3, -3)).toBe("E♭maj7");
	});

	it("spells for a flat key", () => {
		expect(transposeChord("C", 3, -3)).toBe("E♭");
		expect(transposeChord("A", 1, -3)).toBe("B♭");
	});

	it("does not transpose N.C.", () => {
		expect(transposeChord("N.C.", 5)).toBe("N.C.");
	});

	it("uses the part's written offset for display", () => {
		// A B♭ clarinet reads a written D for a sounding C.
		expect(chordForDisplay("C", 2, 0)).toBe("D");
		expect(chordForDisplay("C", 0, 0)).toBe("C");
	});

	it("suggests a symbol from played notes", () => {
		expect(chordTextFromNotes([60, 64, 67], 0)).toBe("C");
		expect(chordTextFromNotes([62, 65, 69], 0)).toBe("Dm");
		expect(chordTextFromNotes([60], 0)).toBeNull();
	});
});
