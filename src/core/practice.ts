// Practice transport: where a loop starts and ends, and how fast it runs.
//
// The editor has no range selection yet — that arrives with M5 — so a loop is
// a written-bar range rather than a highlighted passage. Turning written bars
// into a performance span is not simply `measure * barLength`: repeats,
// endings and jumps mean the same written bar can appear more than once. This
// module asks `core/form.ts` where the bar is actually played, so a loop over
// bars 5–6 loops the first time those bars are heard.

import { performanceMeasures, performanceTotalTicks } from "./form";
import type { Score } from "./model";

/** Written bars to loop, inclusive, zero based with a pickup at 0. */
export interface LoopRange {
	startMeasure: number;
	endMeasure: number;
}

/** A span of performance ticks, with the first tick included and the last out. */
export interface TickRange {
	startTick: number;
	endTick: number;
}

export const SPEED_MIN = 0.5;
export const SPEED_MAX = 1.2;
export const SPEED_STEP = 0.05;
export const SPEED_DEFAULT = 1;

/** Keep a practice speed in the range the transport promises. */
export function clampSpeed(value: number): number {
	if (!Number.isFinite(value)) return SPEED_DEFAULT;
	const stepped = Math.round(value / SPEED_STEP) * SPEED_STEP;
	return Math.min(SPEED_MAX, Math.max(SPEED_MIN, Number(stepped.toFixed(2))));
}

/** "80%" — the way the rail and status line say a speed. */
export function formatSpeed(speed: number): string {
	return `${Math.round(clampSpeed(speed) * 100)}%`;
}

/** A one-bar loop on `measure`, which is what "loop this bar" means. */
export function loopAtMeasure(measure: number): LoopRange {
	const start = Math.max(0, Math.round(measure));
	return { startMeasure: start, endMeasure: start };
}

/**
 * The performance span a written-bar loop covers, or null when there is no
 * music to loop.
 *
 * The loop begins at the first time the start bar is heard and ends at the end
 * of the first time the end bar is heard after that. A bar skipped by an ending
 * is not invented; if either end is missing from the performance order, the
 * nearest playable end is used.
 */
export function performanceRangeForLoop(
	score: Score,
	loop: LoopRange | null,
): TickRange | null {
	if (!loop) return null;
	const spans = performanceMeasures(score);
	if (spans.length === 0) return null;

	let first = Math.min(loop.startMeasure, loop.endMeasure);
	let last = Math.max(loop.startMeasure, loop.endMeasure);
	first = Math.max(0, Math.round(first));
	last = Math.max(first, Math.round(last));

	let startIndex = spans.findIndex((span) => span.measure >= first);
	if (startIndex < 0) startIndex = spans.length - 1;
	let endIndex = spans.findIndex(
		(span, index) => index >= startIndex && span.measure >= last,
	);
	if (endIndex < 0) endIndex = spans.length - 1;

	const startTick = spans[startIndex].startTick;
	const endTick = spans[endIndex].endTick;
	return endTick > startTick ? { startTick, endTick } : null;
}

/**
 * Where in the performance a written position is first heard.
 *
 * Used by "play from cursor": the cursor names a written bar and a tick inside
 * it, while the player schedules performance ticks. When repeats are present
 * the first occurrence is the one a player means by pressing Play there.
 */
export function performanceTickForSource(
	score: Score,
	measure: number,
	tickInMeasure = 0,
): number {
	const spans = performanceMeasures(score);
	const span = spans.find((candidate) => candidate.measure === measure);
	if (!span)
		return Math.max(0, Math.min(tickInMeasure, performanceTotalTicks(score)));
	const length = span.endTick - span.startTick;
	const inside = Math.max(0, Math.min(Math.round(tickInMeasure), length));
	return span.startTick + inside;
}

/** A readable name for the loop range, for the rail and live announcements. */
export function loopLabel(loop: LoopRange | null): string {
	if (!loop) return "No loop";
	const first = Math.min(loop.startMeasure, loop.endMeasure) + 1;
	const last = Math.max(loop.startMeasure, loop.endMeasure) + 1;
	return first === last ? `Bar ${first}` : `Bars ${first}–${last}`;
}
