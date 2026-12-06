// Shared machinery for the two BYOK paths that produce a `Score`:
// `ai-compose.ts` (from a text prompt) and `ai-transcribe.ts` (from detected
// audio). Both send the same notation contract and get parsed the same way —
// only the framing differs.
//
// Requests go straight from the page to Anthropic, or to a configured base URL.
// There is no WebScore server in this path; see `src/stores/ai-key.ts`.

import type Anthropic from "@anthropic-ai/sdk";

import { type NotationPart, parseNotation } from "@/core/ai-notation";
import { INSTRUMENTS, getInstrument } from "@/core/instruments";
import type { Score, TimeSignature } from "@/core/model";
import { midiToName } from "@/core/pitch";

type Sdk = typeof import("@anthropic-ai/sdk");

const MODEL = "claude-opus-5";
const INSTRUMENT_IDS = INSTRUMENTS.map((i) => i.id);
const VALID_BEAT_VALUES = [2, 4, 8];

/**
 * The SDK is ~170 KB and most sessions never call it, so it is fetched on first
 * use rather than shipped in the entry chunk — same reason the transcription
 * model is loaded lazily.
 */
let sdkPromise: Promise<Sdk> | null = null;
function loadSdk(): Promise<Sdk> {
	sdkPromise ??= import("@anthropic-ai/sdk");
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
	apiKey: string;
	/** Anthropic by default; set to reach a local proxy. */
	baseUrl: string;
	/** Used only to warn when the model ignored the requested line-up. */
	instrumentIds: string[];
	/** Streaming keeps a long multi-part score under the SDK's HTTP timeout. */
	maxTokens?: number;
	/**
	 * Parse the notation against this time signature regardless of what the
	 * model returned. Segmented transcription pins one signature across every
	 * request — a segment that "chose" 3/4 would not concatenate with the rest.
	 */
	forceTimeSig?: TimeSignature;
	signal?: AbortSignal;
}

/**
 * Numeric bounds are expressed as enums where they matter — structured outputs
 * do not support `minimum`/`maximum`, so a plain integer would be unconstrained.
 */
const SCHEMA = {
	type: "object",
	properties: {
		title: { type: "string", description: "Short title, 2-5 words." },
		composer: {
			type: "string",
			description: "Leave as an empty string unless one is known.",
		},
		tempo: {
			type: "integer",
			description: "Quarter notes per minute, between 40 and 220.",
		},
		timeSig: {
			type: "object",
			properties: {
				beats: { type: "integer", enum: [2, 3, 4, 5, 6, 7, 9, 12] },
				beatValue: { type: "integer", enum: [2, 4, 8] },
			},
			required: ["beats", "beatValue"],
			additionalProperties: false,
		},
		keyFifths: {
			type: "integer",
			enum: [-4, -3, -2, -1, 0, 1, 2, 3, 4],
			description: "Key signature as a position on the circle of fifths.",
		},
		parts: {
			type: "array",
			description: "One entry per instrument in the piece.",
			items: {
				type: "object",
				properties: {
					instrumentId: { type: "string", enum: [...INSTRUMENT_IDS] },
					name: {
						type: "string",
						description: "Staff name, e.g. 'Lead Guitar'.",
					},
					notation: {
						type: "string",
						description:
							"The part written in the bar notation described in the system prompt.",
					},
				},
				required: ["instrumentId", "name", "notation"],
				additionalProperties: false,
			},
		},
		notes: {
			type: "string",
			description: "One sentence on the musical choices you made.",
		},
	},
	required: [
		"title",
		"composer",
		"tempo",
		"timeSig",
		"keyFifths",
		"parts",
		"notes",
	],
	additionalProperties: false,
} as const;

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

