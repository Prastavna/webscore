// The deterministic half of AI editing: describe a selected passage, read the
// model's replacement back, and preserve the expression a note rewrite should
// not silently discard.
//
// The model still writes the compact bar notation and the parser in
// `ai-notation.ts` still owns every tick. This module only turns the editor's
// events into that notation, and merges lyrics/dynamics/articulations back by
// start position after the parser has done its work.

import { type NotationPart, parseNotation } from "./ai-notation";
import {
	type Articulation,
	type Dynamic,
	type ScoreEvent,
	type TimeSignature,
	eventStartTicks,
	sliceMeasures,
} from "./model";
import { midiToName } from "./pitch";

export type SelectionTaskId =
	| "reharmonize"
	| "chords"
	| "simplify"
	| "countermelody"
	| "continue"
	| "fix"
	| "groove"
	| "lyrics"
	| "voicing";

export type SelectionTaskOutput = "notes" | "chords" | "text";

export interface SelectionTask {
	id: SelectionTaskId;
	label: string;
	description: string;
	output: SelectionTaskOutput;
	/** Applies to the score, or is advice the reader copies. */
	applies: "replace" | "chords" | "none";
	/** Only offer this task on a drum part. */
	drumsOnly?: boolean;
	/** Only offer this task on a part that carries lyrics. */
	lyricsOnly?: boolean;
}

export const SELECTION_TASKS: SelectionTask[] = [
	{
		id: "reharmonize",
		label: "Reharmonize",
		description: "New chord symbols over the selected bars, keeping the notes.",
		output: "chords",
		applies: "chords",
	},
	{
		id: "chords",
		label: "Suggest chords",
		description: "Propose a chord per selected bar from the melody and key.",
		output: "chords",
		applies: "chords",
	},
	{
		id: "simplify",
		label: "Simplify this rhythm",
		description: "Fewer, longer notes while keeping the shape and the words.",
		output: "notes",
		applies: "replace",
	},
	{
		id: "countermelody",
		label: "Write a countermelody",
		description: "A second line that sits against the selected phrase.",
		output: "notes",
		applies: "replace",
	},
	{
		id: "continue",
		label: "Continue this phrase",
		description: "Extend the selection with music that answers it.",
		output: "notes",
		applies: "replace",
	},
	{
		id: "fix",
		label: "Fix this transcription",
		description: "Clean up stray notes, unmusical leaps and unclear rhythm.",
		output: "notes",
		applies: "replace",
	},
	{
		id: "groove",
		label: "Vary the drum groove",
		description: "A new bar pattern for the selected drums, same length.",
		output: "notes",
		applies: "replace",
		drumsOnly: true,
	},
	{
		id: "lyrics",
		label: "Suggest lyric stresses",
		description: "Where the words should land and which syllables to hold.",
		output: "text",
		applies: "none",
		lyricsOnly: true,
	},
	{
		id: "voicing",
		label: "Suggest a voicing",
		description:
			"Turn the chord on the first selected note into playable notes.",
		output: "notes",
		applies: "replace",
	},
];

/** Which tasks make sense for a part. */
export function tasksFor(
	instrumentId: string,
	hasLyrics: boolean,
): SelectionTask[] {
	return SELECTION_TASKS.filter((task) => {
		if (task.drumsOnly) return instrumentId === "drums";
		if (task.lyricsOnly) return hasLyrics;
		// A drum part has no chord symbols or pitched voicing.
		if (instrumentId === "drums") {
			return !["reharmonize", "chords", "voicing"].includes(task.id);
		}
		return true;
	});
}

function noteToken(note: ScoreEvent["notes"][number]): string {
	if (note.drum) return note.drum;
	if (typeof note.midi === "number") return midiToName(note.midi);
	return "C4";
}

function eventToken(event: ScoreEvent): string {
	const duration = `${event.duration}${event.dotted ? "." : ""}`;
	if (event.rest || event.notes.length === 0) return `r/${duration}`;
	return `${event.notes.map(noteToken).join("+")}/${duration}`;
}

