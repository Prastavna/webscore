// Detected audio -> `Score`, using the user's own API key.
//
// The model never hears the audio: WebScore sends detector output as text.
// What it receives is the *output* of the browser-side detectors — Basic Pitch
// notes and drum onsets, quantized onto a beat grid — and its job is to turn
// that noisy material into clean notation.
//
// That is the difference from `src/lib/ai-arrange.ts`, which only picks key,
// tempo, part roles and octaves while `arrange.ts` writes the notes literally.
// Here the model rewrites the notes, which is what fixes the artefacts a
// detector leaves behind: doubled onsets, half-step wobble, sixteenth-note noise
// on a held chord. The tick math is still not the model's job —
// `src/core/ai-notation.ts` owns that, exactly as on the compose path.
//
// A recording longer than one response can hold is transcribed in SEGMENTS:
// independent requests over consecutive bar ranges, sharing a pinned tempo,
// key and time signature so the results concatenate exactly. Each segment's
// parts are trimmed or rest-padded to its precise bar count before stitching,
// so a segment the model miscounted cannot knock the rest off the grid.

import type { Analysis } from "@/core/arrange";
import { decompose } from "@/core/arrange";
import type { DrumHit } from "@/core/drums";
import { getInstrument } from "@/core/instruments";
import { stavesForInstrument } from "@/core/migrate";
import {
	type Part,
	type ScoreEvent,
	type TimeSignature,
	eventTicks,
	measureTicks,
	newId,
	partEvents,
} from "@/core/model";
import { midiToName } from "@/core/pitch";
import type { RawNote } from "@/core/transcribe";
import type { AiProviderConfig } from "@/lib/ai-provider";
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
	/** Provider, model, endpoint and key selected in the AI settings. */
	config: AiProviderConfig;
	/** Fires as segments complete, for a progress bar: (done, total). */
	onProgress?: (done: number, total: number) => void;
	signal?: AbortSignal;
}

/** Bars a single response can reliably hold before `max_tokens` truncates it. */
const SINGLE_REQUEST_MAX_BARS = 48;

/** Segment size for longer recordings — see {@link segmentsFor}. */
export const SEGMENT_BARS = 32;

/** How many segment requests run at once. Modest, to respect API rate limits. */
const SEGMENT_CONCURRENCY = 2;

/**
 * Sanity ceiling on an auto-computed length: a 10-minute recording (the upload
 * limit) at 220 BPM. Anything longer is a bad tempo estimate, not real music.
 */
export const MAX_AUTO_BARS = 560;

/** Bars of 4/4 needed to cover a recording at a given tempo. */
export function barsForRecording(durationSec: number, tempo: number): number {
	if (durationSec <= 0 || tempo <= 0) return 8;
	const beats = durationSec / (60 / tempo);
	return Math.max(1, Math.min(MAX_AUTO_BARS, Math.ceil(beats / 4)));
}

/** How many requests {@link aiTranscribe} will make for a given length. */
export function segmentCount(maxBars: number): number {
	return segmentsFor(maxBars).length;
}

interface Segment {
	/** 0-based bar this segment starts at. */
	startBar: number;
	bars: number;
	index: number;
	count: number;
}

/**
 * Short recordings go out as one request (one request also keeps the model
 * free to pick a time signature). Longer ones are split evenly into segments
 * of about {@link SEGMENT_BARS} bars each.
 */
