// Turns a compact analysis of a transcription into arrangement decisions.
//
// This function makes musical *judgment* calls only — key, time signature,
// tempo, part roles, octave placement, title. It never returns notes: the
// deterministic arranger in `src/core/arrange.ts` owns all note math, so a bad
// model response can shift a part by an octave but can never invent pitches.
//
// Deploy with JWT verification off so transcription works without sign-in:
//   supabase functions deploy arrange-score --no-verify-jwt
//   supabase secrets set ANTHROPIC_API_KEY=sk-ant-...

import Anthropic from "@anthropic-ai/sdk";

const CORS_HEADERS = {
	"Access-Control-Allow-Origin": "*",
	"Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
	"Access-Control-Allow-Methods": "POST, OPTIONS",
};

const INSTRUMENT_IDS = [
	"guitar",
	"bass",
	"piano",
	"violin",
	"flute",
	"drums",
] as const;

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
};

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

interface RequestBody {
	analysis: {
		tempo: number;
		keyFifths: number;
		noteCount: number;
		lowMidi: number;
		highMidi: number;
		polyphony: number;
		pitchClasses: number[];
		durationSec: number;
	};
	instrumentIds: string[];
	/** [beat offset, midi] pairs, already downsampled by the client. */
	sample: [number, number][];
	filename?: string;
}

Deno.serve(async (req: Request) => {
	if (req.method === "OPTIONS") {
		return new Response("ok", { headers: CORS_HEADERS });
	}
	if (req.method !== "POST") {
		return json({ error: "Use POST" }, 405);
	}

	const apiKey = Deno.env.get("ANTHROPIC_API_KEY");
	if (!apiKey) {
		return json({ error: "ANTHROPIC_API_KEY is not configured" }, 503);
	}

	let body: RequestBody;
	try {
		body = await req.json();
	} catch {
		return json({ error: "Invalid JSON body" }, 400);
	}

	const instrumentIds = (body.instrumentIds ?? []).filter((id) =>
		(INSTRUMENT_IDS as readonly string[]).includes(id),
	);
	if (instrumentIds.length === 0) {
		return json({ error: "No supported instruments requested" }, 400);
	}
	if (!body.analysis || !Array.isArray(body.analysis.pitchClasses)) {
		return json({ error: "Missing analysis" }, 400);
	}

	const client = new Anthropic({ apiKey });

	try {
		const response = await client.messages.create({
			model: "claude-opus-5",
			max_tokens: 8000,
			system: SYSTEM_PROMPT,
			output_config: {
				effort: "low",
				format: { type: "json_schema", schema: SCHEMA },
			},
			messages: [
				{ role: "user", content: buildPrompt(body, instrumentIds) },
			],
		});

		if (response.stop_reason === "refusal") {
			return json({ error: "The request was declined" }, 422);
		}

		const text = response.content.find((block) => block.type === "text");
		if (!text || text.type !== "text") {
			return json({ error: "Empty response" }, 502);
		}

		return json(JSON.parse(text.text), 200);
	} catch (error) {
		const message = error instanceof Error ? error.message : "Unknown error";
		return json({ error: message }, 502);
	}
});

function buildPrompt(body: RequestBody, instrumentIds: string[]): string {
	const a = body.analysis;
	const noteNames = [
		"C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B",
	];
	const histogram = a.pitchClasses
		.map((weight, pc) => `${noteNames[pc]}=${weight.toFixed(2)}`)
		.join(" ");

	const sample = (body.sample ?? [])
		.map(([beat, midi]) => `${beat.toFixed(2)}:${midi}`)
		.join(" ");

	return [
		body.filename ? `Source file: ${body.filename}` : null,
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
		sample || "(none)",
	]
		.filter((line) => line !== null)
		.join("\n");
}

function json(payload: unknown, status: number): Response {
	return new Response(JSON.stringify(payload), {
		status,
		headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
	});
}
