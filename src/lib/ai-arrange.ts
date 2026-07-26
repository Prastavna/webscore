// Client for the `arrange-score` Edge Function.
//
// The AI pass is strictly optional: if the function is not deployed, has no API
// key, or returns something unusable, `requestArrangement` resolves to null and
// the caller falls back to the deterministic analysis. Transcription never
// depends on it.

import type { Analysis, PartSpec } from "@/core/arrange";
import type { RawNote } from "@/core/transcribe";
import { supabase } from "@/lib/supabase";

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

export interface ArrangementRequest {
	analysis: Analysis;
	notes: RawNote[];
	instrumentIds: string[];
	filename?: string;
}

export async function requestArrangement(
	request: ArrangementRequest,
): Promise<Arrangement | null> {
	const { analysis, notes, instrumentIds, filename } = request;

	try {
		const { data, error } = await supabase.functions.invoke("arrange-score", {
			body: {
				analysis: {
					tempo: analysis.tempo,
					keyFifths: analysis.keyFifths,
					noteCount: analysis.noteCount,
					lowMidi: analysis.lowMidi,
					highMidi: analysis.highMidi,
					polyphony: analysis.polyphony,
					pitchClasses: analysis.pitchClasses,
					durationSec: analysis.durationSec,
				},
				instrumentIds,
				sample: sampleNotes(notes, analysis),
				filename,
			},
		});

		if (error || !data) return null;
		return normalize(data, instrumentIds);
	} catch {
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