function segmentsFor(maxBars: number): Segment[] {
	if (maxBars <= SINGLE_REQUEST_MAX_BARS) {
		return [{ startBar: 0, bars: maxBars, index: 0, count: 1 }];
	}
	const count = Math.ceil(maxBars / SEGMENT_BARS);
	const size = Math.ceil(maxBars / count);
	const segments: Segment[] = [];
	for (let startBar = 0; startBar < maxBars; startBar += size) {
		segments.push({
			startBar,
			bars: Math.min(size, maxBars - startBar),
			index: segments.length,
			count,
		});
	}
	return segments;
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

/**
 * Quantize detected notes onto the beat grid, window them to the segment
 * (beats re-zeroed to its start), and bound the prompt size.
 */
function placeNotes(
	request: AiTranscribeRequest,
	startBeat: number,
	endBeat: number,
): Placed[] {
	const { analysis, notes, tempo } = request;
	const secondsPerBeat = 60 / tempo;
	const step = quantizeStep(request.grid);

	const placed: Placed[] = [];
	for (const note of notes) {
		const beat = round(
			(note.startSec - analysis.beatOffsetSec) / secondsPerBeat,
			step,
		);
		if (beat < startBeat || beat >= endBeat) continue;
		const held = Math.max(
			step,
			round((note.endSec - note.startSec) / secondsPerBeat, step),
		);
		placed.push({
			beat: beat - startBeat,
			midi: note.midi,
			held,
			amplitude: note.amplitude,
		});
	}

	// Collapse notes the grid has made identical.
	const unique = new Map<string, Placed>();
	for (const note of placed) {
		const key = `${note.beat}:${note.midi}`;
		const existing = unique.get(key);
		if (!existing || note.held > existing.held) unique.set(key, note);
	}

	let result = [...unique.values()];
	const budget = noteBudget((endBeat - startBeat) / 4);
	if (result.length > budget) {
		// Keep the most confident — a truncation in time would lose the ending,
		// whereas the quietest detections are mostly artefacts anyway.
		result = result.sort((a, b) => b.amplitude - a.amplitude).slice(0, budget);
	}
	return result.sort((a, b) => a.beat - b.beat || b.midi - a.midi);
}

function placeDrums(
	request: AiTranscribeRequest,
	startBeat: number,
	endBeat: number,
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
		if (beat < startBeat || beat >= endBeat) continue;
		const key = `${beat}:${hit.drum}`;
		if (seen.has(key)) continue;
		seen.add(key);
		placed.push({
			beat: beat - startBeat,
			drum: hit.drum,
			strength: hit.strength,
		});
	}

	const budget = drumBudget((endBeat - startBeat) / 4);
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

function buildUserPrompt(
	request: AiTranscribeRequest,
	segment: Segment,
	keyFifths: number,
): string {
	const { analysis } = request;
	const startBeat = segment.startBar * 4;
	const endBeat = (segment.startBar + segment.bars) * 4;
	const notes = placeNotes(request, startBeat, endBeat);
	const drums = placeDrums(request, startBeat, endBeat);
	const segmented = segment.count > 1;

	const detectedBeats = analysis.durationSec / (60 / request.tempo);
	const truncated = !segmented && detectedBeats > endBeat;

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
		`Detected key signature (fifths): ${keyFifths}`,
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
		segmented
			? [
					`This recording is transcribed in ${segment.count} independent segments that are joined afterwards, and this request is segment ${segment.index + 1}: bars ${segment.startBar + 1} to ${segment.startBar + segment.bars} of the whole. Beat 0 below is the start of bar ${segment.startBar + 1} of the recording — write it as bar 1 of your notation.`,
					`So that the segments line up when joined, these are fixed for every segment — return exactly these values: time signature 4/4, tempo ${request.tempo}, keyFifths ${keyFifths}.`,
					`Write exactly ${segment.bars} bars of 4/4 for exactly these instruments, in this order: ${instruments}. Where the detection is empty, write rests.`,
					segment.index > 0
						? "The music continues from the previous segment: begin mid-flow, exactly where the detection starts."
						: null,
					segment.index < segment.count - 1
						? "The music continues into the next segment: do not write an ending or final cadence, and do not stop early."
						: "This is the final segment, running to the recording's end.",
				]
					.filter((line) => line !== null)
					.join("\n")
			: `Write exactly ${segment.bars} bars of 4/4 — or the equivalent span in whatever time signature you choose — for exactly these instruments, in this order: ${instruments}.`,
		truncated
			? `The recording is longer than that, so only its first ${segment.bars} bars are listed below. Transcribe that opening section.`
			: null,
		!segmented && !truncated
			? "That covers the whole recording. The material below runs to its end, and your notation must too: do not stop early, and do not summarise a repeated passage as fewer bars than it occupies. Where the detection is empty, write rests."
			: null,
		"",
		FIDELITY_GUIDANCE[request.fidelity],
		"",
		notes.length > 0
			? `Pitched notes, as beat:pitch:held-in-beats, grouped ${BEATS_PER_LINE} beats to a line:\n${timeline(
					notes,
					(n) =>
						`${n.beat.toFixed(2)}:${midiToName(n.midi)}:${n.held.toFixed(2)}`,
				)}`
			: "No pitched notes were detected in this span.",
		"",
		drums.length > 0
			? `Drum hits, as beat:voice:\n${timeline(drums, (d) => `${d.beat.toFixed(2)}:${d.drum}`)}`
			: request.instrumentIds.some(
						(id) => getInstrument(id).playback === "drums",
				  )
				? "No drum hits were detected in this span."
				: null,
	];

	return lines.filter((line) => line !== null).join("\n");
}