Structured outputs enforce this shape when the endpoint supports them; the
instruction is here because a proxy may not.`;

/** A structured-output request that is not a whole score. */
export interface JsonRequest {
	system: string;
	user: string;
	schema: Record<string, unknown>;
	apiKey: string;
	/** Anthropic by default; set to reach a local proxy. */
	baseUrl: string;
	maxTokens?: number;
	signal?: AbortSignal;
}

/**
 * Call the model for a JSON object and return it, with no score assumptions.
 *
 * The selection editor and the assistive tasks reuse the same browser-safe
 * client, streaming and error wording as the composer. Keeping that in one
 * place means a rejected key reads the same everywhere.
 */
export async function requestJson(request: JsonRequest): Promise<unknown> {
	const sdk = await loadSdk();
	const client = new sdk.default({
		apiKey: request.apiKey,
		baseURL: request.baseUrl || undefined,
		dangerouslyAllowBrowser: true,
		defaultHeaders: { "anthropic-dangerous-direct-browser-access": "true" },
		maxRetries: 1,
	});

	let message: Anthropic.Message;
	try {
		const stream = client.messages.stream(
			{
				model: MODEL,
				max_tokens: request.maxTokens ?? 4000,
				system: request.system,
				output_config: {
					format: {
						type: "json_schema",
						schema: request.schema as never,
					},
				},
				messages: [{ role: "user", content: request.user }],
			},
			{ signal: request.signal },
		);
		message = await stream.finalMessage();
	} catch (error) {
		throw new Error(describeError(error, request.baseUrl, sdk));
	}

	if (message.stop_reason === "refusal") {
		throw new Error(
			"Claude declined that request. Try describing the edit differently.",
		);
	}

	const text = message.content.find((block) => block.type === "text");
	if (!text || text.type !== "text") {
		throw new Error("Claude returned an empty response. Try again.");
	}

	const raw = extractJson(text.text);
	if (raw === null) {
		throw new Error(
			message.stop_reason === "max_tokens"
				? "The response was cut off before it finished. Try a shorter passage."
				: "Claude's response could not be read. Try again.",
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
		schema: SCHEMA as unknown as Record<string, unknown>,
		apiKey: request.apiKey,
		baseUrl: request.baseUrl,
		maxTokens: request.maxTokens ?? 32000,
		signal: request.signal,
	});
	return toResult(raw, request.instrumentIds, request.forceTimeSig);
}

/**
 * Read the JSON object out of a reply. Structured outputs make this a plain
 * `JSON.parse`, but a custom endpoint may not support `output_config` — the
 * proxy in `subscription-to-api`, for one, drops it — so a reply can arrive
 * fenced or with a sentence around it. Recovering costs a few lines and saves
 * the whole request.
 */
function extractJson(text: string): unknown | null {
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
		throw new Error("Claude's response was not in the expected shape.");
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
			const instrumentId = String(part.instrumentId ?? "");
			if (!INSTRUMENT_IDS.includes(instrumentId)) return null;
			return {
				instrumentId,
				name: typeof part.name === "string" ? part.name : undefined,
				notation: typeof part.notation === "string" ? part.notation : "",
			};
		})
		.filter((spec): spec is NotationPart => spec !== null);

	if (specs.length === 0) {
		throw new Error("Claude did not return any parts. Try again.");
	}

	const parsed = parseNotation(specs, timeSig);
	if (parsed.noteCount === 0) {
		throw new Error(
			"Claude's notation could not be read as music. Try again, or rephrase the request.",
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
				"Claude did not use exactly the instruments you picked — check the parts below.",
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

function describeError(error: unknown, baseUrl: string, sdk: Sdk): string {
	const Client = sdk.default;

	// Checked first: the SDK wraps an aborted request in its own error type, and
	// Cancel is a user action, not a failure worth explaining.
	if (
		error instanceof Client.APIUserAbortError ||
		(error instanceof DOMException && error.name === "AbortError")
	) {
		return "Cancelled.";
	}
	if (error instanceof Client.AuthenticationError) {
		return "That API key was rejected. Check it and try again.";
	}
	if (error instanceof Client.PermissionDeniedError) {
		return "That key does not have access to this model.";
	}
	if (error instanceof Client.RateLimitError) {
		return "Rate limited by the API. Wait a moment and try again.";
	}
	if (error instanceof Client.APIConnectionError) {
		// The browser reports a blocked preflight as a generic network failure, so
		// a custom endpoint is by far the likeliest cause of getting here.
		return baseUrl
			? `Could not reach ${baseUrl}. Check the server is running and that it allows cross-origin requests from this page.`
			: "Could not reach the Anthropic API. Check your connection.";
	}
	if (error instanceof Client.APIError) {
		return `The API returned an error: ${error.message}`;
	}
	return error instanceof Error ? error.message : "Something went wrong.";
}
