// Ask the model to edit one selected passage, using the user's own key.
//
// The model never sees or returns ticks. It sees the selected bars in the same
// compact notation the composer uses, and its reply is parsed by the same
// deterministic reader. This module builds the prompt, validates the envelope
// and fits the result back into the passage's number of bars.

import {
	type ParsedSelectionEdit,
	type SelectionTask,
	type SelectionTaskId,
	changedBars,
	eventsToNotation,
	noteCount,
	parseSelectionNotation,
	passageNotation,
	preserveExpression,
} from "@/core/ai-selection";
import { restsForTicks } from "@/core/bars";
import { getInstrument } from "@/core/instruments";
import {
	type Score,
	type ScoreEvent,
	type TimeSignature,
	measureTicks,
	staffVoice,
	sliceMeasures,
} from "@/core/model";
import type { AiProviderConfig } from "@/lib/ai-provider";
import { NOTATION_GUIDE, requestJson } from "@/lib/ai-score";

export interface SelectionEditRequest {
	score: Score;
	partIndex: number;
	staffIndex: number;
	voiceIndex: number;
	start: number;
	end: number;
	task: SelectionTask;
	instruction: string;
	/** Provider, model, endpoint and key selected in the AI settings. */
	config: AiProviderConfig;
	signal?: AbortSignal;
}

export interface SelectionEditResult {
	task: SelectionTaskId;
	instrumentId: string;
	bars: string[];
	after: string[];
	changed: number[];
	events?: ScoreEvent[];
	chords?: string[];
	beforeChords?: string[];
	suggestions?: string[];
	warnings: string[];
	explanation: string;
	noteCount: number;
	barCount: number;
}

const CHORD_SCHEMA = {
	type: "object",
	properties: {
		chords: {
			type: "array",
			description:
				"One chord symbol per bar, in order. Use an empty string for a bar with no chord.",
			items: { type: "string" },
		},
		notes: {
			type: "string",
			description: "One sentence about the harmonic choices.",
		},
	},
	required: ["chords", "notes"],
	additionalProperties: false,
} as const;

const NOTES_SCHEMA = {
	type: "object",
	properties: {
		notation: {
			type: "string",
			description:
				"The replacement bars in the compact notation, separated by |.",
		},
		notes: {
			type: "string",
			description: "One sentence about what changed and why.",
		},
	},
	required: ["notation", "notes"],
	additionalProperties: false,
} as const;

const TEXT_SCHEMA = {
	type: "object",
	properties: {
		suggestions: {
			type: "array",
			description: "Short, practical suggestions, one per item.",
			items: { type: "string" },
		},
		notes: {
			type: "string",
			description: "One sentence tying the suggestions together.",
		},
	},
	required: ["suggestions", "notes"],
	additionalProperties: false,
} as const;

function systemPrompt(task: SelectionTask): string {
	const output =
		task.output === "chords"
			? `Return exactly one chord symbol per bar in the "chords" array, in order. Use an empty string when a bar needs no chord. Write the symbols at concert pitch.`
			: task.output === "text"
				? `Return short suggestions in the "suggestions" array. Do not rewrite notes.`
				: `Return the replacement passage in "notation", using the same number of bars as the selection. The instrument is fixed; write one part only.`;

	return `You are editing one selected passage inside a notation editor.

${NOTATION_GUIDE}

# This task

${task.description}

${output}

- The passage is written for one instrument. Keep every pitch inside its range.
- Match the passage's bar count and time signature unless the task explicitly asks for an extension.
- Do not return a whole score, a title, a tempo or a key signature.
- Do not explain the notation format to the user. Put one short sentence in "notes".

Write music that answers the request.`;
}

function keyLabel(fifths: number): string {
	const names = [
		"C major",
		"G major",
		"D major",
		"A major",
		"E major",
		"B major",
		"F♯ major",
		"C♯ major",
		"F major",
		"B♭ major",
		"E♭ major",
		"A♭ major",
		"D♭ major",
		"G♭ major",
		"C♭ major",
	];
	if (fifths >= 0) return names[fifths] ?? `${fifths} sharps`;
	return names[8 + Math.abs(fifths)] ?? `${Math.abs(fifths)} flats`;
}

