// Bar operations on the implicit measure grid.
//
// A staff is still a flat event list: a bar exists because the events before it
// add up to the time signature's length, not because the model stores a
// barline. Inserting a bar therefore inserts a rest of exactly one bar; deleting
// one removes the events that fill it. Everything here works across every part,
// staff and voice so the score cannot drift out of alignment.

import {
	type MeasureMark,
	type Score,
	type ScoreEvent,
	type Staff,
	type TimeSignature,
	DURATION_TICKS,
	type Duration,
	eventTicks,
	measureTicks,
	newId,
	sliceMeasures,
	staffVoices,
} from "./model";

/** The length of one bar, with the first bar shortened by a pickup. */
export function measureLength(score: Score, measure: number): number {
	return measure === 0 && score.pickup
		? score.pickup
		: measureTicks(score.timeSig);
}

/** The first event index of every measure in one voice. */
export function measureStartIndices(
	events: ScoreEvent[],
	ts: TimeSignature,
	pickup?: number,
): number[] {
	const slices = sliceMeasures(events, ts, pickup);
	const indices: number[] = [];
	let index = 0;
	for (const slice of slices) {
		indices.push(index);
		index += slice.length;
	}
	indices.push(index);
	return indices;
}

/** Which measure an event index belongs to, zero based. */
export function measureOfEvent(
	events: ScoreEvent[],
	ts: TimeSignature,
	eventIndex: number,
	pickup?: number,
): number {
	const slices = sliceMeasures(events, ts, pickup);
	let index = 0;
	for (let m = 0; m < slices.length; m++) {
		index += slices[m].length;
		if (eventIndex < index) return m;
	}
	return Math.max(0, slices.length - 1);
}

/** The number of measures in the longest staff or voice. */
export function barCount(score: Score): number {
	let count = 1;
	for (const part of score.parts) {
		for (const staff of part.staves) {
			for (const events of staffVoices(staff)) {
				count = Math.max(
					count,
					sliceMeasures(events, score.timeSig, score.pickup).length,
				);
			}
		}
	}
	return count;
}

/**
 * One or more rests that add up to exactly `ticks`.
 *
 * Most bars are one whole, half or dotted note; an awkward gap is split
 * greedily from the longest value down. Rests are what make an inserted bar
 * exist at all in a flat event list.
 */
export function restsForTicks(ticks: number): ScoreEvent[] {
	const rests: ScoreEvent[] = [];
	let remaining = Math.round(ticks);
	const values: { duration: Duration; dotted: boolean; triplet: boolean }[] =
		[];
	for (const duration of Object.keys(DURATION_TICKS) as Duration[]) {
		for (const dotted of [false, true]) {
			for (const triplet of [false, true]) {
				values.push({ duration, dotted, triplet });
			}
		}
	}
	values.sort(
		(a, b) =>
			eventTicks({
				id: "",
				duration: b.duration,
				dotted: b.dotted,
				rest: true,
				notes: [],
				triplet: b.triplet,
			}) -
			eventTicks({
				id: "",
				duration: a.duration,
				dotted: a.dotted,
				rest: true,
				notes: [],
				triplet: a.triplet,
			}),
	);
	while (remaining > 0) {
		let chosen: (typeof values)[number] | null = null;
		for (const value of values) {
			const ticksFor = eventTicks({
				id: "",
				duration: value.duration,
				dotted: value.dotted,
				rest: true,
				notes: [],
				triplet: value.triplet,
			});
			if (ticksFor <= remaining) {
				chosen = value;
				break;
			}
		}
		if (!chosen) {
			// A malformed tick count is better cut short than written as a rest
			// that overruns the bar.
			break;
		}
		const used = eventTicks({
			id: "",
			duration: chosen.duration,
			dotted: chosen.dotted,
			rest: true,
			notes: [],
			triplet: chosen.triplet,
		});
		rests.push({
			id: newId(),
			duration: chosen.duration,
			dotted: chosen.dotted,
			rest: true,
			notes: [],
			triplet: chosen.triplet || undefined,
		});
		remaining -= used;
	}
	return rests;
}

function setVoiceEvents(staff: Staff, slicesByVoice: ScoreEvent[][][]): void {
	staff.events = slicesByVoice[0]?.flat() ?? [];
	if (slicesByVoice.length > 1) {
		staff.voices = slicesByVoice.slice(1).map((slices) => slices.flat());
	} else {
		staff.voices = undefined;
	}
}

/**
 * Mutate every staff and voice through the same measure edit.
 *
 * `edit` receives the measure slices of one voice and returns a new list. The
 * caller does the work once per voice so every part stays in step.
 */
function editEveryVoice(
	score: Score,
	edit: (slices: ScoreEvent[][]) => ScoreEvent[][],
): void {
	for (const part of score.parts) {
		for (const staff of part.staves) {
			const slicesByVoice = staffVoices(staff).map((events) =>
				edit(sliceMeasures(events, score.timeSig, score.pickup)),
			);
			setVoiceEvents(staff, slicesByVoice);
		}
	}
}

function insertIndex(atMeasure: number, where: "before" | "after"): number {
	return Math.max(0, where === "before" ? atMeasure : atMeasure + 1);
}

