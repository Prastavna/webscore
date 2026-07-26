// Raw transcribed notes -> a `Score`.
//
// Everything here is deterministic: tempo/key estimation, quantization, and the
// note math that routes pitches onto the chosen instruments. The optional AI
// pass (see `src/lib/ai-arrange.ts`) only produces the *inputs* to this module
// — tempo, key, time signature, and per-part specs — it never emits notes.
//
// Two constraints from `model.ts` shape the output:
//   * A part is a FLAT event list with no absolute start ticks, so two notes
//     cannot overlap independently — simultaneous pitches become one chord.
//   * There are no ties, so a span that no single legal duration covers is
//     written as the largest duration that fits plus rests. That keeps every
//     later note in the part on the beat instead of drifting.

import { getInstrument } from "./instruments";
import {
	DURATION_TICKS,
	type Duration,
	PPQ,
	type Part,
	type Score,
	type ScoreEvent,
	type TimeSignature,
	measureTicks,
	newId,
} from "./model";
import { findStringFret } from "./pitch";
import type { RawNote } from "./transcribe";

/** Straight-note grids only — the model has no tuplet support. */
export type Grid = 8 | 16 | 32;

export interface PartSpec {
	instrumentId: string;
	/** Defaults to the instrument's own name. */
	name?: string;
	/** Extra octaves applied before folding into range. */
	octaveShift?: number;
	/** Overrides the instrument's own playable range. */
	range?: [number, number];
}

export interface ArrangeOptions {
	parts: PartSpec[];
	tempo: number;
	timeSig: TimeSignature;
	keyFifths: number;
	grid: Grid;
	/** Seconds from the start of the file to the first beat. */
	beatOffsetSec: number;
	title: string;
	composer?: string;
}

// ---------------------------------------------------------------- analysis --

export interface Analysis {
	tempo: number;
	beatOffsetSec: number;
	keyFifths: number;
	noteCount: number;
	lowMidi: number;
	highMidi: number;
	/** Mean simultaneous notes — ~1 means monophonic, >2 means chordal. */
	polyphony: number;
	/** Duration-weighted pitch-class weights, normalised to 0..1. */
	pitchClasses: number[];
	durationSec: number;
}

const EMPTY_ANALYSIS: Analysis = {
	tempo: 120,
	beatOffsetSec: 0,
	keyFifths: 0,
	noteCount: 0,
	lowMidi: 60,
	highMidi: 60,
	polyphony: 1,
	pitchClasses: new Array(12).fill(0),
	durationSec: 0,
};

export function analyze(notes: RawNote[]): Analysis {
	if (notes.length === 0) return { ...EMPTY_ANALYSIS };

	const { bpm, beatOffsetSec } = detectTempo(notes);
	const pitchClasses = pitchClassWeights(notes);
	const durationSec = Math.max(...notes.map((n) => n.endSec));

	// Mean polyphony: total sounding time divided by wall-clock coverage.
	const sounding = notes.reduce((sum, n) => sum + (n.endSec - n.startSec), 0);
	const covered = coveredSeconds(notes);

	return {
		tempo: bpm,
		beatOffsetSec,
		keyFifths: detectKeyFifths(pitchClasses),
		noteCount: notes.length,
		lowMidi: Math.min(...notes.map((n) => n.midi)),
		highMidi: Math.max(...notes.map((n) => n.midi)),
		polyphony: covered > 0 ? sounding / covered : 1,
		pitchClasses,
		durationSec,
	};
}

/** Total wall-clock seconds during which at least one note sounds. */
function coveredSeconds(notes: RawNote[]): number {
	const spans = notes
		.map((n) => [n.startSec, n.endSec] as const)
		.sort((a, b) => a[0] - b[0]);
	let total = 0;
	let [, end] = spans[0];
	let start = spans[0][0];
	for (const [s, e] of spans.slice(1)) {
		if (s > end) {
			total += end - start;
			start = s;
			end = e;
		} else if (e > end) {
			end = e;
		}
	}
	return total + (end - start);
}

// ------------------------------------------------------------------ tempo --

const ENVELOPE_RESOLUTION = 0.01; // 10 ms
const MIN_BPM = 50;
const MAX_BPM = 210;

/**
 * Autocorrelate an onset-strength envelope to find the beat period, then pick
 * the phase whose beat grid captures the most onset energy.
 */