function contextAround(
	events: ScoreEvent[],
	start: number,
	end: number,
	timeSig: TimeSignature,
	pickup: number | undefined,
): string {
	const bars = eventsToNotation(events, timeSig, pickup);
	const before = start > 0 ? (bars[start - 1] ?? "") : "";
	const after = bars[end + 1] ?? "";
	const middle = bars.slice(start, end + 1).join(" | ");
	return `One bar before: ${before || "(none)"}\nSelected passage: ${middle}\nOne bar after: ${after || "(none)"}`;
}

function userPrompt(request: SelectionEditRequest): string {
	const { score, partIndex, staffIndex, voiceIndex, start, end } = request;
	const part = score.parts[partIndex];
	const staff = part?.staves[staffIndex];
	const events = staff ? staffVoice(staff, voiceIndex) : [];
	const selection = events.slice(start, end + 1);
	const bars = sliceMeasures(events, score.timeSig, score.pickup);
	const firstMeasureTicks =
		start === 0 && score.pickup ? score.pickup : undefined;
	const notation = passageNotation(selection, score.timeSig, firstMeasureTicks);
	const selectedBars = eventsToNotation(
		selection,
		score.timeSig,
		firstMeasureTicks,
	);
	const barStart = bars.findIndex((bar) => bar[0]?.id === selection[0]?.id);
	const barEnd = barStart >= 0 ? barStart + selectedBars.length - 1 : -1;
	const context = contextAround(
		events,
		Math.max(0, barStart),
		Math.max(0, barEnd),
		score.timeSig,
		score.pickup,
	);

	return [
		`Piece: ${score.title || "Untitled"}`,
		`Tempo: ${score.tempo} BPM`,
		`Time signature: ${score.timeSig.beats}/${score.timeSig.beatValue}`,
		`Key: ${keyLabel(score.keyFifths)}`,
		`Part: ${part?.name ?? "Part"} (${getInstrument(part?.instrumentId ?? "piano").name})`,
		`Passage length: ${selectedBars.length} ${selectedBars.length === 1 ? "bar" : "bars"}`,
		"",
		context,
		"",
		`Selected notation:\n${notation}`,
		request.instruction.trim()
			? `\nThe player also asks: ${request.instruction.trim()}`
			: "",
	]
		.filter(Boolean)
		.join("\n");
}

function asStringArray(value: unknown): string[] {
	if (!Array.isArray(value)) return [];
	return value
		.map((item) => (typeof item === "string" ? item.trim() : ""))
		.filter((item) => item.length > 0);
}

function asText(value: unknown): string {
	return typeof value === "string" ? value.trim().slice(0, 400) : "";
}

/**
 * Fit parsed events to the selection's bar count.
 *
 * A model that adds or drops a bar is a real failure of the contract, but the
 * response is still useful. Trimming or padding with rests keeps the rest of
 * the score from shifting; the warnings say what happened.
 */
function fitToBars(
	events: ScoreEvent[],
	bars: number,
	timeSig: TimeSignature,
	firstMeasureTicks?: number,
): { events: ScoreEvent[]; warnings: string[] } {
	const warnings: string[] = [];
	let slices = sliceMeasures(events, timeSig, firstMeasureTicks);
	if (slices.length > bars) {
		warnings.push(
			`The reply was ${slices.length} bars; the extra ${slices.length - bars} were left out.`,
		);
		slices = slices.slice(0, bars);
	} else if (slices.length < bars) {
		warnings.push(
			`The reply was ${slices.length} bars; ${bars - slices.length} were filled with rests.`,
		);
		for (let i = slices.length; i < bars; i++) {
			const ticks =
				i === 0 && firstMeasureTicks
					? firstMeasureTicks
					: measureTicks(timeSig);
			slices.push(restsForTicks(ticks));
		}
	}
	return { events: slices.flat(), warnings };
}

