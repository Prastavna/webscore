// Practice transport: written bars to performance ticks, and speed bounds.

import { describe, expect, it } from "vite-plus/test";

import { type Duration, type Score, type ScoreEvent, newId } from "./model";
import {
	SPEED_DEFAULT,
	clampSpeed,
	formatSpeed,
	loopAtMeasure,
	loopLabel,
	performanceRangeForLoop,
	performanceTickForSource,
} from "./practice";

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
		title: "Practice",
		composer: "",
		tempo: 120,
		timeSig: { beats: 4, beatValue: 4 },
		keyFifths: 0,
		parts: [
			{
				id: "part",
				instrumentId: "guitar",
				name: "Guitar",
				staves: [
					{
						id: "staff",
						clef: "treble",
						events: Array.from({ length: count }, () => event()),
					},
				],
			},
		],
	};
}

describe("practice loop range", () => {
	it("turns written bars into performance ticks", () => {
		const score = bars(4);
		expect(
			performanceRangeForLoop(score, { startMeasure: 1, endMeasure: 2 }),
		).toEqual({ startTick: 1920, endTick: 5760 });
	});

	it("uses the first time a repeated bar is heard", () => {
		const score = bars(4);
		score.marks = [
			{ measure: 0, repeatStart: true },
			{ measure: 1, repeatEnd: 2 },
		];
		// Order is 0, 1, 0, 1, 2, 3; looping bars 0–1 is the first two bars.
		expect(
			performanceRangeForLoop(score, { startMeasure: 0, endMeasure: 1 }),
		).toEqual({ startTick: 0, endTick: 3840 });
	});

	it("normalises a range written backwards", () => {
		const score = bars(4);
		expect(
			performanceRangeForLoop(score, { startMeasure: 2, endMeasure: 1 }),
		).toEqual({ startTick: 1920, endTick: 5760 });
	});

	it("has no range without a loop", () => {
		expect(performanceRangeForLoop(bars(2), null)).toBeNull();
	});
});

describe("play from a written position", () => {
	it("finds the first performance tick of a bar", () => {
		const score = bars(4);
		expect(performanceTickForSource(score, 2)).toBe(3840);
	});

	it("keeps a tick inside the bar", () => {
		const score = bars(4);
		expect(performanceTickForSource(score, 1, 240)).toBe(2160);
	});

	it("uses the first occurrence in a repeat", () => {
		const score = bars(4);
		score.marks = [
			{ measure: 0, repeatStart: true },
			{ measure: 1, repeatEnd: 2 },
		];
		expect(performanceTickForSource(score, 1, 0)).toBe(1920);
	});
});

describe("practice speed", () => {
	it("clamps to the promised 50–120%", () => {
		expect(clampSpeed(0.2)).toBe(0.5);
		expect(clampSpeed(2)).toBe(1.2);
		expect(clampSpeed(1)).toBe(SPEED_DEFAULT);
	});

	it("rounds to a five-percent step", () => {
		expect(clampSpeed(0.824)).toBe(0.8);
		expect(clampSpeed(1.16)).toBe(1.15);
	});

	it("formats as a percentage", () => {
		expect(formatSpeed(0.85)).toBe("85%");
	});
});

describe("loop labels", () => {
	it("names one bar or a range", () => {
		expect(loopLabel(loopAtMeasure(2))).toBe("Bar 3");
		expect(loopLabel({ startMeasure: 1, endMeasure: 3 })).toBe("Bars 2–4");
		expect(loopLabel(null)).toBe("No loop");
	});
});
