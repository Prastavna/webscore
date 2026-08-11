import { describe, expect, it } from "vite-plus/test";

import { eventsFromPerformance } from "./arrange";
import type { DrumHit } from "./drums";
import type { DrumKey, ScoreEvent } from "./model";

const hit = (timeSec: number, drum: DrumKey = "kick"): DrumHit => ({
	timeSec,
	drum,
	strength: 0.8,
});

/** Every struck drum in order, chords flattened — what the staff would show. */
function struck(events: ScoreEvent[]): DrumKey[] {
	return events
		.filter((e) => !e.rest)
		.flatMap((e) => e.notes.map((n) => n.drum))
		.filter((d): d is DrumKey => d !== undefined);
}

describe("double strokes", () => {
	it("keeps both strokes of a double on one pad", () => {
		// At 120 bpm a sixteenth is 125 ms; these two snares are 50 ms apart, so
		// both snap to the same slot — the second must move on, not vanish.
		const { events } = eventsFromPerformance(
			[],
			[hit(0), hit(0.5), hit(1.0), hit(1.5, "snare"), hit(1.55, "snare")],
			{ instrumentId: "drums", tempo: 120, grid: 16 },
		);
		expect(struck(events).filter((d) => d === "snare")).toHaveLength(2);
	});

	it("still merges a double trigger into one stroke", () => {
		// 8 ms apart is faster than a hand can play: hardware, not an ornament.
		const { events } = eventsFromPerformance(
			[],
			[hit(0), hit(0.5), hit(1.0), hit(1.5, "snare"), hit(1.508, "snare")],
			{ instrumentId: "drums", tempo: 120, grid: 16 },
		);
		const snares = events.filter(
			(e) => !e.rest && e.notes.some((n) => n.drum === "snare"),
		);
		expect(snares).toHaveLength(1);
		expect(snares[0].graceNotes).toBeUndefined();
	});
});

describe("ornaments", () => {
	it("writes a flam as a grace note on the main stroke", () => {
		// 25 ms apart on one pad: the first stroke leans into the second.
		const { events } = eventsFromPerformance(
			[],
			[hit(0), hit(0.5), hit(1.0), hit(1.5, "snare"), hit(1.525, "snare")],
			{ instrumentId: "drums", tempo: 120, grid: 16 },
		);
		const snares = events.filter(
			(e) => !e.rest && e.notes.some((n) => n.drum === "snare"),
		);
		expect(snares).toHaveLength(1);
		expect(snares[0].graceNotes).toHaveLength(1);
		expect(snares[0].graceNotes?.[0].drum).toBe("snare");
	});

	it("writes a fast run as one tremolo note, not thirty-seconds", () => {
		// Six snare strokes 70 ms apart: a buzz roll. It becomes one written
		// note with slashes, and it does not drag the take's grid finer.
		const roll = [0, 0.07, 0.14, 0.21, 0.28, 0.35].map((t) =>
			hit(2.0 + t, "snare"),
		);
		const { events, grid } = eventsFromPerformance(
			[],
			[hit(0), hit(0.5), hit(1.0), hit(1.5), ...roll, hit(3.0)],
			{ instrumentId: "drums", tempo: 120, grid: "detect" },
		);
		expect(grid).toBe(8);
		const snares = events.filter(
			(e) => !e.rest && e.notes.some((n) => n.drum === "snare"),
		);
		expect(snares).toHaveLength(1);
		expect(snares[0].tremolo).toBe(3);
		expect(snares[0].duration).toBe("q");
	});
});

describe("swing", () => {
	it("reads swung eighths as the triplet grid", () => {
		// Strokes on each beat and at two thirds of it — the long-short lilt.
		const hits: ReturnType<typeof hit>[] = [];
		for (let k = 0; k < 8; k++) {
			hits.push(hit(k * 0.5), hit(k * 0.5 + 1 / 3));
		}
		const { events, grid } = eventsFromPerformance([], hits, {
			instrumentId: "drums",
			tempo: 120,
			grid: "detect",
		});
		expect(grid).toBe(12);
		const [long, short] = events.filter((e) => !e.rest);
		expect(long.duration).toBe("q");
		expect(long.triplet).toBe(true);
		expect(short.duration).toBe("8");
		expect(short.triplet).toBe(true);
	});
});

describe("grid detection", () => {
	/** Quarters at 120 bpm for `bars` bars of 4/4, one kick per beat. */
	function quarters(bars: number): DrumHit[] {
		const hits: DrumHit[] = [];
		for (let k = 0; k <= bars * 4; k++) hits.push(hit(k * 0.5));
		return hits;
	}

	it("promotes the grid when a subdivision is played repeatedly", () => {
		// Mostly quarters, with three double strokes (125 ms = a sixteenth at
		// 120 bpm). The short gaps are under 15% of all gaps, so the percentile
		// alone would settle on eighths and quantize the doubles away.
		const take = [...quarters(5), hit(1.125), hit(3.125), hit(5.125)];
		const { grid } = eventsFromPerformance([], take, {
			instrumentId: "drums",
			tempo: 120,
			grid: "detect",
		});
		expect(grid).toBe(16);
	});

	it("still rides over one stray flam", () => {
		const take = [...quarters(4), hit(1.125)];
		const { grid } = eventsFromPerformance([], take, {
			instrumentId: "drums",
			tempo: 120,
			grid: "detect",
		});
		expect(grid).toBe(8);
	});

	it("reads an even stream of quarters as quarters", () => {
		const { events, grid } = eventsFromPerformance([], quarters(2), {
			instrumentId: "drums",
			tempo: 120,
			grid: "detect",
		});
		expect(grid).toBe(8);
		for (const event of events.filter((e) => !e.rest)) {
			expect(event.duration).toBe("q");
		}
	});
});
