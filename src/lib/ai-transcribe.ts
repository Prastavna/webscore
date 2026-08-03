// Detected audio -> `Score`, using the user's own API key.
//
// Claude never hears the audio: the Messages API has no audio content block.
// What it receives is the *output* of the browser-side detectors — Basic Pitch
// notes and drum onsets, quantized onto a beat grid — and its job is to turn
// that noisy material into clean notation.
//
// That is the difference from `supabase/functions/arrange-score`, which only
// picks key, tempo, part roles and octaves while `arrange.ts` writes the notes
// literally. Here the model rewrites the notes, which is what fixes the
// artefacts a detector leaves behind: doubled onsets, half-step wobble,
// sixteenth-note noise on a held chord. The tick math is still not the model's
// job — `src/core/ai-notation.ts` owns that, exactly as on the compose path.

import type { Analysis } from "@/core/arrange";
import type { DrumHit } from "@/core/drums";
import { getInstrument } from "@/core/instruments";
import { eventTicks, measureTicks } from "@/core/model";
import { midiToName } from "@/core/pitch";
import type { RawNote } from "@/core/transcribe";
import { NOTATION_GUIDE, type ScoreResult, requestScore } from "@/lib/ai-score";

export type Fidelity = "faithful" | "cleaned" | "arranged";

export interface AiTranscribeRequest {
	analysis: Analysis;
	notes: RawNote[];
	drumHits: DrumHit[];
	instrumentIds: string[];
	tempo: number;
	/** Grid the user picked, as a note value: 8, 16 or 32. */
	grid: number;
	/**
	 * How much of the recording to transcribe, in 4/4 bars. Pass the value from
	 * {@link barsForRecording} to cover the whole thing.
	 */
	maxBars: number;
	fidelity: Fidelity;
	filename?: string;
	apiKey: string;
	baseUrl: string;
	signal?: AbortSignal;
}

/**
 * Hard ceiling on an auto-computed length. A long recording would otherwise
 * produce more notation than `max_tokens` can hold, and the response would be
 * cut off mid-bar — a truncation the user can see coming is better than one
 * that arrives as a parse failure.
 */
export const MAX_AUTO_BARS = 96;

/** Bars of 4/4 needed to cover a recording at a given tempo. */
export function barsForRecording(durationSec: number, tempo: number): number {
	if (durationSec <= 0 || tempo <= 0) return 8;
	const beats = durationSec / (60 / tempo);
	return Math.max(1, Math.min(MAX_AUTO_BARS, Math.ceil(beats / 4)));
}

/**
 * Ceiling on how many detected notes are described, scaled to the length being
 * transcribed — a fixed cap starves a long recording of its later bars. A dense
 * mix can still exceed it, and past that point the prompt costs more than the
 * extra detail is worth, so the quietest are dropped.
 */
function noteBudget(bars: number): number {
	return Math.max(400, Math.min(2400, bars * 28));
}

function drumBudget(bars: number): number {
	return Math.max(200, Math.min(1600, bars * 20));
}

/** Beats per line in the timeline, purely so the shape is readable. */
const BEATS_PER_LINE = 4;

const FIDELITY_GUIDANCE: Record<Fidelity, string> = {
	faithful:
		"Follow the detected material closely. Keep the pitches and rhythms as they were detected, and change something only when it is clearly a detection error — a note a semitone off the surrounding harmony, an onset doubled a thirty-second apart, a pitch far outside the range of every other note. Do not add material that is not in the detection.",
	cleaned:
		"Treat the detection as an accurate but noisy record. Keep the melody, harmony and rhythm it describes, and clean it up: merge repeated onsets that are really one held note, quantize to a rhythm a musician would actually write, drop stray notes that belong to no line, and collapse dense simultaneous pitches into the chord they imply. The result should be recognisably the same music, but readable.",
	arranged:
		"Treat the detection as source material rather than a specification. Identify the melody, harmony and groove it describes, then write an idiomatic arrangement of that music for the requested instruments. You may simplify, re-voice chords, write a bass line that fits the harmony rather than the detected low notes, and regularise the rhythm. Stay in the same key, tempo and form.",
};

