// Arrangement planning for a transcription, using the user's own API key.
//
// The model makes musical *judgment* calls only — key, time signature, tempo,
// part roles, octave placement, title. It never returns notes: the
// deterministic arranger in `src/core/arrange.ts` owns all note math, so a bad
// response can shift a part by an octave but can never invent pitches.
//
// Requests go straight from the page to Anthropic, or to a configured base URL.
// There is no WebScore server in this path; see `src/stores/ai-key.ts`. The AI
// pass is optional: any failure — no key, a refusal, an unreadable reply — makes
// `requestArrangement` resolve to null and the caller falls back to the
// deterministic analysis.

import type { Analysis, PartSpec } from "@/core/arrange";
import { INSTRUMENTS } from "@/core/instruments";
import type { RawNote } from "@/core/transcribe";

type Sdk = typeof import("@anthropic-ai/sdk");

const MODEL = "claude-opus-5";
const MAX_TOKENS = 4000;
const INSTRUMENT_IDS = INSTRUMENTS.map((i) => i.id);

export interface Arrangement {
	title: string;
	tempo: number;
	timeSig: { beats: number; beatValue: number };
	keyFifths: number;
	parts: PartSpec[];
	/** The model's one-line explanation, shown in the dialog. */
	notes: string;
}

/** Keeps the prompt small — the model needs the shape, not every note. */
const MAX_SAMPLE_NOTES = 200;

const VALID_BEAT_VALUES = [2, 4, 8];

/**
 * The SDK is ~170 KB and most sessions never call it, so it is fetched on first
 * use rather than shipped in the entry chunk.
 */
let sdkPromise: Promise<Sdk> | null = null;
function loadSdk(): Promise<Sdk> {
	sdkPromise ??= import("@anthropic-ai/sdk");
	return sdkPromise;
}

export interface ArrangementRequest {
	analysis: Analysis;
	notes: RawNote[];
	instrumentIds: string[];
	filename?: string;
	apiKey: string;
	/** Anthropic by default; set to reach a local proxy. */
	baseUrl: string;
}

/**
 * Structured output schema. Numeric bounds are deliberately expressed as enums
 * where they matter — `minimum`/`maximum` are not supported by structured
 * outputs, so a plain integer would be unconstrained.
 */
const SCHEMA = {
	type: "object",
	properties: {
		title: {
			type: "string",
			description: "Short descriptive title for the piece, 2-5 words.",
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
			description: "Key signature as position on the circle of fifths.",
		},
		parts: {
			type: "array",
			description:
				"One entry per requested instrument, in the same order as the request.",
			items: {
				type: "object",
				properties: {
					instrumentId: { type: "string", enum: [...INSTRUMENT_IDS] },
					name: {
						type: "string",
						description: "Display name for the staff, e.g. 'Lead Guitar'.",
					},
					role: {
						type: "string",
						enum: ["melody", "harmony", "bass", "percussion"],
					},
					octaveShift: {
						type: "integer",
						enum: [-2, -1, 0, 1, 2],
						description:
							"Octaves to transpose this part before it is folded into the instrument's range.",
					},
				},
				required: ["instrumentId", "name", "role", "octaveShift"],
				additionalProperties: false,
			},
		},
		notes: {
			type: "string",
			description: "One sentence explaining the arrangement choices.",
		},
	},
	required: ["title", "tempo", "timeSig", "keyFifths", "parts", "notes"],
	additionalProperties: false,
} as const;

const SYSTEM_PROMPT = `You are an arranger preparing a transcription of a real audio recording for notation.

You receive a statistical summary of notes that a pitch-detection model extracted from audio, plus the list of instruments the user wants in the score. Decide how the material should be laid out.

Rules:
- Return exactly one part per requested instrument, in the order given. Never add or drop instruments.
- Assign roles so the arrangement makes sense: the highest-register instrument usually carries the melody, the lowest carries the bass. With a single instrument, use "melody".
- A drum kit always has role "percussion" and octaveShift 0. Its notes come from a separate onset detector, so the pitch statistics below say nothing about it.
- Choose octaveShift so each part's material sits comfortably in that instrument's register rather than at the extreme ends. 0 is correct unless the pitch range clearly calls for a shift.
- Treat the detected tempo and key as strong evidence. Only override them when the pitch-class weights or note spacing clearly contradict them.
- Infer the time signature from the note spacing and the detected tempo. Prefer 4/4 unless the evidence points elsewhere.
- The title should describe the character of the music. Do not claim to recognise a specific song.

Keep responses focused and concise.`;

