// Bar inserts/deletes, pickups and the honest split/join operations.

import { describe, expect, it } from "vite-plus/test";

import {
	barCount,
	barIsEmpty,
	deleteBar,
	insertBar,
	joinNextBar,
	measureOfEvent,
	restsForTicks,
	setPickup,
	splitBarAtEvent,
} from "./bars";
import {
	type Duration,
	type Score,
	type ScoreEvent,
	PPQ,
	eventTicks,
	newId,
} from "./model";

function event(duration: Duration = "q", midi = 60): ScoreEvent {
	return {
		id: newId(),
		duration,
		dotted: false,
		rest: false,
		notes: [{ midi }],
	};
}

function rest(duration: Duration = "q"): ScoreEvent {
	return {
		id: newId(),
		duration,
		dotted: false,
		rest: true,
		notes: [],
	};
}

function score(events: ScoreEvent[]): Score {
	return {
		title: "Test",
		composer: "",
		tempo: 120,
		timeSig: { beats: 4, beatValue: 4 },
		keyFifths: 0,
		parts: [
			{
				id: newId(),
				instrumentId: "piano",
				name: "Piano",
				staves: [{ id: newId(), clef: "treble", events }],
			},
		],
	};
}

describe("restsForTicks", () => {
	it("writes one whole rest for a full 4/4 bar", () => {
		const rests = restsForTicks(4 * PPQ);
		expect(rests).toHaveLength(1);
		expect(rests[0].duration).toBe("w");
		expect(rests[0].rest).toBe(true);
	});

	it("splits an awkward gap without overrunning it", () => {
		const rests = restsForTicks(5 * PPQ);
		const total = rests.reduce((sum, r) => sum + eventTicks(r), 0);
		expect(total).toBe(5 * PPQ);
	});
});

describe("bars", () => {
	it("counts measures from the longest voice", () => {
		expect(barCount(score([event(), event(), event(), event(), event()]))).toBe(
			2,
		);
	});

	it("inserts an empty bar across every staff and voice", () => {
		const s = score([event(), event(), event(), event()]);
		s.parts[0].staves.push({
			id: newId(),
			clef: "bass",
			events: [event()],
			voices: [[event()]],
		});
		s.marks = [{ measure: 1, repeatStart: true }];
		const at = insertBar(s, 0, "after");
		expect(at).toBe(1);
		expect(barCount(s)).toBe(2);
		expect(s.parts[0].staves[0].events).toHaveLength(5);
		expect(s.parts[0].staves[1].events).toHaveLength(2);
		expect(s.parts[0].staves[1].voices?.[0]).toHaveLength(2);
		expect(s.marks?.[0].measure).toBe(2);
	});

	it("deletes a bar and shifts later marks back", () => {
		const s = score([event(), event(), event(), event(), event()]);
		s.marks = [
			{ measure: 0, rehearsal: "A" },
			{ measure: 1, rehearsal: "B" },
		];
		expect(deleteBar(s, 0)).toBe(true);
		expect(barCount(s)).toBe(1);
		expect(s.marks).toEqual([{ measure: 0, rehearsal: "B" }]);
	});

	it("sets and clears a pickup only when it is shorter than a bar", () => {
		const s = score([event()]);
		expect(setPickup(s, PPQ)).toBe(true);
		expect(s.pickup).toBe(PPQ);
		expect(setPickup(s, 0)).toBe(true);
		expect(s.pickup).toBeUndefined();
		expect(setPickup(s, 4 * PPQ)).toBe(false);
	});

	it("finds the measure an event starts in", () => {
		const s = score([
			event(),
			event(),
			event(),
			event(),
			event(),
			event(),
		]);
		expect(measureOfEvent(s.parts[0].staves[0].events, s.timeSig, 0)).toBe(0);
		expect(measureOfEvent(s.parts[0].staves[0].events, s.timeSig, 5)).toBe(1);
	});

	it("splits a bar by filling the space before the cursor", () => {
		const s = score([event(), event(), event(), event()]);
		expect(splitBarAtEvent(s, 0, 0, 0, 2)).toBe(true);
		expect(barCount(s)).toBe(2);
		expect(s.parts[0].staves[0].events).toHaveLength(5);
		expect(s.parts[0].staves[0].events[2].rest).toBe(true);
	});

	it("joins only an empty next bar", () => {
		const s = score([event(), event(), event(), event(), ...restsForTicks(4 * PPQ)]);
		expect(barIsEmpty(s, 1)).toBe(true);
		expect(joinNextBar(s, 0)).toBe(true);
		expect(barCount(s)).toBe(1);

		const busy = score([event(), event(), event(), event(), event()]);
		expect(joinNextBar(busy, 0)).toBe(false);
	});
});
