// The order the bars are actually played in.
//
// Repeats, endings and D.C./D.S. jumps are facts about the form, not about any
// one staff's event list. This module turns the written measures plus
// `Score.marks` into a linear performance order. Playback, MIDI export and the
// playhead all read the same order, so what is heard and where the cursor
// appears cannot disagree.

import { barCount, measureLength } from "./bars";
import type { MeasureMark, Score } from "./model";

export interface PerformanceMeasure {
	measure: number;
	startTick: number;
	endTick: number;
}

function marksByMeasure(score: Score): Map<number, MeasureMark> {
	const map = new Map<number, MeasureMark>();
	for (const mark of score.marks ?? []) map.set(mark.measure, mark);
	return map;
}

/**
 * Which ending a measure belongs to, if any.
 *
 * An ending starts at `endingStart` and runs to the next `endingStop`. A
 * one-bar ending can carry both flags on the same mark.
 */
function endingNumbers(score: Score, count: number): (number | undefined)[] {
	const ends = Array.from<number | undefined>({ length: count });
	const marks = [...(score.marks ?? [])].sort((a, b) => a.measure - b.measure);
	for (let i = 0; i < marks.length; i++) {
		const start = marks[i];
		if (start.endingStart === undefined) continue;
		const stop =
			start.endingStop === true
				? start.measure
				: (marks.slice(i + 1).find((mark) => mark.endingStop)?.measure ??
					start.measure);
		for (let m = start.measure; m <= Math.min(stop, count - 1); m++) {
			ends[m] = start.endingStart;
		}
	}
	return ends;
}

function clampPasses(value: number | undefined): number {
	if (value === undefined) return 2;
	return Math.max(2, Math.min(16, Math.round(value)));
}

/**
 * Expand repeats and endings into a first-pass order.
 *
 * The scan is deliberately flat: a repeat section begins at its forward
 * barline (or the start of the score) and ends at its backward barline, and
 * every pass plays that span except for endings that belong to another pass.
 * Nested repeats are read as sequential sections rather than as a tree.
 */
function repeatOrder(score: Score, count: number): number[] {
	const marks = marksByMeasure(score);
	const endings = endingNumbers(score, count);
	const order: number[] = [];
	let sectionStart: number | null = null;
	let i = 0;

	const appendSection = (start: number, end: number, passes: number) => {
		for (let pass = 1; pass <= passes; pass++) {
			for (let m = start; m <= end && m < count; m++) {
				const ending = endings[m];
				if (ending !== undefined && ending !== pass) continue;
				order.push(m);
			}
		}
	};

	while (i < count) {
		const mark = marks.get(i);
		if (sectionStart === null && mark?.repeatStart) {
			sectionStart = i;
			i++;
			continue;
		}
		if (sectionStart !== null && mark?.repeatEnd !== undefined) {
			appendSection(sectionStart, i, clampPasses(mark.repeatEnd));
			sectionStart = null;
			i++;
			continue;
		}
		if (sectionStart === null) order.push(i);
		i++;
	}
	// A forward repeat with no backward barline is read once rather than
	// dropped; the score is malformed, but the music should still play.
	if (sectionStart !== null) {
		for (let m = sectionStart; m < count; m++) order.push(m);
	}
	return order.length > 0 ? order : [0];
}

function firstIndex(order: number[], measure: number): number {
	return order.indexOf(measure);
}

/**
 * Apply one D.C. or D.S. jump after the repeats are expanded.
 *
 * Standard practice is a single jump; modelling nested jumps would need a
 * notation the editor cannot write yet.
 */
function applyJump(score: Score, base: number[]): number[] {
	const marks = marksByMeasure(score);
	const dc = [...marks.values()].find((mark) => mark.dcAlFine);
	if (dc) {
		const cut = firstIndex(base, dc.measure);
		if (cut >= 0) {
			const fine = [...marks.values()].find((mark) => mark.fine);
			if (fine) {
				const fineIndex = firstIndex(base, fine.measure);
				if (fineIndex >= 0) {
					return [...base.slice(0, cut + 1), ...base.slice(0, fineIndex + 1)];
				}
			}
			return base;
		}
	}

	const ds = [...marks.values()].find((mark) => mark.dsAlCoda);
	if (!ds) return base;
	const cut = firstIndex(base, ds.measure);
	const segno = [...marks.values()].find((mark) => mark.segno);
	const toCoda = [...marks.values()].find((mark) => mark.toCoda);
	const coda = [...marks.values()].find((mark) => mark.coda);
	if (cut < 0 || !segno || !coda) return base;
	const segnoIndex = firstIndex(base, segno.measure);
	const codaIndex = firstIndex(base, coda.measure);
	if (segnoIndex < 0 || codaIndex < 0) return base;
	const jumpEnd = toCoda
		? base.findIndex(
				(measure, index) => index >= segnoIndex && measure === toCoda.measure,
			)
		: base.length - 1;
	const bodyEnd = jumpEnd >= 0 ? jumpEnd + 1 : base.length;
	// A D.S. instruction sitting after the Coda is part of the body, not of the
	// coda itself; the jump has already happened, so do not play it again.
	const codaTail = base
		.slice(codaIndex)
		.filter((measure) => measure !== ds.measure);
	return [
		...base.slice(0, cut + 1),
		...base.slice(segnoIndex, bodyEnd),
		...codaTail,
	];
}

/** The measure numbers in performance order. */
export function measureOrder(score: Score): number[] {
	const count = barCount(score);
	return applyJump(score, repeatOrder(score, count));
}

/** The performance order with tick positions, ready for playback and the playhead. */
export function performanceMeasures(score: Score): PerformanceMeasure[] {
	let tick = 0;
	return measureOrder(score).map((measure) => {
		const startTick = tick;
		tick += measureLength(score, measure);
		return { measure, startTick, endTick: tick };
	});
}

export function performanceTotalTicks(score: Score): number {
	const measures = performanceMeasures(score);
	return measures.length > 0 ? measures[measures.length - 1].endTick : 0;
}

/**
 * The written measure a performance tick falls in, and how far into it.
 *
 * The same measure can appear twice in the performance order; the first
 * occurrence wins, which is what makes the playhead jump back on a repeat.
 */
export function sourceMeasureAt(
	score: Score,
	tick: number,
): { measure: number; tickInMeasure: number } | null {
	if (tick < 0) return null;
	for (const span of performanceMeasures(score)) {
		if (tick >= span.startTick && tick < span.endTick) {
			return {
				measure: span.measure,
				tickInMeasure: tick - span.startTick,
			};
		}
	}
	const measures = performanceMeasures(score);
	if (measures.length === 0) return null;
	const last = measures[measures.length - 1];
	return {
		measure: last.measure,
		tickInMeasure: Math.max(0, last.endTick - last.startTick),
	};
}
