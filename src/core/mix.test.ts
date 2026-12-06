// The mix decides what is heard, without changing what is written.

import { describe, expect, it } from "vite-plus/test";

import {
	clampVolume,
	hasAudiblePart,
	hasSolo,
	mixVelocity,
	partGain,
	partIsAudible,
} from "./mix";
import type { Part, Score } from "./model";

function part(id: string, overrides: Partial<Part> = {}): Part {
	return {
		id,
		instrumentId: "guitar",
		name: id,
		staves: [{ id: `${id}-staff`, clef: "treble", events: [] }],
		...overrides,
	};
}

function score(parts: Part[], masterVolume?: number): Score {
	return {
		title: "Mix",
		composer: "",
		tempo: 120,
		timeSig: { beats: 4, beatValue: 4 },
		keyFifths: 0,
		parts,
		masterVolume,
	};
}

describe("part audibility", () => {
	it("plays every part when nobody is soloed or muted", () => {
		const s = score([part("a"), part("b")]);
		expect(hasSolo(s)).toBe(false);
		expect(partIsAudible(s.parts[0], s)).toBe(true);
		expect(partGain(s.parts[0], s)).toBe(1);
	});

	it("lets mute win", () => {
		const s = score([part("a", { mute: true, solo: true }), part("b")]);
		expect(partIsAudible(s.parts[0], s)).toBe(false);
		expect(partGain(s.parts[0], s)).toBe(0);
	});

	it("plays only soloed parts when any part is soloed", () => {
		const s = score([
			part("a", { solo: true }),
			part("b"),
			part("c", { solo: true, volume: 0.5 }),
		]);
		expect(hasSolo(s)).toBe(true);
		expect(partIsAudible(s.parts[0], s)).toBe(true);
		expect(partIsAudible(s.parts[1], s)).toBe(false);
		expect(partGain(s.parts[2], s)).toBe(0.5);
	});

	it("treats an all-muted score as inaudible, not empty", () => {
		const s = score([part("a", { mute: true }), part("b", { mute: true })]);
		expect(hasAudiblePart(s)).toBe(false);
	});
});

describe("levels", () => {
	it("clamps a level to 0..1", () => {
		expect(clampVolume(-1)).toBe(0);
		expect(clampVolume(2)).toBe(1);
		expect(clampVolume(0.42)).toBe(0.42);
	});

	it("scales velocity and keeps it legal", () => {
		expect(mixVelocity(80, 0.5)).toBe(40);
		expect(mixVelocity(80, 0)).toBe(1);
		expect(mixVelocity(127, 2)).toBe(127);
	});

	it("does not fold the master level into a part", () => {
		const s = score([part("a", { volume: 0.5 })], 0.25);
		expect(partGain(s.parts[0], s)).toBe(0.5);
	});
});
