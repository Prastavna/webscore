// Range selection and the internal clipboard.
//
// A selection is a contiguous run of events inside one voice. Ranges across
// staves, voices or parts would need a richer model — a piano passage can span
// two hands with different rhythms — so the editor keeps one lane selected and
// lets the clipboard carry events to another part instead. That is the useful
// half of "across parts" without pretending two independent timelines are one.
//
// Nothing here touches the browser or a store: it is range maths, deep copies
// and the pitch/tab adaptation a paste needs when the destination is different.

import { measureOfEvent } from "./bars";
import { DRUMS, getDrum, getInstrument, tuningFor } from "./instruments";
import {
	type Part,
	type ScoreEvent,
	type TimeSignature,
	type DrumKey,
	staffVoice,
} from "./model";
import { findStringFret } from "./pitch";

/** One place in the score: a part, a staff, a voice and an event index. */
export interface SelectionPoint {
	partIndex: number;
	staffIndex: number;
	voiceIndex: number;
	eventIndex: number;
}

/** A selection with `start` and `end` inclusive. Always inside one lane. */
export interface SelectionRange {
	partIndex: number;
	staffIndex: number;
	voiceIndex: number;
	start: number;
	end: number;
}

/** A copied passage and enough context to adapt it for a different part. */
export interface ClipboardPayload {
	events: ScoreEvent[];
	sourceInstrumentId: string;
	sourcePartName: string;
	/** When the copy was made, so the UI can say "copied". */
	copiedAt: number;
}

/** The same lane as `anchor`, or null when the two points cannot form a range. */
export function selectionRange(
	anchor: SelectionPoint | null,
	focus: SelectionPoint | null,
): SelectionRange | null {
	if (!anchor || !focus) return null;
	if (
		anchor.partIndex !== focus.partIndex ||
		anchor.staffIndex !== focus.staffIndex ||
		anchor.voiceIndex !== focus.voiceIndex
	) {
		return null;
	}
	return {
		partIndex: anchor.partIndex,
		staffIndex: anchor.staffIndex,
		voiceIndex: anchor.voiceIndex,
		start: Math.min(anchor.eventIndex, focus.eventIndex),
		end: Math.max(anchor.eventIndex, focus.eventIndex),
	};
}

/** Whether a point falls inside an inclusive range. */
export function selectionContains(
	range: SelectionRange | null,
	point: SelectionPoint,
): boolean {
	return (
		!!range &&
		range.partIndex === point.partIndex &&
		range.staffIndex === point.staffIndex &&
		range.voiceIndex === point.voiceIndex &&
		point.eventIndex >= range.start &&
		point.eventIndex <= range.end
	);
}

/** How many events a range covers. */
export function selectionLength(range: SelectionRange | null): number {
	return range ? Math.max(0, range.end - range.start + 1) : 0;
}

/** The events a range names, clamped to what the voice actually holds. */
export function selectedEvents(
	part: Part | null | undefined,
	range: SelectionRange | null,
): ScoreEvent[] {
	if (!part || !range) return [];
	const staff = part.staves[range.staffIndex];
	if (!staff) return [];
	const voice = staffVoice(staff, range.voiceIndex);
	if (voice.length === 0) return [];
	const start = Math.max(0, Math.min(range.start, voice.length - 1));
	const end = Math.max(start, Math.min(range.end, voice.length - 1));
	return voice.slice(start, end + 1);
}

/**
 * The written bars a range touches, inclusive, zero based.
 *
 * A selection that starts and ends inside one bar still returns that bar, so
 * "loop the selection" means the bar a player would loop.
 */
export function selectionMeasureSpan(
	events: ScoreEvent[],
	range: SelectionRange | null,
	timeSig: TimeSignature,
	pickup?: number,
): { startMeasure: number; endMeasure: number } | null {
	if (!range || events.length === 0) return null;
	const start = Math.max(0, Math.min(range.start, events.length - 1));
	const end = Math.max(start, Math.min(range.end, events.length - 1));
	const first = measureOfEvent(events, timeSig, start, pickup);
	const last = measureOfEvent(events, timeSig, end, pickup);
	return {
		startMeasure: Math.min(first, last),
		endMeasure: Math.max(first, last),
	};
}

