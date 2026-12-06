import { describe, expect, it } from "vite-plus/test";

import { PPQ, type ScoreEvent, type Staff } from "./model";
import {
	DYNAMIC_VELOCITY,
	type TimedNote,
	timedNotesForStaff,
	timedNotesForVoice,
	velocityFor,
} from "./sequence";

function note(id: string, overrides: Partial<ScoreEvent> = {}): ScoreEvent {
	return {
		id,
		duration: "q",
		dotted: false,
		rest: false,
		notes: [{ midi: 60 }],
		...overrides,
	};
}

function rest(id: string): ScoreEvent {
	return { id, duration: "q", dotted: false, rest: true, notes: [] };
}

describe("sequence velocity", () => {
	it("maps every written dynamic to its velocity", () => {
		for (const [dynamic, velocity] of Object.entries(DYNAMIC_VELOCITY)) {
			expect(
				velocityFor(note("n", { dynamic: dynamic as ScoreEvent["dynamic"] })),
			).toBe(velocity);
		}
	});

	it("uses the old default when no dynamic is written", () => {
		expect(velocityFor(note("n"))).toBe(80);
	});

	it("adds accent and marcato, clamped to MIDI's range", () => {
		expect(velocityFor(note("n", { articulations: ["accent"] }))).toBe(100);
		expect(velocityFor(note("n", { articulations: ["marcato"] }))).toBe(110);
		expect(
			velocityFor(note("n", { dynamic: "fff", articulations: ["marcato"] })),
		).toBe(127);
		expect(
			velocityFor(note("n", { dynamic: "ppp", articulations: ["accent"] })),
		).toBe(44);
	});
});

describe("sequence articulation duration", () => {
	it("halves a staccato note and leaves tenuto full", () => {
		const staccato = timedNotesForVoice([
			note("n", { articulations: ["staccato"] }),
		]);
		expect(staccato[0].durTicks).toBe(PPQ / 2);

		const tenuto = timedNotesForVoice([
			note("n", { articulations: ["tenuto"] }),
		]);
		expect(tenuto[0].durTicks).toBe(PPQ);

		const plain = timedNotesForVoice([note("n")]);
		expect(plain[0].durTicks).toBe(PPQ);
	});
});

describe("sequence ties", () => {
	it("merges a tie into one sounding note", () => {
		const timed = timedNotesForVoice([
			note("a", { tieToNext: true }),
			note("b"),
		]);
		expect(timed).toHaveLength(1);
		expect(timed[0]).toMatchObject({
			midi: 60,
			startTick: 0,
			durTicks: 2 * PPQ,
		});
	});

	it("follows a chain of ties", () => {
		const timed = timedNotesForVoice([
			note("a", { tieToNext: true }),
			note("b", { tieToNext: true }),
			note("c"),
		]);
		expect(timed).toHaveLength(1);
		expect(timed[0].durTicks).toBe(3 * PPQ);
	});

	it("keeps a different-pitch neighbour as its own attack", () => {
		const timed = timedNotesForVoice([
			note("a", { tieToNext: true }),
			note("b", { notes: [{ midi: 62 }] }),
		]);
		expect(timed).toHaveLength(2);
		expect(timed[0]).toMatchObject({ midi: 60, durTicks: PPQ });
		expect(timed[1]).toMatchObject({ midi: 62, startTick: PPQ });
	});

	it("merges a chord pitch by pitch", () => {
		const timed = timedNotesForVoice([
			note("a", { notes: [{ midi: 60 }, { midi: 64 }], tieToNext: true }),
			note("b", { notes: [{ midi: 60 }] }),
		]);
		const c4 = timed.find((entry) => entry.midi === 60);
		const e4 = timed.find((entry) => entry.midi === 64);
		expect(c4?.durTicks).toBe(2 * PPQ);
		expect(e4?.durTicks).toBe(PPQ);
	});

	it("ends a tie at a rest rather than reaching past it", () => {
		const timed = timedNotesForVoice([
			note("a", { tieToNext: true }),
			rest("r"),
			note("b"),
		]);
		expect(timed.filter((entry) => entry.midi === 60)).toHaveLength(2);
	});

	it("does not retrigger a continuation at a new velocity", () => {
		const timed = timedNotesForVoice([
			note("a", { dynamic: "p", tieToNext: true }),
			note("b", { dynamic: "fff" }),
		]);
		expect(timed).toHaveLength(1);
		expect(timed[0].velocity).toBe(DYNAMIC_VELOCITY.p);
	});
});

describe("sequence voices", () => {
	it("merges voices as simultaneous timelines, each starting at tick 0", () => {
		const staff: Staff = {
			id: "s",
			clef: "treble",
			events: [note("one")],
			voices: [[note("two", { notes: [{ midi: 64 }] })]],
		};

		const timed = timedNotesForStaff(staff);

		expect(timed).toHaveLength(2);
		expect(timed.map((entry) => entry.startTick)).toEqual([0, 0]);
		expect(timed.map((entry) => entry.midi)).toEqual([60, 64]);
	});

	it("keeps a tie inside its own voice", () => {
		const staff: Staff = {
			id: "s",
			clef: "treble",
			events: [note("one")],
			voices: [
				[
					note("two-a", { notes: [{ midi: 64 }], tieToNext: true }),
					note("two-b", { notes: [{ midi: 64 }] }),
				],
			],
		};

		const timed = timedNotesForStaff(staff);
		const voice2 = timed.filter((entry) => entry.midi === 64);

		expect(voice2).toHaveLength(1);
		expect(voice2[0].startTick).toBe(0);
		expect(voice2[0].durTicks).toBe(2 * PPQ);
	});
});

describe("sequence graces", () => {
	it("places a grace just before its beat and keeps it short", () => {
		const timed = timedNotesForVoice([
			note("a"),
			note("b", { notes: [{ midi: 62 }], graceNotes: [{ midi: 64 }] }),
		]);
		const grace = timed.find((entry) => entry.midi === 64);
		expect(grace).toMatchObject({
			startTick: PPQ - PPQ / 8,
			durTicks: PPQ / 16,
		});
		expect(timed.find((entry) => entry.midi === 62)?.startTick).toBe(PPQ);
	});

	it("keeps a grace from going before tick zero", () => {
		const timed = timedNotesForVoice([
			note("a", { graceNotes: [{ midi: 62 }] }),
		]);
		const grace = timed.find((entry) => entry.midi === 62) as TimedNote;
		expect(grace.startTick).toBe(0);
	});
});