/** Resolves to null instead of throwing — the caller always has a fallback. */
export async function requestArrangement(
	request: ArrangementRequest,
): Promise<Arrangement | null> {
	const { analysis, notes, instrumentIds, filename, apiKey, baseUrl } = request;

	try {
		const sdk = await loadSdk();
		const client = new sdk.default({
			apiKey,
			baseURL: baseUrl || undefined,
			dangerouslyAllowBrowser: true,
			// Anthropic requires this opt-in for calls made from a page. Harmless
			// on a local proxy, which ignores headers it does not know.
			defaultHeaders: { "anthropic-dangerous-direct-browser-access": "true" },
			maxRetries: 1,
		});

		const response = await client.messages.create({
			model: MODEL,
			max_tokens: MAX_TOKENS,
			system: SYSTEM_PROMPT,
			output_config: { format: { type: "json_schema", schema: SCHEMA } },
			messages: [
				{
					role: "user",
					content: buildPrompt(
						analysis,
						sampleNotes(notes, analysis),
						instrumentIds,
						filename,
					),
				},
			],
		});

		if (response.stop_reason === "refusal") return null;

		const text = response.content.find((block) => block.type === "text");
		if (!text || text.type !== "text") return null;

		return normalize(JSON.parse(text.text), instrumentIds);
	} catch {
		// A missing key, a network failure, a malformed reply — all the same to
		// the caller, which uses the deterministic arranger in every case.
		return null;
	}
}

/** Evenly spaced [beat, midi] pairs so long files stay within a sane prompt. */
function sampleNotes(notes: RawNote[], analysis: Analysis): [number, number][] {
	if (notes.length === 0) return [];
	const secondsPerBeat = 60 / analysis.tempo;
	const stride = Math.max(1, Math.ceil(notes.length / MAX_SAMPLE_NOTES));
	const sample: [number, number][] = [];
	for (let i = 0; i < notes.length; i += stride) {
		const beat = (notes[i].startSec - analysis.beatOffsetSec) / secondsPerBeat;
		sample.push([Math.round(beat * 100) / 100, notes[i].midi]);
	}
	return sample;
}

function buildPrompt(
	analysis: Analysis,
	sample: [number, number][],
	instrumentIds: string[],
	filename?: string,
): string {
	const a = analysis;
	const noteNames = [
		"C",
		"C#",
		"D",
		"D#",
		"E",
		"F",
		"F#",
		"G",
		"G#",
		"A",
		"A#",
		"B",
	];
	const histogram = a.pitchClasses
		.map((weight, pc) => `${noteNames[pc]}=${weight.toFixed(2)}`)
		.join(" ");

	const onsetList = sample
		.map(([beat, midi]) => `${beat.toFixed(2)}:${midi}`)
		.join(" ");

	return [
		filename ? `Source file: ${filename}` : null,
		`Duration: ${a.durationSec.toFixed(1)}s`,
		`Detected tempo: ${a.tempo} BPM`,
		`Detected key signature (fifths): ${a.keyFifths}`,
		`Notes detected: ${a.noteCount}`,
		`Pitch range: MIDI ${a.lowMidi}-${a.highMidi}`,
		`Mean polyphony: ${a.polyphony.toFixed(2)} (1.0 = monophonic)`,
		`Pitch-class weights: ${histogram}`,
		"",
		`Requested instruments, in order: ${instrumentIds.join(", ")}`,
		"",
		"Note onsets as beat:midi pairs (downsampled):",
		onsetList || "(none)",
	]
		.filter((line) => line !== null)
		.join("\n");
}

/**
 * Validate the model's response before it reaches the arranger. Anything
 * missing or out of range falls back to a safe value rather than failing.
 */
function normalize(raw: unknown, instrumentIds: string[]): Arrangement | null {
	if (typeof raw !== "object" || raw === null) return null;
	const value = raw as Record<string, unknown>;
	if (typeof value.error === "string") return null;

	const rawParts = Array.isArray(value.parts) ? value.parts : [];
	// The instrument list is the client's decision, not the model's — map by
	// position and ignore any instrumentId the model may have substituted.
	const parts: PartSpec[] = instrumentIds.map((instrumentId, index) => {
		const entry = (rawParts[index] ?? {}) as Record<string, unknown>;
		const shift = Number(entry.octaveShift);
		const name =
			typeof entry.name === "string" && entry.name.trim()
				? entry.name.trim().slice(0, 40)
				: undefined;
		return {
			instrumentId,
			...(name ? { name } : {}),
			octaveShift: Number.isFinite(shift)
				? Math.max(-2, Math.min(2, Math.round(shift)))
				: 0,
		};
	});

	const timeSig = (value.timeSig ?? {}) as Record<string, unknown>;
	const beats = Number(timeSig.beats);
	const beatValue = Number(timeSig.beatValue);
	const tempo = Number(value.tempo);
	const keyFifths = Number(value.keyFifths);

	return {
		title:
			typeof value.title === "string" && value.title.trim()
				? value.title.trim().slice(0, 80)
				: "Transcribed Score",
		tempo:
			Number.isFinite(tempo) && tempo >= 40 && tempo <= 220
				? Math.round(tempo)
				: 120,
		timeSig: {
			beats: Number.isFinite(beats) && beats >= 2 && beats <= 12 ? beats : 4,
			beatValue: VALID_BEAT_VALUES.includes(beatValue) ? beatValue : 4,
		},
		keyFifths:
			Number.isFinite(keyFifths) && Math.abs(keyFifths) <= 4
				? Math.round(keyFifths)
				: 0,
		parts,
		notes: typeof value.notes === "string" ? value.notes.slice(0, 300) : "",
	};
}