/** Run `fn` over every item with at most `limit` in flight. Fails fast. */
async function mapWithLimit<T, R>(
	items: T[],
	limit: number,
	fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
	const results: R[] = new Array(items.length);
	// Boxed: assignments happen inside the worker closures, which TypeScript's
	// narrowing does not track on a plain local.
	const state = { cursor: 0, failure: null as { error: unknown } | null };
	const workers = Array.from(
		{ length: Math.max(1, Math.min(limit, items.length)) },
		async () => {
			while (state.failure === null) {
				const index = state.cursor++;
				if (index >= items.length) return;
				try {
					results[index] = await fn(items[index], index);
				} catch (error) {
					state.failure ??= { error };
				}
			}
		},
	);
	await Promise.all(workers);
	if (state.failure) throw state.failure.error;
	return results;
}

/** Whole bars of rest, decomposed so each bar renders as its own measure. */
function restBars(ticks: number, barTicks: number): ScoreEvent[] {
	const events: ScoreEvent[] = [];
	let remaining = ticks;
	while (remaining > 0) {
		const span = Math.min(remaining, barTicks);
		for (const { duration, dotted } of decompose(span)) {
			events.push({ id: newId(), duration, dotted, rest: true, notes: [] });
		}
		remaining -= span;
	}
	return events;
}

/**
 * Force a part to exactly `targetTicks`: drop events past the boundary,
 * shorten one that straddles it, pad a shortfall with rests. Returns how many
 * ticks the model actually wrote, so the caller can warn about a big gap.
 */
function fitToTicks(
	events: ScoreEvent[],
	targetTicks: number,
	barTicks: number,
): { events: ScoreEvent[]; writtenTicks: number } {
	const writtenTicks = events.reduce((sum, e) => sum + eventTicks(e), 0);
	const fitted: ScoreEvent[] = [];
	let filled = 0;

	for (const event of events) {
		const remaining = targetTicks - filled;
		if (remaining <= 0) break;
		const ticks = eventTicks(event);
		if (ticks <= remaining) {
			fitted.push(event);
			filled += ticks;
			continue;
		}
		const [head] = decompose(remaining);
		if (head) {
			fitted.push({ ...event, duration: head.duration, dotted: head.dotted });
			filled += eventTicks({ ...event, ...head });
		}
		break;
	}

	if (filled < targetTicks) {
		fitted.push(...restBars(targetTicks - filled, barTicks));
	}
	return { events: fitted, writtenTicks };
}

/** Cap on stitched warnings — ten segments of nitpicks is not readable. */
const MAX_STITCHED_WARNINGS = 14;

