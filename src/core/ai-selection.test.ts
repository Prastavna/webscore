import { describe, expect, it } from "vite-plus/test";

import {
	SELECTION_TASKS,
	changedBars,
	estimateSelectionCost,
	eventsToNotation,
	noteCount,
	parseSelectionNotation,
	passageNotation,
	preserveExpression,
	tasksFor,
} from "./ai-selection";
import type { ScoreEvent } from "./model";

function event(midi: number, overrides: Partial<ScoreEvent> = {}): ScoreEvent {
	return {
		id: `e-${midi}-${overrides.duration ?? "q"}`,
		duration: "q",
		dotted: false,
		rest: false,
		notes: [{ midi }],
		...overrides,
	};
}

const FOUR_FOUR = { beats: 4, beatValue: 4 };

describe("passage notation", () => {
	it("writes notes, rests, chords and dots the way the parser reads them", () => {
		const events: ScoreEvent[] = [
			event(60),
			event(64, {
				notes: [{ midi: 64 }, { midi: 67 }],
				dotted: true,
			}),
			{
				id: "rest",
				duration: "h",
				dotted: false,
				rest: true,
				notes: [],
			},
		];
		expect(eventsToNotation(events, FOUR_FOUR)).toEqual(["C4/q E4+G4/q. r/h"]);
		expect(passageNotation(events, FOUR_FOUR)).toBe("|C4/q E4+G4/q. r/h");
	});

	it("writes drum voices rather than pitches", () => {
		const events: ScoreEvent[] = [
			{
				id: "drum",
				duration: "8",
				dotted: false,
				rest: false,
				notes: [{ midi: 36, drum: "kick" }],
			},
		];
		expect(eventsToNotation(events, FOUR_FOUR)).toEqual(["kick/8"]);
	});

	it("marks the bars that changed", () => {
		expect(changedBars(["a", "b", "c"], ["a", "x", "c"])).toEqual([1]);
		expect(changedBars(["a"], ["a", "b"])).toEqual([1]);
	});
});

describe("expression preservation", () => {
	it("carries lyrics, dynamics and articulations to the same beat", () => {
		const original = [
			event(60, {
				lyrics: [{ text: "Hel", verse: 1 }],
				dynamic: "mp",
				articulations: ["tenuto"],
				chord: "C",
			}),
			event(62),
		];
		const generated = [event(67), event(69)];
		const merged = preserveExpression(original, generated);
		expect(merged[0]).toMatchObject({
			lyrics: [{ text: "Hel", verse: 1 }],
			dynamic: "mp",
			articulations: ["tenuto"],
			chord: "C",
		});
		expect(merged[1].lyrics).toBeUndefined();
	});

	it("does not carry expression to a note that starts elsewhere", () => {
		const original = [event(60, { lyrics: [{ text: "la", verse: 1 }] })];
		const generated = [event(60, { duration: "h" }), event(64)];
		const merged = preserveExpression(original, generated);
		expect(merged[0].lyrics).toBeDefined();
		expect(merged[1].lyrics).toBeUndefined();
	});
});

describe("selection parsing", () => {
	it("reads replacement notation and keeps the words on the beat", () => {
		const original = [
			event(60, { lyrics: [{ text: "la", verse: 1 }] }),
			event(62),
			event(64),
			event(65),
		];
		const parsed = parseSelectionNotation(
			"|C4/h E4/h",
			"piano",
			FOUR_FOUR,
			original,
		);
		expect(parsed.noteCount).toBe(2);
		expect(parsed.events[0].lyrics).toEqual([{ text: "la", verse: 1 }]);
		expect(parsed.warnings).toEqual([]);
	});

	it("returns warnings rather than throwing on a bad reply", () => {
		const parsed = parseSelectionNotation("|not-a-note/q", "piano", FOUR_FOUR);
		expect(parsed.noteCount).toBe(0);
		expect(parsed.warnings.length).toBeGreaterThan(0);
	});
});

describe("task catalogue", () => {
	it("offers drum variation and hides chord work on drums", () => {
		const ids = tasksFor("drums", false).map((task) => task.id);
		expect(ids).toContain("groove");
		expect(ids).not.toContain("reharmonize");
		expect(ids).not.toContain("chords");
	});

	it("offers lyric help only when the part carries lyrics", () => {
		expect(tasksFor("voice", false).map((t) => t.id)).not.toContain("lyrics");
		expect(tasksFor("voice", true).map((t) => t.id)).toContain("lyrics");
	});

	it("keeps the task list finite and editable", () => {
		expect(SELECTION_TASKS.length).toBeGreaterThan(4);
		expect(noteCount([event(60), event(62)])).toBe(2);
	});
});

describe("cost estimate", () => {
	it("scales with the prompt and never claims to be exact", () => {
		const small = estimateSelectionCost("a", "b");
		const large = estimateSelectionCost("a".repeat(4000), "b".repeat(4000));
		expect(small.inputTokens).toBeGreaterThan(0);
		expect(large.inputTokens).toBeGreaterThan(small.inputTokens);
	});
});