/**
 * The selected events as bars of the notation the model already knows.
 *
 * `firstMeasureTicks` shortens only the first bar, and the caller passes it
 * only when the selection begins at written bar 0, where a pickup lives.
 */
export function eventsToNotation(
	events: readonly ScoreEvent[],
	timeSig: TimeSignature,
	firstMeasureTicks?: number,
): string[] {
	return sliceMeasures([...events], timeSig, firstMeasureTicks).map((bar) =>
		bar.map(eventToken).join(" "),
	);
}

/** A whole passage, bars separated by the `|` the parser expects. */
export function passageNotation(
	events: readonly ScoreEvent[],
	timeSig: TimeSignature,
	firstMeasureTicks?: number,
): string {
	return eventsToNotation(events, timeSig, firstMeasureTicks)
		.map((bar) => `|${bar}`)
		.join(" ");
}

/** A plain count for previews and empty responses. */
export function noteCount(events: readonly ScoreEvent[]): number {
	return events.filter((event) => !event.rest && event.notes.length > 0).length;
}

/** The bars where two passages differ, for a preview diff. */
export function changedBars(before: string[], after: string[]): number[] {
	const length = Math.max(before.length, after.length);
	const changed: number[] = [];
	for (let i = 0; i < length; i++) {
		if ((before[i] ?? "") !== (after[i] ?? "")) changed.push(i);
	}
	return changed;
}

/**
 * Copy the marks that still make sense from the original passage.
 *
 * A rhythmic rewrite moves notes, but the singer's words and the player's
 * dynamic are about the phrase, not the exact durations. Matching by start tick
 * keeps a syllable on the beat it was sung on; a generated note with no
 * original at that tick gets no invented marking.
 */
export function preserveExpression(
	original: readonly ScoreEvent[],
	generated: readonly ScoreEvent[],
): ScoreEvent[] {
	const starts = eventStartTicks([...original]);
	const byStart = new Map<number, ScoreEvent>();
	original.forEach((event, index) => {
		byStart.set(Math.round(starts[index] ?? 0), event);
	});
	const generatedStarts = eventStartTicks([...generated]);
	return generated.map((event, index) => {
		const source = byStart.get(Math.round(generatedStarts[index] ?? 0));
		if (!source) return event;
		const merged: ScoreEvent = { ...event };
		if (source.lyrics?.length)
			merged.lyrics = source.lyrics.map((l) => ({ ...l }));
		if (source.dynamic) merged.dynamic = source.dynamic as Dynamic;
		if (source.articulations?.length) {
			merged.articulations = [...source.articulations] as Articulation[];
		}
		if (source.chord) merged.chord = source.chord;
		return merged;
	});
}

export interface ParsedSelectionEdit {
	events: ScoreEvent[];
	warnings: string[];
	noteCount: number;
}

/**
 * Read the model's replacement notation into events for one part.
 *
 * The parser is total, so this never throws; an unreadable response comes back
 * with zero notes and the parser's warnings. The dialog decides whether to
 * offer it.
 */
export function parseSelectionNotation(
	notation: string,
	instrumentId: string,
	timeSig: TimeSignature,
	original: readonly ScoreEvent[] = [],
): ParsedSelectionEdit {
	const spec: NotationPart = { instrumentId, notation };
	const parsed = parseNotation([spec], timeSig);
	const events = parsed.parts[0]?.staves[0]?.events ?? [];
	return {
		events: preserveExpression(original, events),
		warnings: parsed.warnings,
		noteCount: noteCount(events),
	};
}

/** A rough USD estimate from characters, labelled as an estimate in the UI. */
export function estimateSelectionCost(
	system: string,
	user: string,
	maxOutputTokens = 2000,
): { inputTokens: number; outputTokens: number; usd: number } {
	const inputTokens = Math.ceil((system.length + user.length) / 4);
	const outputTokens = Math.min(maxOutputTokens, 1200);
	// Published Opus rates at the time this path was written. The figure is
	// deliberately rough; the dialog calls it an estimate, not a bill.
	const usd = (inputTokens / 1_000_000) * 15 + (outputTokens / 1_000_000) * 75;
	return { inputTokens, outputTokens, usd };
}
