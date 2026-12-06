// Repeats, endings and jumps as a linear performance order.

import { describe, expect, it } from "vite-plus/test";

import { performanceMeasures, measureOrder, sourceMeasureAt } from "./form";
import { type Duration, type Score, type ScoreEvent, newId } from "./model";

function event(duration: Duration = "w"): ScoreEvent {
	return {
		id: newId(),
		duration,
		dotted: false,
		rest: false,
		notes: [{ midi: 60 }],
	};
}

/** A score with one whole note per bar, so bar count equals event count. */
function bars(count: number): Score {
	return {
		title: "Form",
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

describe("measure order", () => {
	it("plays a repeated section twice", () => {
		const score = bars(4);
		score.marks = [
			{ measure: 0, repeatStart: true },
			{ measure: 1, repeatEnd: 2 },
		];
		expect(measureOrder(score)).toEqual([0, 1, 0, 1, 2, 3]);
	});

	it("skips the first ending on the second pass", () => {
		const score = bars(4);
		score.marks = [
			{ measure: 0, repeatStart: true },
			{ measure: 1, endingStart: 1, endingStop: true, repeatEnd: 2 },
			{ measure: 2, endingStart: 2, endingStop: true },
		];
		expect(measureOrder(score)).toEqual([0, 1, 0, 2, 3]);
	});

	it("reads a forward repeat with no backward barline once", () => {
		const score = bars(3);
		score.marks = [{ measure: 1, repeatStart: true }];
		expect(measureOrder(score)).toEqual([0, 1, 2]);
	});

	it("applies D.C. al Fine once", () => {
		const score = bars(4);
		score.marks = [
			{ measure: 1, fine: true },
			{ measure: 3, dcAlFine: true },
		];
		expect(measureOrder(score)).toEqual([0, 1, 2, 3, 0, 1]);
	});

	it("applies D.S. al Coda", () => {
		const score = bars(5);
		score.marks = [
			{ measure: 1, segno: true },
			{ measure: 2, toCoda: true },
			{ measure: 3, coda: true },
			{ measure: 4, dsAlCoda: true },
		];
		expect(measureOrder(score)).toEqual([0, 1, 2, 3, 4, 1, 2, 3]);
	});

	it("maps a performance tick back to the written measure", () => {
		const score = bars(2);
		score.marks = [
			{ measure: 0, repeatStart: true },
			{ measure: 1, repeatEnd: 2 },
		];
		const spans = performanceMeasures(score);
		expect(spans.map((span) => span.measure)).toEqual([0, 1, 0, 1]);
		expect(sourceMeasureAt(score, 0)?.measure).toBe(0);
		expect(sourceMeasureAt(score, 1920)?.measure).toBe(1);
		expect(sourceMeasureAt(score, 3840)?.measure).toBe(0);
	});
});