function detectTempo(notes: RawNote[]): { bpm: number; beatOffsetSec: number } {
	const span = Math.max(...notes.map((n) => n.startSec));
	if (span <= 0 || notes.length < 4) return { bpm: 120, beatOffsetSec: 0 };

	const size = Math.ceil(span / ENVELOPE_RESOLUTION) + 1;
	const envelope = new Float64Array(size);
	for (const note of notes) {
		const i = Math.round(note.startSec / ENVELOPE_RESOLUTION);
		// Smear slightly so near-simultaneous onsets reinforce each other.
		for (let d = -2; d <= 2; d++) {
			const j = i + d;
			if (j >= 0 && j < size) {
				envelope[j] += note.amplitude * (1 - Math.abs(d) / 3);
			}
		}
	}

	const minLag = Math.round(60 / MAX_BPM / ENVELOPE_RESOLUTION);
	const maxLag = Math.min(
		Math.round(60 / MIN_BPM / ENVELOPE_RESOLUTION),
		size - 1,
	);

	let bestLag = 0;
	let bestScore = -1;
	for (let lag = minLag; lag <= maxLag; lag++) {
		let score = 0;
		for (let i = 0; i + lag < size; i++)
			score += envelope[i] * envelope[i + lag];
		// Normalise by overlap so long lags are not penalised for less overlap.
		score /= size - lag;
		if (score > bestScore) {
			bestScore = score;
			bestLag = lag;
		}
	}
	if (bestLag === 0) return { bpm: 120, beatOffsetSec: 0 };

	let bpm = 60 / (bestLag * ENVELOPE_RESOLUTION);
	// Autocorrelation is octave-ambiguous; pull into a musically usual range.
	while (bpm < 70) bpm *= 2;
	while (bpm > 180) bpm /= 2;
	bpm = Math.round(bpm);

	return { bpm, beatOffsetSec: detectBeatOffset(notes, 60 / bpm) };
}

/**
 * Re-derive the beat phase for a tempo other than the detected one — the offset
 * from `analyze` is only valid for the tempo it was measured at.
 */
export function beatOffsetFor(notes: RawNote[], tempo: number): number {
	if (notes.length === 0 || tempo <= 0) return 0;
	return detectBeatOffset(notes, 60 / tempo);
}

/** Phase of the beat grid: whichever offset the onsets cluster around. */
function detectBeatOffset(notes: RawNote[], period: number): number {
	const STEPS = 48;
	let best = 0;
	let bestScore = -1;
	for (let s = 0; s < STEPS; s++) {
		const phase = (s / STEPS) * period;
		let score = 0;
		for (const note of notes) {
			const beats = (note.startSec - phase) / period;
			const deviation = Math.abs(beats - Math.round(beats));
			score += note.amplitude * Math.max(0, 1 - deviation * 4);
		}
		if (score > bestScore) {
			bestScore = score;
			best = phase;
		}
	}
	return best;
}

// -------------------------------------------------------------------- key --

// Krumhansl–Schmuckler key profiles.
const MAJOR_PROFILE = [
	6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88,
];
const MINOR_PROFILE = [
	6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17,
];

/** Fifths for each major tonic, choosing the simpler enharmonic spelling. */
const MAJOR_FIFTHS = [0, -5, 2, -3, 4, -1, 6, 1, -4, 3, -2, 5];

function pitchClassWeights(notes: RawNote[]): number[] {
	const weights = new Array(12).fill(0);
	for (const note of notes) {
		weights[note.midi % 12] += Math.max(0.05, note.endSec - note.startSec);
	}
	const max = Math.max(...weights);
	return max > 0 ? weights.map((w) => w / max) : weights;
}

/**
 * Best-correlating key. A minor winner maps to its relative major's signature,
 * which is what a key signature actually encodes.
 */
export function detectKeyFifths(pitchClasses: number[]): number {
	let bestTonic = 0;
	let bestMinor = false;
	let bestScore = Number.NEGATIVE_INFINITY;

	for (let tonic = 0; tonic < 12; tonic++) {
		for (const minor of [false, true]) {
			const profile = minor ? MINOR_PROFILE : MAJOR_PROFILE;
			let score = 0;
			for (let pc = 0; pc < 12; pc++) {
				score += pitchClasses[(tonic + pc) % 12] * profile[pc];
			}
			if (score > bestScore) {
				bestScore = score;
				bestTonic = tonic;
				bestMinor = minor;
			}
		}
	}

	// Relative major of a minor tonic is three semitones up.
	const majorTonic = bestMinor ? (bestTonic + 3) % 12 : bestTonic;
	// The editor's key selector only spans -4..4, so clamp rather than emit a
	// signature it cannot render.
	return Math.max(-4, Math.min(4, MAJOR_FIFTHS[majorTonic]));
}

