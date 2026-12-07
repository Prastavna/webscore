// Text prompt -> `Score`, using the user's own API key.
//
// The model never emits notes or ticks: it writes the compact notation in
// `NOTATION_GUIDE` and `src/core/ai-notation.ts` does all the note math. See
// `ai-score.ts` for the request and parsing machinery shared with the
// audio-driven path.

import { getInstrument } from "@/core/instruments";
import type { AiProviderConfig } from "@/lib/ai-provider";
import { NOTATION_GUIDE, type ScoreResult, requestScore } from "@/lib/ai-score";

export type { ScoreResult } from "@/lib/ai-score";

export interface ComposeRequest {
	prompt: string;
	/** Empty lets the model choose the line-up itself. */
	instrumentIds: string[];
	bars: number;
	/** Provider, model, endpoint and key selected in the AI settings. */
	config: AiProviderConfig;
	signal?: AbortSignal;
}

const SYSTEM_PROMPT = `You are a composer writing directly into a notation editor. You return a short, complete, playable piece of music.

${NOTATION_GUIDE}

# Style

- Give the music real shape: a phrase that starts and resolves, not a scale or an arpeggio repeated until the bar count is met. Repetition with variation is good; literal repetition of every bar is not.
- Use rests. A part that plays continuously reads as noise.

Write music that answers the request, and do not explain the notation format back to the user.`;

function buildUserPrompt(request: ComposeRequest): string {
	const lines = [
		`Request: ${request.prompt.trim()}`,
		"",
		`Length: about ${request.bars} bars.`,
	];

	if (request.instrumentIds.length > 0) {
		const names = request.instrumentIds
			.map((id) => `${id} (${getInstrument(id).name})`)
			.join(", ");
		lines.push(
			`Instruments: write exactly one part for each of these, in this order: ${names}.`,
		);
	} else {
		lines.push(
			"Instruments: choose a line-up that suits the request, from the list above.",
		);
	}

	return lines.join("\n");
}

/** Compose a score. Throws with a message suitable for showing to the user. */
export async function compose(request: ComposeRequest): Promise<ScoreResult> {
	return requestScore({
		system: SYSTEM_PROMPT,
		user: buildUserPrompt(request),
		config: request.config,
		instrumentIds: request.instrumentIds,
		signal: request.signal,
	});
}