/** Run one selection edit. Throws a message suitable for the dialog. */
export async function editSelection(
	request: SelectionEditRequest,
): Promise<SelectionEditResult> {
	const { score, partIndex, staffIndex, voiceIndex, start, end } = request;
	const part = score.parts[partIndex];
	const staff = part?.staves[staffIndex];
	const events = staff ? staffVoice(staff, voiceIndex) : [];
	const selection = events.slice(start, end + 1);
	const before = eventsToNotation(
		selection,
		score.timeSig,
		start === 0 ? score.pickup : undefined,
	);
	const beforeBars = sliceMeasures(
		[...selection],
		score.timeSig,
		start === 0 ? score.pickup : undefined,
	);
	const beforeChords = beforeBars.map((bar) => bar[0]?.chord ?? "");
	const barCount = before.length;
	if (barCount === 0) throw new Error("The selection is empty.");

	const system = systemPrompt(request.task);
	const user = userPrompt(request);
	const schema =
		request.task.output === "chords"
			? CHORD_SCHEMA
			: request.task.output === "text"
				? TEXT_SCHEMA
				: NOTES_SCHEMA;

	const raw = await requestJson({
		system,
		user,
		schema,
		config: request.config,
		maxTokens: 4000,
		signal: request.signal,
	});

	if (!raw || typeof raw !== "object") {
		throw new Error("The model's response was not in the expected shape.");
	}
	const value = raw as Record<string, unknown>;
	const explanation = asText(value.notes);
	const warnings: string[] = [];

	if (request.task.output === "chords") {
		const chords = asStringArray(value.chords);
		if (chords.length === 0) {
			throw new Error("The model did not return any chord symbols. Try again.");
		}
		if (chords.length !== barCount) {
			warnings.push(
				`Expected ${barCount} chord${barCount === 1 ? "" : "s"}, got ${chords.length}.`,
			);
		}
		const fitted = chords.slice(0, barCount);
		while (fitted.length < barCount) fitted.push("");
		return {
			task: request.task.id,
			instrumentId: part?.instrumentId ?? "piano",
			bars: before,
			after: fitted,
			changed: changedBars(beforeChords, fitted),
			chords: fitted,
			beforeChords,
			warnings,
			explanation,
			noteCount: noteCount(selection),
			barCount,
		};
	}

	if (request.task.output === "text") {
		const suggestions = asStringArray(value.suggestions);
		if (suggestions.length === 0) {
			throw new Error("The model did not return any suggestions. Try again.");
		}
		return {
			task: request.task.id,
			instrumentId: part?.instrumentId ?? "piano",
			bars: before,
			after: before,
			changed: [],
			suggestions,
			warnings,
			explanation,
			noteCount: noteCount(selection),
			barCount,
		};
	}

	const notation =
		typeof value.notation === "string" ? value.notation.trim() : "";
	if (!notation) {
		throw new Error("The model did not return any music. Try again.");
	}
	const parsed: ParsedSelectionEdit = parseSelectionNotation(
		notation,
		part?.instrumentId ?? "piano",
		score.timeSig,
		selection,
	);
	if (parsed.noteCount === 0) {
		throw new Error(
			"The model's notation could not be read as music. Try again, or describe the edit differently.",
		);
	}
	const fitted = fitToBars(
		parsed.events,
		barCount,
		score.timeSig,
		start === 0 ? score.pickup : undefined,
	);
	const after = eventsToNotation(
		fitted.events,
		score.timeSig,
		start === 0 ? score.pickup : undefined,
	);
	return {
		task: request.task.id,
		instrumentId: part?.instrumentId ?? "piano",
		bars: before,
		after,
		changed: changedBars(before, after),
		events: preserveExpression(selection, fitted.events),
		warnings: [...parsed.warnings, ...fitted.warnings],
		explanation,
		noteCount: noteCount(fitted.events),
		barCount,
	};
}

/** The prompt text, exported so the cost estimate and a test can see it. */
export function selectionPrompts(request: SelectionEditRequest): {
	system: string;
	user: string;
} {
	return {
		system: systemPrompt(request.task),
		user: userPrompt(request),
	};
}