/** Shift every mark at or after `at` by `delta` measures. */
function shiftMarks(score: Score, at: number, delta: number): void {
	if (!score.marks) return;
	for (const mark of score.marks) {
		if (mark.measure >= at) mark.measure = Math.max(0, mark.measure + delta);
	}
}

function dropMarkAt(score: Score, at: number): void {
	if (!score.marks) return;
	score.marks = score.marks.filter((mark) => mark.measure !== at);
}

/** Keep the mark list in measure order and merge duplicate bars. */
export function tidyMarks(score: Score): void {
	if (!score.marks) return;
	const byMeasure = new Map<number, MeasureMark>();
	for (const mark of score.marks) {
		const existing = byMeasure.get(mark.measure);
		if (!existing) {
			byMeasure.set(mark.measure, mark);
			continue;
		}
		// Merge fields instead of dropping the newer mark; two edits to the
		// same bar should add up rather than silently replace each other.
		byMeasure.set(mark.measure, { ...existing, ...mark });
	}
	score.marks = [...byMeasure.values()].sort((a, b) => a.measure - b.measure);
}

/**
 * Insert an empty bar before or after the given measure in every voice.
 *
 * A pickup keeps its place at measure 0, so "before the pickup" inserts after
 * it rather than turning the anacrusis into a full bar.
 */
export function insertBar(
	score: Score,
	atMeasure: number,
	where: "before" | "after" = "before",
): number {
	let index = insertIndex(atMeasure, where);
	if (score.pickup && index === 0) index = 1;
	editEveryVoice(score, (slices) => {
		while (slices.length < index) slices.push([]);
		slices.splice(index, 0, restsForTicks(measureTicks(score.timeSig)));
		return slices;
	});
	shiftMarks(score, index, 1);
	tidyMarks(score);
	return index;
}

/** Delete a bar from every voice. Returns false when there is nothing there. */
export function deleteBar(score: Score, atMeasure: number): boolean {
	if (atMeasure < 0 || atMeasure >= barCount(score)) return false;
	editEveryVoice(score, (slices) => {
		if (atMeasure < slices.length) slices.splice(atMeasure, 1);
		return slices;
	});
	if (atMeasure === 0 && score.pickup) score.pickup = undefined;
	dropMarkAt(score, atMeasure);
	shiftMarks(score, atMeasure + 1, -1);
	tidyMarks(score);
	return true;
}

/** Set or clear the anacrusis length in ticks. */
export function setPickup(score: Score, ticks: number | null): boolean {
	const full = measureTicks(score.timeSig);
	if (ticks === null || ticks <= 0 || ticks >= full) {
		if (score.pickup === undefined) return false;
		score.pickup = undefined;
		return true;
	}
	const next = Math.round(ticks);
	if (score.pickup === next) return false;
	score.pickup = next;
	return true;
}

/** Whether a bar holds no sounding notes in any voice. */
export function barIsEmpty(score: Score, atMeasure: number): boolean {
	for (const part of score.parts) {
		for (const staff of part.staves) {
			for (const events of staffVoices(staff)) {
				const slices = sliceMeasures(events, score.timeSig, score.pickup);
				for (const event of slices[atMeasure] ?? []) {
					if (!event.rest && event.notes.length > 0) return false;
				}
			}
		}
	}
	return true;
}

/**
 * Push the rest of a bar behind a barline.
 *
 * The implicit model has no barline to move, so the honest operation is to fill
 * the space before the cursor event with rests: the event then starts a new
 * bar. It adds silence, which is why the command is worded as a split rather
 * than sold as pure rebarring.
 */
export function splitBarAtEvent(
	score: Score,
	partIndex: number,
	staffIndex: number,
	voiceIndex: number,
	eventIndex: number,
): boolean {
	const part = score.parts[partIndex];
	const staff = part?.staves[staffIndex];
	if (!staff) return false;
	const events = staffVoices(staff)[voiceIndex];
	if (!events) return false;
	const slices = sliceMeasures(events, score.timeSig, score.pickup);
	let measure = -1;
	let indexInMeasure = -1;
	let index = 0;
	for (let m = 0; m < slices.length; m++) {
		if (eventIndex < index + slices[m].length) {
			measure = m;
			indexInMeasure = eventIndex - index;
			break;
		}
		index += slices[m].length;
	}
	if (measure === -1 || indexInMeasure <= 0) return false;
	const used = slices[measure]
		.slice(0, indexInMeasure)
		.reduce((sum, event) => sum + eventTicks(event), 0);
	const length = measureLength(score, measure);
	const gap = length - used;
	if (gap <= 0) return false;
	const rests = restsForTicks(gap);
	events.splice(eventIndex, 0, ...rests);
	shiftMarks(score, measure + 1, 1);
	tidyMarks(score);
	return true;
}

/**
 * Join the next bar into this one when it has no notes.
 *
 * With implicit barlines there is nothing to remove but the empty bar itself,
 * so a bar with music refuses rather than deleting it.
 */
export function joinNextBar(score: Score, atMeasure: number): boolean {
	if (atMeasure < 0 || atMeasure + 1 >= barCount(score)) return false;
	if (!barIsEmpty(score, atMeasure + 1)) return false;
	return deleteBar(score, atMeasure + 1);
}