const SYSTEM_PROMPT = `You are transcribing a recording into notation.

You do not receive audio. You receive the output of two detectors that ran on it in the browser: a pitch-detection model, and an onset detector for percussion. Both are approximate. Your job is to turn their output into notation a musician would be happy to read.

${NOTATION_GUIDE}

# Reading the detection

- Times are in beats from the first downbeat, already quantized to the grid stated below. Beat 0 is the start of bar 1.
- A pitched note is written beat:pitch:held, where held is its length in beats.
- Notes at the same beat sounded together. In a part they must become a chord, and a part cannot carry two independent lines — assign material across the requested instruments so each part reads as one line.
- The detected tempo and key are good but not certain. Infer the time signature from where the accents fall; prefer 4/4 unless the spacing clearly says otherwise.
- The pitch model does not detect percussion, so the drum hits are listed separately and the pitch list says nothing about them.
- Expect artefacts: doubled onsets a fraction of a beat apart, brief notes a semitone off, octave errors on low notes, and thin high notes that are really overtones. Silence in the detection can mean silence, or a passage the model could not follow.

Do not describe the notation format back to the user. In "notes", say in one sentence what you did with the material.`;

function quantizeStep(grid: number): number {
	// A grid of 16 means sixteenth notes, which are a quarter of a beat.
	return 4 / grid;
}

function round(value: number, step: number): number {
	return Math.round(value / step) * step;
}

interface Placed {
	beat: number;
	midi: number;
	held: number;
	amplitude: number;
}

/** Quantize detected notes onto the beat grid and bound the prompt size. */
function placeNotes(request: AiTranscribeRequest, maxBeats: number): Placed[] {
	const { analysis, notes, tempo } = request;
	const secondsPerBeat = 60 / tempo;
	const step = quantizeStep(request.grid);

	const placed: Placed[] = [];
	for (const note of notes) {
		const beat = round(
			(note.startSec - analysis.beatOffsetSec) / secondsPerBeat,
			step,
		);
		if (beat < 0 || beat >= maxBeats) continue;
		const held = Math.max(
			step,
			round((note.endSec - note.startSec) / secondsPerBeat, step),
		);
		placed.push({ beat, midi: note.midi, held, amplitude: note.amplitude });
	}

	// Collapse notes the grid has made identical.
	const unique = new Map<string, Placed>();
	for (const note of placed) {
		const key = `${note.beat}:${note.midi}`;
		const existing = unique.get(key);
		if (!existing || note.held > existing.held) unique.set(key, note);
	}

	let result = [...unique.values()];
	const budget = noteBudget(request.maxBars);
	if (result.length > budget) {
		// Keep the most confident — a truncation in time would lose the ending,
		// whereas the quietest detections are mostly artefacts anyway.
		result = result.sort((a, b) => b.amplitude - a.amplitude).slice(0, budget);
	}
	return result.sort((a, b) => a.beat - b.beat || b.midi - a.midi);
}

function placeDrums(
	request: AiTranscribeRequest,
	maxBeats: number,
): { beat: number; drum: string }[] {
	const { analysis, drumHits, tempo } = request;
	const secondsPerBeat = 60 / tempo;
	const step = quantizeStep(request.grid);

	const seen = new Set<string>();
	const placed: { beat: number; drum: string; strength: number }[] = [];
	for (const hit of drumHits) {
		const beat = round(
			(hit.timeSec - analysis.beatOffsetSec) / secondsPerBeat,
			step,
		);
		if (beat < 0 || beat >= maxBeats) continue;
		const key = `${beat}:${hit.drum}`;
		if (seen.has(key)) continue;
		seen.add(key);
		placed.push({ beat, drum: hit.drum, strength: hit.strength });
	}

	const budget = drumBudget(request.maxBars);
	const bounded =
		placed.length > budget
			? placed.sort((a, b) => b.strength - a.strength).slice(0, budget)
			: placed;

	return bounded
		.sort((a, b) => a.beat - b.beat)
		.map(({ beat, drum }) => ({ beat, drum }));
}

/** Group a beat-stamped list into readable lines of `BEATS_PER_LINE` beats. */
function timeline<T extends { beat: number }>(
	entries: T[],
	format: (entry: T) => string,
): string {
	const lines: string[] = [];
	let line: string[] = [];
	let cursor = 0;

	for (const entry of entries) {
		while (entry.beat >= cursor + BEATS_PER_LINE) {
			if (line.length > 0) {
				lines.push(`  ${cursor.toFixed(0)}: ${line.join(" ")}`);
				line = [];
			}
			cursor += BEATS_PER_LINE;
		}
		line.push(format(entry));
	}
	if (line.length > 0) lines.push(`  ${cursor.toFixed(0)}: ${line.join(" ")}`);

	return lines.join("\n");
}

