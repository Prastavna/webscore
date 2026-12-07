// Shared machinery for the two BYOK paths that produce a `Score`:
// `ai-compose.ts` (from a text prompt) and `ai-transcribe.ts` (from detected
// audio). Both send the same notation contract and get parsed the same way —
// only the framing differs.
//
// Requests go straight from the page to the provider selected in settings.
// There is no WebScore server in this path; see `src/stores/ai-key.ts` and
// `src/lib/ai-provider.ts`.

import { type NotationPart, parseNotation } from "@/core/ai-notation";
import { INSTRUMENTS } from "@/core/instruments";
import type { Score, TimeSignature } from "@/core/model";
import { midiToName } from "@/core/pitch";
import {
	type AiProviderConfig,
	describeAiError,
	resolveLanguageModel,
} from "@/lib/ai-provider";

type AiSdk = typeof import("ai");

const INSTRUMENT_IDS = INSTRUMENTS.map((i) => i.id);
const VALID_BEAT_VALUES = [2, 4, 8];

/**
 * The AI SDK and the provider packages are imported on first use. Most
 * sessions never call them, so the editor's entry chunk stays small — the same
 * reason the transcription model is loaded lazily.
 */
let sdkPromise: Promise<AiSdk> | null = null;
function loadSdk(): Promise<AiSdk> {
	sdkPromise ??= import("ai");
	return sdkPromise;
}

export interface ScoreResult {
	score: Score;
	/** The model's one-line explanation of what it did. */
	notes: string;
	/** Everything the parser had to fix. Empty means a clean response. */
	warnings: string[];
}

export interface ScoreRequest {
	system: string;
	user: string;
	/** Provider, model, endpoint and key selected in the AI settings. */
	config: AiProviderConfig;
	/** Used only to warn when the model ignored the requested line-up. */
	instrumentIds: string[];
	/** Streaming keeps a long multi-part score from timing out. */
	maxTokens?: number;
	/**
	 * Parse the notation against this time signature regardless of what the
	 * model returned. Segmented transcription pins one signature across every
	 * request — a segment that "chose" 3/4 would not concatenate with the rest.
	 */
	forceTimeSig?: TimeSignature;
	signal?: AbortSignal;
}

function instrumentCatalogue(): string {
	return INSTRUMENTS.map((instrument) => {
		if (instrument.playback === "drums") {
			return `- ${instrument.id} (${instrument.name}): percussion staff, write kit voices instead of pitches.`;
		}
		const [low, high] = instrument.range;
		return `- ${instrument.id} (${instrument.name}): sounding range ${midiToName(low)} to ${midiToName(high)}.`;
	}).join("\n");
}

/**
 * The notation contract, shared verbatim by every path. Callers prepend their
 * own framing and may append task-specific guidance.
 */
export const NOTATION_GUIDE = `# Notation format

Write each part as bars separated by "|". A bar holds whitespace-separated tokens:

  PITCHES/DURATION

- DURATION is w (whole), h (half), q (quarter), 8, 16 or 32. Append "." for dotted, e.g. q. is a dotted quarter.
- PITCHES is one of:
  - r for a rest, e.g. r/q
  - a pitch: letter A-G, optional # or b, then an octave number. C4 is middle C. Examples: C4, F#3, Bb5
  - several pitches joined by "+" to sound together as a chord: C4+E4+G4/h
- On a drum-kit part, write kit voices instead of pitches: kick, snare, hihat, openhat, tom1, tom2, floortom, crash, ride. Combine them the same way: kick+hihat/8

Example of a two-bar guitar part in 4/4:

  |C4/q E4/8 E4/8 G4/h | A4/q. F4/8 C4+E4+G4/h |

# Hard constraints

- Every bar's durations MUST add up to exactly one bar of the time signature you chose. In 4/4 that is four quarter notes. Count each bar before moving on — this is the single most important constraint.
- Write every part over the same number of bars so they line up.
- Keep every pitch inside the instrument's sounding range, listed below. A note outside it gets moved by an octave, which will not sound the way you intended.
- The editor has no ties and no tuplets, and a part cannot hold two independent voices. Simultaneous notes in one part must be written as a chord.
- Match the key signature you return: keyFifths is the circle-of-fifths position, so 0 is C major/A minor, 1 is G major, -1 is F major, and so on. Write accidentals explicitly in the notation regardless.

# Available instruments

${instrumentCatalogue()}

# Output

Reply with a single JSON object and nothing else — no prose around it and no markdown fence:

{"title": string, "composer": string, "tempo": integer 40-220,
 "timeSig": {"beats": integer, "beatValue": 2 | 4 | 8},
 "keyFifths": integer -4..4,
 "parts": [{"instrumentId": string, "name": string, "notation": string}],
 "notes": string}

Prompt instructions are the portable contract: not every provider supports
native structured outputs, so the shape is written out here and validated
afterwards.`;

/** A structured-output request that is not a whole score. */
export interface JsonRequest {
	system: string;
	user: string;
	/** Provider, model, endpoint and key selected in the AI settings. */
	config: AiProviderConfig;
	/** Appended as a JSON Schema when the caller has no prose contract. */
	schema?: Record<string, unknown>;
	maxTokens?: number;
	signal?: AbortSignal;
}

/**
 * Add the schema to the prompt. Providers differ in whether they enforce JSON
 * natively, so every request states the shape in text as well.
 */
function withSchema(system: string, schema?: Record<string, unknown>): string {
	if (!schema) return system;
	return `${system}

# Response format

Return one JSON object only — no prose and no markdown fence. It must match this JSON Schema:

${JSON.stringify(schema)}`;
}

