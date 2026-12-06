// The performance reading: written bars, repeats and voices become one timeline.

import { describe, expect, it } from "vite-plus/test";

import { performanceEventsForVoice, performanceNotesForStaff } from "./performance";
import { type Duration, type Score, type ScoreEvent, newId } from "./model";

function event(duration: Duration = "w", midi = 60): ScoreEvent {
	return {
		id: newId(),
		duration,
		dotted: false,
		rest: false,
		notes: [{ midi }],
	};
}

function bars(count: number): Score {
	return {
		title: "Performance",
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
						events: Array.from({ length: count }, (_, i) =>
							event("w", 60 + i),
						),
					},
				],
			},
		],
	};
}

describe("performance events", () => {
	it("repeats a section in the expanded event list", () => {
		const score = bars(2);
		score.marks = [
			{ measure: 0, repeatStart: true },
			{ measure: 1, repeatEnd: 2 },
		];
		const events = performanceEventsForVoice(
			score.parts[0].staves[0].events,
			score,
		);
		expect(events.map((e) => e.notes[0]?.midi)).toEqual([60, 61, 60, 61]);
	});

	it("pads an underfull bar with rests", () => {
		const score = bars(1);
		score.parts[0].staves[0].events = [event("q")];
		const events = performanceEventsForVoice(
			score.parts[0].staves[0].events,
			score,
		);
		expect(events).toHaveLength(2);
		expect(events[1].rest).toBe(true);
		expect(events[1].duration).toBe("h");
		expect(events[1].dotted).toBe(true);
	});

	it("reads every voice as simultaneous", () => {
		const score = bars(1);
		const staff = score.parts[0].staves[0];
		staff.events = [event("w", 60)];
		staff.voices = [[event("w", 72)]];
		const notes = performanceNotesForStaff(staff, score);
		expect(notes.map((n) => n.midi).sort((a, b) => a - b)).toEqual([60, 72]);
	});
});