/** Join per-segment results into one score on the pinned grid. */
function stitchSegments(
	request: AiTranscribeRequest,
	segments: Segment[],
	results: ScoreResult[],
	timeSig: TimeSignature,
	keyFifths: number,
): ScoreResult {
	const barTicks = measureTicks(timeSig);
	const warnings: string[] = [];
	let dropped = 0;
	const warn = (message: string) => {
		if (warnings.length < MAX_STITCHED_WARNINGS) warnings.push(message);
		else dropped++;
	};

	const parts: Part[] = request.instrumentIds.map((instrumentId) => ({
		id: newId(),
		instrumentId,
		name:
			results[0].score.parts.find((p) => p.instrumentId === instrumentId)
				?.name ?? getInstrument(instrumentId).name,
		staves: stavesForInstrument(instrumentId),
	}));

	segments.forEach((segment, i) => {
		const result = results[i];
		const targetTicks = segment.bars * barTicks;
		const label = `Bars ${segment.startBar + 1}–${segment.startBar + segment.bars}`;

		for (const w of result.warnings) warn(`${label}: ${w}`);

		// Match response parts to requested instruments in order, consuming each
		// at most once — two parts on the same instrument must not merge.
		const consumed = new Set<number>();
		for (const part of parts) {
			const sourceIndex = result.score.parts.findIndex(
				(p, index) =>
					!consumed.has(index) && p.instrumentId === part.instrumentId,
			);
			if (sourceIndex < 0) {
				warn(`${label}: no ${part.name} part came back; filled with rests.`);
				part.staves[0].events.push(...restBars(targetTicks, barTicks));
				continue;
			}
			consumed.add(sourceIndex);
			const { events, writtenTicks } = fitToTicks(
				result.score.parts[sourceIndex].staves[0].events,
				targetTicks,
				barTicks,
			);
			if (writtenTicks < targetTicks * 0.9) {
				warn(
					`${label}: ${part.name} covered ${Math.round(writtenTicks / barTicks)} of ${segment.bars} bars; the rest is rests.`,
				);
			}
			part.staves[0].events.push(...events);
		}
	});

	if (dropped > 0) warn(`…and ${dropped} more notes from stitching.`);

	return {
		score: {
			title: results[0].score.title,
			composer: results[0].score.composer,
			tempo: request.tempo,
			timeSig,
			keyFifths,
			parts,
		},
		notes:
			`Transcribed in ${segments.length} segments. ${results[0].notes}`.trim(),
		warnings,
	};
}

/** The key signature the prompts pin, clamped to what the editor renders. */
function pinnedKeyFifths(analysis: Analysis): number {
	return Math.max(-4, Math.min(4, Math.round(analysis.keyFifths)));
}

/** Transcribe detected audio into a score. Throws user-facing text. */
export async function aiTranscribe(
	request: AiTranscribeRequest,
): Promise<ScoreResult> {
	if (request.notes.length === 0 && request.drumHits.length === 0) {
		throw new Error("Nothing was detected in the audio to transcribe.");
	}

	const segments = segmentsFor(request.maxBars);
	const keyFifths = pinnedKeyFifths(request.analysis);
	const timeSig: TimeSignature = { beats: 4, beatValue: 4 };

	// One controller for the batch: the user's Cancel aborts every request, and
	// one segment failing cancels the rest instead of letting them stream on.
	const controller = new AbortController();
	const abort = () => controller.abort();
	request.signal?.addEventListener("abort", abort, { once: true });
	if (request.signal?.aborted) controller.abort();

	let done = 0;
	request.onProgress?.(0, segments.length);

	try {
		const results = await mapWithLimit(
			segments,
			SEGMENT_CONCURRENCY,
			async (segment) => {
				const result = await requestScore({
					system: SYSTEM_PROMPT,
					user: buildUserPrompt(request, segment, keyFifths),
					config: request.config,
					instrumentIds: request.instrumentIds,
					// Room for the notation itself on top of thinking.
					maxTokens: Math.min(64000, 16000 + segment.bars * 500),
					forceTimeSig: segments.length > 1 ? timeSig : undefined,
					signal: controller.signal,
				}).catch((error) => {
					controller.abort();
					throw error;
				});
				done++;
				request.onProgress?.(done, segments.length);
				return result;
			},
		);

		if (segments.length > 1) {
			return stitchSegments(request, segments, results, timeSig, keyFifths);
		}

		const result = results[0];
		// The bar count is the one thing the parser cannot enforce: a part that
		// simply stops early is well-formed, it is just short. Say so rather than
		// letting a half-length score look like the whole recording.
		const bar = measureTicks(result.score.timeSig);
		const written = Math.max(
			0,
			...result.score.parts.map((part) =>
				Math.round(
					partEvents(part).reduce(
						(ticks, event) => ticks + eventTicks(event),
						0,
					) / bar,
				),
			),
		);
		const expected = Math.round(
			(request.maxBars * 4) /
				(result.score.timeSig.beats * (4 / result.score.timeSig.beatValue)),
		);

		if (written > 0 && written < expected * 0.9) {
			result.warnings.unshift(
				`The model wrote ${written} bar${written === 1 ? "" : "s"} where the recording needed about ${expected}. The score covers only the opening — try a shorter length, or a coarser grid.`,
			);
		}

		return result;
	} finally {
		request.signal?.removeEventListener("abort", abort);
	}
}
