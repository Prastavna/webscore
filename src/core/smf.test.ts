// MIDI export follows the form: repeats are expanded into linear time, and a
// bar tempo is written at every performance occurrence.

import { describe, expect, it } from "vite-plus/test";

import type { Duration, Score, ScoreEvent } from "./model";
import { newId } from "./model";
import { exportMidi, importMidi } from "./smf";

function event(duration: Duration = "w"): ScoreEvent {
	return {
		id: newId(),
		duration,
		dotted: false,
		rest: false,
		notes: [{ midi: 60 }],
	};
}

function bars(count: number): Score {
	return {
		title: "MIDI Form",
		composer: "",
		tempo: 120,
		timeSig: { beats: 4, beatValue: 4 },
		keyFifths: 0,
		parts: [
			{
				id: newId(),
				instrumentId: "piano",
				name: "Piano",
				staves: [
					{
						id: newId(),
						clef: "treble",
						events: Array.from({ length: count }, () => event()),
					},
				],
			},
		],
	};
}

function countTempoEvents(bytes: Uint8Array): number {
	let count = 0;
	for (let i = 0; i + 2 < bytes.length; i++) {
		if (bytes[i] === 0xff && bytes[i + 1] === 0x51 && bytes[i + 2] === 0x03) {
			count++;
		}
	}
	return count;
}

describe("MIDI form export", () => {
	it("writes a repeated section as linear time", () => {
		const value = bars(2);
		value.marks = [
			{ measure: 0, repeatStart: true },
			{ measure: 1, repeatEnd: 2 },
		];
		const imported = importMidi(exportMidi(value));
		const events = imported.parts[0].staves[0].events.filter(
			(candidate) => !candidate.rest,
		);
		expect(events).toHaveLength(4);
	});

	it("writes a bar tempo at every performance occurrence", () => {
		const value = bars(2);
		value.marks = [
			{ measure: 0, repeatStart: true },
			{ measure: 1, repeatEnd: 2, tempo: 90 },
		];
		// One initial tempo at tick 0, then the mark on each pass of bar 1.
		expect(countTempoEvents(exportMidi(value))).toBe(3);
	});
});

describe("MIDI import bounds", () => {
	it("rejects a file whose tick range is far beyond a real performance", () => {
		// A legal 28-bit delta-time (0x0FFFFFFF) on the first event is already
		// longer than any score the importer will expand into rests.
		const bytes = new Uint8Array([
			0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, 0x01, 0xe0,
			0x4d, 0x54, 0x72, 0x6b, 0, 0, 0, 8, 0xff, 0xff, 0xff, 0x7f, 0x90,
			0x3c, 0x40, 0x00,
		]);
		expect(() => importMidi(bytes)).toThrow(/longer than WebScore can open/);
	});
});
