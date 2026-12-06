import { describe, expect, it } from "vite-plus/test";

import type { Part, ScoreEvent } from "./model";
import {
	adaptEventsForPart,
	cloneEvent,
	copyEvents,
	selectedEvents,
	selectionContains,
	selectionMeasureSpan,
	selectionRange,
} from "./selection";

function event(midi = 60, overrides: Partial<ScoreEvent> = {}): ScoreEvent {
	return {
		id: `ev-${midi}`,
		duration: "q",
		dotted: false,
		rest: false,
		notes: [{ midi }],
		...overrides,
	};
}

function part(instrumentId: string, overrides: Partial<Part> = {}): Part {
	return {
		id: `part-${instrumentId}`,
		instrumentId,
		name: instrumentId,
		staves: [{ id: `staff-${instrumentId}`, clef: "treble", events: [] }],
		...overrides,
	};
}

describe("selection ranges", () => {
	it("normalizes a backwards range inside one lane", () => {
		expect(
			selectionRange(
				{ partIndex: 0, staffIndex: 0, voiceIndex: 0, eventIndex: 5 },
				{ partIndex: 0, staffIndex: 0, voiceIndex: 0, eventIndex: 2 },
			),
		).toEqual({
			partIndex: 0,
			staffIndex: 0,
			voiceIndex: 0,
			start: 2,
			end: 5,
		});
	});

	it("refuses a range across staves, voices or parts", () => {
		const anchor = {
			partIndex: 0,
			staffIndex: 0,
			voiceIndex: 0,
			eventIndex: 1,
		};
		expect(selectionRange(anchor, { ...anchor, staffIndex: 1 })).toBeNull();
		expect(selectionRange(anchor, { ...anchor, voiceIndex: 1 })).toBeNull();
		expect(selectionRange(anchor, { ...anchor, partIndex: 1 })).toBeNull();
	});

	it("tests membership inclusively", () => {
		const range = {
			partIndex: 0,
			staffIndex: 0,
			voiceIndex: 0,
			start: 2,
			end: 4,
		};
		expect(
			selectionContains(range, {
				partIndex: 0,
				staffIndex: 0,
				voiceIndex: 0,
				eventIndex: 2,
			}),
		).toBe(true);
		expect(
			selectionContains(range, {
				partIndex: 0,
				staffIndex: 0,
				voiceIndex: 0,
				eventIndex: 5,
			}),
		).toBe(false);
	});

	it("clamps the selected slice to the events that exist", () => {
		const guitar = part("guitar");
		guitar.staves[0].events = [event(60), event(62), event(64)];
		expect(
			selectedEvents(guitar, {
				partIndex: 0,
				staffIndex: 0,
				voiceIndex: 0,
				start: 1,
				end: 9,
			}).map((e) => e.notes[0].midi),
		).toEqual([62, 64]);
	});

	it("names every written bar the range touches", () => {
		const events = Array.from({ length: 8 }, (_, i) => event(60 + i));
		const range = {
			partIndex: 0,
			staffIndex: 0,
			voiceIndex: 0,
			start: 2,
			end: 5,
		};
		expect(
			selectionMeasureSpan(events, range, { beats: 4, beatValue: 4 }),
		).toEqual({ startMeasure: 0, endMeasure: 1 });
	});
});

describe("clipboard copies", () => {
	it("deep-copies events with fresh ids", () => {
		const source = event(60, {
			lyrics: [{ text: "la", verse: 1 }],
			notes: [{ midi: 60, string: 1, fret: 0 }],
		});
		const copy = cloneEvent(source);
		expect(copy.id).not.toBe(source.id);
		expect(copy.notes).not.toBe(source.notes);
		expect(copy.lyrics).not.toBe(source.lyrics);

		const payload = copyEvents([source], "guitar", "Guitar");
		expect(payload.events[0].id).not.toBe(source.id);
		expect(payload.sourceInstrumentId).toBe("guitar");
		expect(payload.sourcePartName).toBe("Guitar");
	});

	it("re-fingers a copied line for a fretted destination", () => {
		const adapted = adaptEventsForPart([event(64), event(59)], part("guitar"));
		expect(adapted[0].notes[0]).toMatchObject({ midi: 64 });
		expect(adapted[0].notes[0].string).toBeGreaterThan(0);
		expect(adapted[0].notes[0].fret).toBeGreaterThanOrEqual(0);
		expect(adapted[1].notes[0].string).not.toBe(adapted[0].notes[0].string);
	});

	it("maps pitches to the nearest kit voice on a drum destination", () => {
		const [copy] = adaptEventsForPart([event(36)], part("drums"));
		expect(copy.notes[0]).toMatchObject({ midi: 36, drum: "kick" });
	});

	it("drops drum keys and tab positions on a pitched destination", () => {
		const source: ScoreEvent = {
			...event(60),
			notes: [{ midi: 36, drum: "kick", string: 1, fret: 3 }],
		};
		const [copy] = adaptEventsForPart([source], part("piano"));
		expect(copy.notes[0]).toEqual({ midi: 36 });
	});
});