/**
 * Call the model for a JSON object and return it, with no score assumptions.
 *
 * The selection editor and the assistive tasks reuse the same streaming request
 * and error wording as the composer. Keeping that in one place means a rejected
 * key reads the same everywhere, whichever provider is selected.
 */
export async function requestJson(request: JsonRequest): Promise<unknown> {
	const model = await resolveLanguageModel(request.config);
	const sdk = await loadSdk();

	let text: string;
	let finishReason: string;
	try {
		const result = sdk.streamText({
			model,
			system: withSchema(request.system, request.schema),
			prompt: request.user,
			maxOutputTokens: request.maxTokens ?? 4000,
			maxRetries: 1,
			abortSignal: request.signal,
		});
		// Reading the text waits for the stream to finish. Streaming keeps a
		// long score from hitting a provider's request timeout.
		text = await result.text;
		finishReason = await result.finishReason;
	} catch (error) {
		throw new Error(describeAiError(error, request.config));
	}

	if (finishReason === "content-filter") {
		throw new Error(
			"The model declined that request. Try describing the edit differently.",
		);
	}

	if (!text.trim()) {
		throw new Error("The model returned an empty response. Try again.");
	}

	const raw = extractJson(text);
	if (raw === null) {
		throw new Error(
			finishReason === "length"
				? "The response was cut off before it finished. Try a shorter passage."
				: "The model's response could not be read. Try again.",
		);
	}
	return raw;
}

/** Call the model and turn its reply into a `Score`. Throws user-facing text. */
export async function requestScore(
	request: ScoreRequest,
): Promise<ScoreResult> {
	const raw = await requestJson({
		system: request.system,
		user: request.user,
		config: request.config,
		maxTokens: request.maxTokens ?? 32000,
		signal: request.signal,
	});
	return toResult(raw, request.instrumentIds, request.forceTimeSig);
}

/**
 * Read the JSON object out of a reply. The prompts ask for a bare object, but
 * a model may still fence it or wrap it in a sentence. Recovering costs a few
 * lines and saves the whole request.
 */
function extractJson(text: string): unknown {
	const candidates = [text.trim()];

	const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(text);
	if (fenced) candidates.push(fenced[1].trim());

	const first = text.indexOf("{");
	const last = text.lastIndexOf("}");
	if (first >= 0 && last > first) candidates.push(text.slice(first, last + 1));

	for (const candidate of candidates) {
		try {
			const parsed = JSON.parse(candidate);
			if (typeof parsed === "object" && parsed !== null) return parsed;
		} catch {
			// Try the next shape.
		}
	}
	return null;
}

/** Validate the envelope, then hand the notation to the deterministic parser. */
function toResult(
	raw: unknown,
	requested: string[],
	forceTimeSig?: TimeSignature,
): ScoreResult {
	if (typeof raw !== "object" || raw === null) {
		throw new Error("The model's response was not in the expected shape.");
	}
	const value = raw as Record<string, unknown>;

	const timeSigRaw = (value.timeSig ?? {}) as Record<string, unknown>;
	const beats = Number(timeSigRaw.beats);
	const beatValue = Number(timeSigRaw.beatValue);
	const timeSig: TimeSignature = forceTimeSig ?? {
		beats: Number.isFinite(beats) && beats >= 2 && beats <= 12 ? beats : 4,
		beatValue: VALID_BEAT_VALUES.includes(beatValue) ? beatValue : 4,
	};

	const tempo = Number(value.tempo);
	const keyFifths = Number(value.keyFifths);

	const rawParts = Array.isArray(value.parts) ? value.parts : [];
	const specs: NotationPart[] = rawParts
		.map((entry): NotationPart | null => {
			const part = (entry ?? {}) as Record<string, unknown>;
			const instrumentId =
				typeof part.instrumentId === "string" ? part.instrumentId : "";
			if (!INSTRUMENT_IDS.includes(instrumentId)) return null;
			return {
				instrumentId,
				name: typeof part.name === "string" ? part.name : undefined,
				notation: typeof part.notation === "string" ? part.notation : "",
			};
		})
		.filter((spec): spec is NotationPart => spec !== null);

	if (specs.length === 0) {
		throw new Error("The model did not return any parts. Try again.");
	}

	const parsed = parseNotation(specs, timeSig);
	if (parsed.noteCount === 0) {
		throw new Error(
			"The model's notation could not be read as music. Try again, or rephrase the request.",
		);
	}

	const warnings = [...parsed.warnings];
	if (requested.length > 0) {
		const asked = [...requested].sort().join(",");
		const got = parsed.parts
			.map((p) => p.instrumentId)
			.sort()
			.join(",");
		if (asked !== got) {
			warnings.unshift(
				"The model did not use exactly the instruments you picked — check the parts below.",
			);
		}
	}

	const score: Score = {
		title:
			typeof value.title === "string" && value.title.trim()
				? value.title.trim().slice(0, 80)
				: "Untitled",
		composer:
			typeof value.composer === "string"
				? value.composer.trim().slice(0, 80)
				: "",
		tempo:
			Number.isFinite(tempo) && tempo >= 40 && tempo <= 220
				? Math.round(tempo)
				: 120,
		timeSig,
		keyFifths:
			Number.isFinite(keyFifths) && Math.abs(keyFifths) <= 4
				? Math.round(keyFifths)
				: 0,
		parts: parsed.parts,
	};

	return {
		score,
		notes: typeof value.notes === "string" ? value.notes.slice(0, 300) : "",
		warnings,
	};
}
