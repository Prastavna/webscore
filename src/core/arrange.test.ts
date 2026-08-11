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
		// 20 ms apart is inside the simultaneity window: one gesture, one note.
		const { events } = eventsFromPerformance(
			[],
			[hit(0), hit(0.5), hit(1.0), hit(1.5, "snare"), hit(1.52, "snare")],
			{ instrumentId: "drums", tempo: 120, grid: 16 },
		);
		expect(struck(events).filter((d) => d === "snare")).toHaveLength(1);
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