// ----------------------------------------------------------- duration math --

/** Every legal (duration, dotted) pair, longest first. */
const LEGAL_DURATIONS: {
	duration: Duration;
	dotted: boolean;
	ticks: number;
}[] = (["w", "h", "q", "8", "16", "32"] as Duration[])
	.flatMap((duration) => [
		{ duration, dotted: true, ticks: DURATION_TICKS[duration] * 1.5 },
		{ duration, dotted: false, ticks: DURATION_TICKS[duration] },
	])
	.sort((a, b) => b.ticks - a.ticks);

const SHORTEST_TICKS = LEGAL_DURATIONS[LEGAL_DURATIONS.length - 1].ticks;

/** Greedily cover `ticks` with legal durations, longest first. */
function decompose(ticks: number): { duration: Duration; dotted: boolean }[] {
	const parts: { duration: Duration; dotted: boolean }[] = [];
	let left = ticks;
	while (left >= SHORTEST_TICKS) {
		const fit = LEGAL_DURATIONS.find((d) => d.ticks <= left);
		if (!fit) break;
		parts.push({ duration: fit.duration, dotted: fit.dotted });
		left -= fit.ticks;
	}
	return parts;
}

// -------------------------------------------------------------- arranging --

interface QuantizedNote {
	startTick: number;
	endTick: number;
	midi: number;
	amplitude: number;
}

function gridTicks(grid: Grid): number {
	return (PPQ * 4) / grid;
}

function quantize(
	notes: RawNote[],
	tempo: number,
	beatOffsetSec: number,
	grid: Grid,
): QuantizedNote[] {
	const step = gridTicks(grid);
	const ticksPerSecond = (tempo / 60) * PPQ;
	const snap = (sec: number) =>
		Math.round(((sec - beatOffsetSec) * ticksPerSecond) / step) * step;

	return notes
		.map((note) => {
			const startTick = Math.max(0, snap(note.startSec));
			const endTick = Math.max(startTick + step, snap(note.endSec));
			return { startTick, endTick, midi: note.midi, amplitude: note.amplitude };
		})
		.sort((a, b) => a.startTick - b.startTick || b.midi - a.midi);
}

function resolvedRange(spec: PartSpec): [number, number] {
	return spec.range ?? getInstrument(spec.instrumentId).range;
}

/** Shift by octaves until the pitch sits inside `[low, high]`. */
function foldIntoRange(midi: number, [low, high]: [number, number]): number {
	let value = midi;
	while (value < low) value += 12;
	while (value > high) value -= 12;
	// A range narrower than an octave can leave `value` below `low` again.
	return Math.max(low, Math.min(high, value));
}

/**
 * Route each chord's notes onto the requested parts: the top note carries the
 * melody, the bottom note the bass line, and inner voices land wherever they
 * fit without an octave displacement.
 */
function assignToParts(
	chord: QuantizedNote[],
	ranges: [number, number][],
): number[][] {
	const buckets: number[][] = ranges.map(() => []);
	if (ranges.length === 1) {
		buckets[0].push(...chord.map((_, i) => i));
		return buckets;
	}

	// Parts ordered high to low by range centre: index 0 is the lead.
	const byPitch = ranges
		.map((range, index) => ({ index, centre: (range[0] + range[1]) / 2 }))
		.sort((a, b) => b.centre - a.centre)
		.map((entry) => entry.index);

	const lead = byPitch[0];
	const bass = byPitch[byPitch.length - 1];
	const taken = new Set<number>();

	// `chord` is already sorted high to low.
	buckets[lead].push(0);
	taken.add(0);
	if (chord.length > 1) {
		const lowest = chord.length - 1;
		buckets[bass].push(lowest);
		taken.add(lowest);
	}

	for (let i = 0; i < chord.length; i++) {
		if (taken.has(i)) continue;
		let best = lead;
		let bestCost = Number.POSITIVE_INFINITY;
		for (let p = 0; p < ranges.length; p++) {
			const [low, high] = ranges[p];
			const midi = chord[i].midi;
			// Prefer a part that needs no transposition, then the nearest centre.
			const outside = midi < low ? low - midi : midi > high ? midi - high : 0;
			const cost = outside * 10 + Math.abs(midi - (low + high) / 2);
			if (cost < bestCost) {
				bestCost = cost;
				best = p;
			}
		}
		buckets[best].push(i);
	}

	return buckets;
}