/** Deep copy with a fresh identity. Enough for every list an event carries. */
export function cloneEvent(event: ScoreEvent): ScoreEvent {
	return {
		...event,
		id: newEventId(),
		notes: event.notes.map((note) => ({ ...note })),
		graceNotes: event.graceNotes?.map((note) => ({ ...note })),
		lyrics: event.lyrics?.map((lyric) => ({ ...lyric })),
		articulations: event.articulations ? [...event.articulations] : undefined,
	};
}

/**
 * A local id generator.
 *
 * The model's `newId` is deliberately not imported here: this module is used by
 * the store's clipboard path, and a fresh id per copy is all that is needed.
 * Keeping the counter local also makes the copy path deterministic in tests
 * while still being unique within a session.
 */
let copyCounter = 0;
function newEventId(): string {
	copyCounter += 1;
	return `c${Date.now().toString(36)}${copyCounter}`;
}

/** Copy a passage, deep enough that later edits cannot change the clipboard. */
export function copyEvents(
	events: ScoreEvent[],
	sourceInstrumentId: string,
	sourcePartName: string,
): ClipboardPayload {
	return {
		events: events.map(cloneEvent),
		sourceInstrumentId,
		sourcePartName,
		copiedAt: Date.now(),
	};
}

function nearestDrum(midi: number): DrumKey {
	return DRUMS.reduce((best, drum) =>
		Math.abs(drum.gmMidi - midi) < Math.abs(best.gmMidi - midi) ? drum : best,
	).key;
}

function drumNote(midi: number): { midi: number; drum: DrumKey } {
	const drum = getDrum(nearestDrum(midi));
	return { midi: drum.gmMidi, drum: drum.key };
}

/**
 * Turn copied events into events the destination part can actually play.
 *
 * Pitches stay at concert pitch. A fretted destination re-fingers every note
 * against its own tuning and capo; a drum destination maps pitches to the
 * nearest kit voice and keeps existing drum keys; a pitched destination drops
 * tab positions and drum keys that mean nothing there. Expression, lyrics and
 * chord symbols travel unchanged — they are facts about the passage, not the
 * instrument.
 */
export function adaptEventsForPart(
	events: readonly ScoreEvent[],
	part: Part,
): ScoreEvent[] {
	const target = getInstrument(part.instrumentId);
	const targetIsDrums = target.playback === "drums";
	const strings = targetIsDrums ? null : tuningFor(part);
	const capo = part.capo ?? 0;

	return events.map((event) => {
		const copy = cloneEvent(event);
		if (copy.rest) {
			copy.notes = [];
			copy.graceNotes = undefined;
			return copy;
		}

		if (targetIsDrums) {
			copy.notes = copy.notes.map((note) =>
				note.drum
					? { midi: getDrum(note.drum).gmMidi, drum: note.drum }
					: drumNote(note.midi),
			);
			copy.graceNotes = copy.graceNotes?.map((note) =>
				note.drum
					? { midi: getDrum(note.drum).gmMidi, drum: note.drum }
					: drumNote(note.midi),
			);
			return copy;
		}

		const place = (notes: typeof copy.notes) => {
			const used: number[] = [];
			return notes.map((note) => {
				if (!strings) return { midi: note.midi };
				const position = findStringFret(note.midi, strings, used, capo);
				if (!position) return { midi: note.midi };
				used.push(position.string);
				return {
					midi: note.midi,
					string: position.string,
					fret: position.fret,
				};
			});
		};

		copy.notes = place(copy.notes);
		copy.graceNotes = copy.graceNotes ? place(copy.graceNotes) : undefined;
		return copy;
	});
}
