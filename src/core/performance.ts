// A staff read in performance order.
//
// `core/form.ts` says which written bars are played and in what order;
// `core/sequence.ts` says what a list of events sounds like. This puts the two
// together once, so playback, MIDI and any future audio renderer all hear the
// same repeats, endings, jumps, ties, dynamics and voices.

import { measureLength, restsForTicks } from "./bars";
import { measureOrder } from "./form";
import {
	type Part,
	type Score,
	type ScoreEvent,
	eventTicks,
	sliceMeasures,
	staffVoices,
} from "./model";
import { type TimedNote, timedNotesForVoice } from "./sequence";

/**
 * A voice's events as the performance hears them: each written measure is put
 * in performance order and padded to its bar length with rests.
 *
 * A tie that crosses a barline survives as long as the written bar is full,
 * which is the ordinary case. An underfull bar breaks the tie because the rest
 * that pads it is real silence.
 */
export function performanceEventsForVoice(
	events: ScoreEvent[],
	score: Score,
): ScoreEvent[] {
	const written = sliceMeasures(events, score.timeSig, score.pickup);
	const out: ScoreEvent[] = [];
	for (const measure of measureOrder(score)) {
		const slice = written[measure] ?? [];
		out.push(...slice);
		const used = slice.reduce((sum, event) => sum + eventTicks(event), 0);
		const length = measureLength(score, measure);
		if (used < length) out.push(...restsForTicks(length - used));
	}
	return out;
}

/** A staff's timed notes in performance order, every voice included. */
export function performanceNotesForStaff(
	staff: { events: ScoreEvent[]; voices?: ScoreEvent[][] },
	score: Score,
): TimedNote[] {
	return staffVoices(staff)
		.flatMap((events) => timedNotesForVoice(performanceEventsForVoice(events, score)))
		.sort((a, b) => a.startTick - b.startTick);
}

/** A part's timed notes in performance order. */
export function performanceNotesForPart(part: Part, score: Score): TimedNote[] {
	return part.staves
		.flatMap((staff) => performanceNotesForStaff(staff, score))
		.sort((a, b) => a.startTick - b.startTick);
}