/** Build one part's flat event list from its assigned chords. */
function buildEvents(
	chords: { startTick: number; notes: QuantizedNote[] }[],
	spec: PartSpec,
	grid: Grid,
	startOffset: number,
): ScoreEvent[] {
	const instrument = getInstrument(spec.instrumentId);
	const range = resolvedRange(spec);
	const shift = (spec.octaveShift ?? 0) * 12;
	const step = gridTicks(grid);
	const events: ScoreEvent[] = [];

	const rest = (ticks: number) => {
		for (const { duration, dotted } of decompose(ticks)) {
			events.push({ id: newId(), duration, dotted, rest: true, notes: [] });
		}
	};

	let cursor = 0;
	for (let i = 0; i < chords.length; i++) {
		const chord = chords[i];
		const start = chord.startTick - startOffset;
		if (start < cursor) continue; // Collapsed into the previous event.
		if (start > cursor) rest(start - cursor);

		const nextStart =
			i + 1 < chords.length
				? chords[i + 1].startTick - startOffset
				: Number.POSITIVE_INFINITY;
		const sounded =
			Math.max(...chord.notes.map((n) => n.endTick)) - chord.startTick;
		const available = Math.min(nextStart - start, sounded);
		const held = Math.max(step, available);

		// No ties in the model: the note takes the longest duration that fits and
		// the leftover becomes rests, so the next note still lands on its beat.
		const [head] = decompose(held);
		if (!head) continue;
		const headTicks = DURATION_TICKS[head.duration] * (head.dotted ? 1.5 : 1);

		const used: number[] = [];
		const notes = chord.notes
			.map((n) => foldIntoRange(n.midi + shift, range))
			.filter((midi, index, all) => all.indexOf(midi) === index)
			.map((midi) => {
				if (!instrument.strings) return { midi };
				const position = findStringFret(midi, instrument.strings, used);
				if (!position) return { midi };
				used.push(position.string);
				return { midi, string: position.string, fret: position.fret };
			});

		events.push({
			id: newId(),
			duration: head.duration,
			dotted: head.dotted,
			rest: false,
			notes,
		});
		cursor = start + headTicks;

		const gap = Math.min(nextStart, start + Math.max(held, headTicks)) - cursor;
		if (gap > 0) {
			rest(gap);
			cursor += gap;
		}
	}

	return events;
}

/** Turn transcribed notes into a playable, renderable `Score`. */
export function arrange(notes: RawNote[], options: ArrangeOptions): Score {
	const specs: PartSpec[] = options.parts.length
		? options.parts
		: [{ instrumentId: "piano" }];

	const score: Score = {
		title: options.title,
		composer: options.composer ?? "",
		tempo: options.tempo,
		timeSig: options.timeSig,
		keyFifths: options.keyFifths,
		parts: [],
	};

	const quantized = quantize(
		notes,
		options.tempo,
		options.beatOffsetSec,
		options.grid,
	);

	// Drop whole bars of leading silence rather than opening with empty measures.
	const bar = measureTicks(options.timeSig);
	const startOffset =
		quantized.length > 0 ? Math.floor(quantized[0].startTick / bar) * bar : 0;

	// Simultaneous notes have to become chords — a part cannot hold two
	// independent voices.
	const chordMap = new Map<number, QuantizedNote[]>();
	for (const note of quantized) {
		const existing = chordMap.get(note.startTick);
		if (existing) existing.push(note);
		else chordMap.set(note.startTick, [note]);
	}
	const chords = [...chordMap.entries()]
		.sort((a, b) => a[0] - b[0])
		.map(([startTick, group]) => ({
			startTick,
			notes: group.sort((a, b) => b.midi - a.midi),
		}));

	const ranges = specs.map(resolvedRange);
	const perPart: { startTick: number; notes: QuantizedNote[] }[][] = specs.map(
		() => [],
	);

	for (const chord of chords) {
		const buckets = assignToParts(chord.notes, ranges);
		buckets.forEach((indices, partIndex) => {
			if (indices.length === 0) return;
			perPart[partIndex].push({
				startTick: chord.startTick,
				notes: indices.map((i) => chord.notes[i]),
			});
		});
	}

	score.parts = specs.map<Part>((spec, index) => ({
		id: newId(),
		instrumentId: spec.instrumentId,
		name: spec.name ?? getInstrument(spec.instrumentId).name,
		events: buildEvents(perPart[index], spec, options.grid, startOffset),
	}));

	return score;
}