function buildUserPrompt(request: AiTranscribeRequest): string {
	const { analysis } = request;
	const maxBeats = request.maxBars * 4;
	const notes = placeNotes(request, maxBeats);
	const drums = placeDrums(request, maxBeats);

	const detectedBeats = analysis.durationSec / (60 / request.tempo);
	const truncated = detectedBeats > maxBeats;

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
	const histogram = analysis.pitchClasses
		.map((weight, pc) => `${noteNames[pc]}=${weight.toFixed(2)}`)
		.join(" ");

	const instruments = request.instrumentIds
		.map((id) => `${id} (${getInstrument(id).name})`)
		.join(", ");

	const lines = [
		request.filename ? `Source file: ${request.filename}` : null,
		`Detected tempo: ${request.tempo} BPM`,
		`Detected key signature (fifths): ${analysis.keyFifths}`,
		`Recording length: ${analysis.durationSec.toFixed(1)}s (about ${Math.round(detectedBeats)} beats)`,
		`Pitched notes detected: ${analysis.noteCount}`,
		analysis.noteCount > 0
			? `Pitch range: ${midiToName(analysis.lowMidi)} to ${midiToName(analysis.highMidi)}`
			: null,
		analysis.noteCount > 0
			? `Mean polyphony: ${analysis.polyphony.toFixed(2)} (1.0 = one note at a time)`
			: null,
		analysis.noteCount > 0 ? `Pitch-class weights: ${histogram}` : null,
		`Quantization grid: 1/${request.grid} notes`,
		"",
		`Write exactly ${request.maxBars} bars of 4/4 — or the equivalent span in whatever time signature you choose — for exactly these instruments, in this order: ${instruments}.`,
		truncated
			? `The recording is longer than that, so only its first ${request.maxBars} bars are listed below. Transcribe that opening section.`
			: "That covers the whole recording. The material below runs to its end, and your notation must too: do not stop early, and do not summarise a repeated passage as fewer bars than it occupies. Where the detection is empty, write rests.",
		"",
		FIDELITY_GUIDANCE[request.fidelity],
		"",
		notes.length > 0
			? `Pitched notes, as beat:pitch:held-in-beats, grouped ${BEATS_PER_LINE} beats to a line:\n${timeline(
					notes,
					(n) =>
						`${n.beat.toFixed(2)}:${midiToName(n.midi)}:${n.held.toFixed(2)}`,
				)}`
			: "No pitched notes were detected.",
		"",
		drums.length > 0
			? `Drum hits, as beat:voice:\n${timeline(drums, (d) => `${d.beat.toFixed(2)}:${d.drum}`)}`
			: request.instrumentIds.some(
						(id) => getInstrument(id).playback === "drums",
					)
				? "No drum hits were detected."
				: null,
	];

	return lines.filter((line) => line !== null).join("\n");
}

/** Transcribe detected audio into a score. Throws user-facing text. */
export async function aiTranscribe(
	request: AiTranscribeRequest,
): Promise<ScoreResult> {
	if (request.notes.length === 0 && request.drumHits.length === 0) {
		throw new Error("Nothing was detected in the audio to transcribe.");
	}

	const result = await requestScore({
		system: SYSTEM_PROMPT,
		user: buildUserPrompt(request),
		apiKey: request.apiKey,
		baseUrl: request.baseUrl,
		instrumentIds: request.instrumentIds,
		// Long recordings need room for the notation itself on top of thinking.
		maxTokens: Math.min(64000, 16000 + request.maxBars * 500),
		signal: request.signal,
	});

	// The bar count is the one thing the parser cannot enforce: a part that
	// simply stops early is well-formed, it is just short. Say so rather than
	// letting a half-length score look like the whole recording.
	const bar = measureTicks(result.score.timeSig);
	const written = Math.max(
		0,
		...result.score.parts.map((part) =>
			Math.round(
				part.events.reduce((ticks, event) => ticks + eventTicks(event), 0) /
					bar,
			),
		),
	);
	const expected = Math.round(
		(request.maxBars * 4) /
			(result.score.timeSig.beats * (4 / result.score.timeSig.beatValue)),
	);

	if (written > 0 && written < expected * 0.9) {
		result.warnings.unshift(
			`Claude wrote ${written} bar${written === 1 ? "" : "s"} where the recording needed about ${expected}. The score covers only the opening — try a shorter length, or a coarser grid.`,
		);
	}

	return result;
}
