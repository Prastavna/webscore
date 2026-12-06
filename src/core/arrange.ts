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

import type { DrumHit } from "./drums";
import { getDrum, getInstrument } from "./instruments";
import { stavesForInstrument } from "./migrate";
import {
	DURATION_TICKS,
	type DrumKey,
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

/** Quantization grids: divisions of a whole note. 12 is triplet eighths. */
export type Grid = 8 | 12 | 16 | 32;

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
	/** Percussion hits, routed to any drum-kit part (see `detectDrums`). */
	drumHits?: DrumHit[];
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

/**
 * Tempo comes from pitched onsets *and* drum hits — percussion carries the beat,
 * so including it sharpens the estimate and is the only source on a drums-only
 * track. Key and range come from pitched notes alone.
 */
export function analyze(notes: RawNote[], drumHits: DrumHit[] = []): Analysis {
	if (notes.length === 0 && drumHits.length === 0) return { ...EMPTY_ANALYSIS };

	const rhythmic = rhythmicOnsets(notes, drumHits);

	const { bpm, beatOffsetSec } = detectTempo(rhythmic);
	const durationSec = Math.max(...rhythmic.map((n) => n.endSec));

	if (notes.length === 0) {
		return {
			...EMPTY_ANALYSIS,
			tempo: bpm,
			beatOffsetSec,
			durationSec,
		};
	}

	const pitchClasses = pitchClassWeights(notes);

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

/**
 * Pitched notes and drum hits on one timeline, for the passes that care about
 * when something was struck and not about what it was. Percussion carries the
 * beat, and on a drums-only take it is the only thing carrying anything.
 */
function rhythmicOnsets(notes: RawNote[], drumHits: DrumHit[]): RawNote[] {
	return [
		...notes,
		...drumHits.map((hit) => ({
			startSec: hit.timeSec,
			endSec: hit.timeSec + 0.05,
			midi: 38,
			amplitude: hit.strength,
		})),
	].sort((a, b) => a.startSec - b.startSec);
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

/** Centre of the preference over tempi, and its width in octaves. */
const USUAL_BPM = 120;
const TEMPO_SPREAD = 0.6;

/**
 * How much a tempo is believed before the music is consulted. Autocorrelation
 * is octave-ambiguous — a bar of sixteenths correlates with itself at every
 * subdivision — and folding the answer into 70..180 afterwards resolves that
 * badly, since both 88 and 176 survive the fold. A log-normal centred on 120
 * puts a thumb on the scale for the reading a person would have written down.
 */
function tempoPrior(bpm: number): number {
	return Math.exp(-0.5 * (Math.log2(bpm / USUAL_BPM) / TEMPO_SPREAD) ** 2);
}

/**
 * How squarely the playing sits on a straight grid at this tempo, from 0 to 1.
 *
 * The prior alone picks badly on an even stream, because every multiple of the
 * spacing correlates equally well and the one nearest 120 wins whether or not
 * it is a beat: sixteenths at 90 read as 120, where the gaps are a third of a
 * beat and notate as an unplayable limp. Being writable is the evidence the
 * autocorrelation lacks. Each tempo is judged against the grid it would itself
 * be quantized to, so a take really played in thirty-seconds is not punished
 * for being finer than a sixteenth.
 *
 * Judged on the gaps between onsets rather than on absolute positions. Absolute
 * positions would also catch a tempo that is slightly out, which is tempting —
 * but the candidates arrive rounded to whole bpm, and one bpm of error walks a
 * take off the grid in a few seconds. That drowns the signal being looked for.
 */
function gridFit(notes: RawNote[], bpm: number): number {
	const onsets = notes.map((note) => note.startSec).sort((a, b) => a - b);
	const step = 4 / detectGrid(onsets, bpm); // beats per grid step
	let error = 0;
	let counted = 0;
	for (let i = 1; i < onsets.length; i++) {
		const gapSec = onsets[i] - onsets[i - 1];
		// One chord is one position, and says nothing about the beat.
		if (gapSec <= SIMULTANEOUS_SEC) continue;
		const steps = (gapSec * bpm) / 60 / step;
		error += Math.min(1, Math.abs(steps - Math.round(steps)) / 0.5);
		counted++;
	}
	return counted > 0 ? 1 - error / counted : 1;
}

/** Lags that beat both their neighbours, strongest first. */
function peakLags(
	scores: Float64Array,
	minLag: number,
	maxLag: number,
	limit: number,
): number[] {
	const peaks: number[] = [];
	for (let lag = minLag + 1; lag < maxLag; lag++) {
		if (scores[lag] >= scores[lag - 1] && scores[lag] > scores[lag + 1]) {
			peaks.push(lag);
		}
	}
	return peaks.sort((a, b) => scores[b] - scores[a]).slice(0, limit);
}

/**
 * Interpolate the true peak between envelope bins. At 10 ms resolution one bin
 * is 2.4 bpm wide at 120, so the unrefined answer is quantized coarsely enough
 * to hear — and a played-in take, unlike audio, has onsets exact enough for the
 * refinement to mean something.
 */
function refinePeak(
	scores: Float64Array,
	peak: number,
	minLag: number,
	maxLag: number,
): number {
	// The bins outside the search hold zero rather than a score, and reading
	// them as one would pull the peak towards an edge it never sat on.
	if (peak <= minLag || peak >= maxLag) return peak;
	const [a, b, c] = [scores[peak - 1], scores[peak], scores[peak + 1]];
	const curvature = a - 2 * b + c;
	if (curvature >= 0) return peak;
	const shift = (0.5 * (a - c)) / curvature;
	return Math.abs(shift) < 1 ? peak + shift : peak;
}

/**
 * Autocorrelate an onset-strength envelope to find the beat period, then pick
 * the phase whose beat grid captures the most onset energy.
 *
 * `preferUsual` switches on the extra machinery a played-in take needs: the
 * peak is interpolated, and the strongest periods are reranked by `tempoPrior`
 * and `gridFit` instead of the raw winner being taken and folded. A take needs
 * it because a player is a looser metronome than a recording, and because the
 * octave error is the one that shows — written at twice the tempo the music
 * still sounds right, so nothing but the notation ever catches it. Audio import
 * does not ask for it: that path is tuned against real files, and this is not
 * the moment to re-tune it.
 */
function detectTempo(
	notes: RawNote[],
	{ preferUsual = false }: { preferUsual?: boolean } = {},
): { bpm: number; beatOffsetSec: number } {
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

	const scores = new Float64Array(maxLag + 2);
	let bestLag = 0;
	let bestScore = -1;
	for (let lag = minLag; lag <= maxLag; lag++) {
		let score = 0;
		for (let i = 0; i + lag < size; i++)
			score += envelope[i] * envelope[i + lag];
		// Normalise by overlap so long lags are not penalised for less overlap.
		score /= size - lag;
		scores[lag] = score;
		if (score > bestScore) {
			bestScore = score;
			bestLag = lag;
		}
	}
	if (bestLag === 0) return { bpm: 120, beatOffsetSec: 0 };

	let bpm: number;
	if (preferUsual) {
		// Rank the strongest periods by prior and by how writable each one makes
		// the take. Ranking happens here rather than inside the loop above because
		// grid fit jumps from lag to lag, and interpolating a peak needs a smooth
		// curve to interpolate along. There is no folding into 70..180 either: the
		// prior leans away from the extremes gently, and a genuine 64 bpm ballad
		// should not be doubled into 128.
		const peaks = peakLags(scores, minLag, maxLag, 6);
		let best = -1;
		bpm = 120;
		for (const lag of peaks.length > 0 ? peaks : [bestLag]) {
			const period = refinePeak(scores, lag, minLag, maxLag);
			// Nothing in an autocorrelation says which level of the metre it
			// found, and a syncopated bar can have no peak at the beat at all —
			// a kick on 1 and the & of 2 repeats every two beats and every half
			// beat, but never every one. So each peak also stands for its slower
			// readings. Only slower: correlation locks onto the finest period
			// that repeats, so the mistake it makes is always being too fast.
			for (const multiple of [1, 2, 3, 4]) {
				const candidate = Math.round(
					60 / (period * multiple * ENVELOPE_RESOLUTION),
				);
				if (candidate < MIN_BPM) break;
				const score =
					scores[lag] * tempoPrior(candidate) * gridFit(notes, candidate);
				if (score > best) {
					best = score;
					bpm = candidate;
				}
			}
		}
	} else {
		// Deliberately unrefined and unweighted: this is the audio import path,
		// which is tuned against real files. Interpolating the peak moves an
		// answer sitting near the 180 boundary onto the other side of the fold
		// below, which is a large change to make in passing.
		bpm = 60 / (bestLag * ENVELOPE_RESOLUTION);
		// Autocorrelation is octave-ambiguous; pull into a musically usual range.
		while (bpm < 70) bpm *= 2;
		while (bpm > 180) bpm /= 2;
		bpm = Math.round(bpm);
	}

	return { bpm, beatOffsetSec: detectBeatOffset(notes, 60 / bpm) };
}

/**
 * Re-derive the beat phase for a tempo other than the detected one — the offset
 * from `analyze` is only valid for the tempo it was measured at.
 */
export function beatOffsetFor(
	notes: RawNote[],
	tempo: number,
	drumHits: DrumHit[] = [],
): number {
	const rhythmic = rhythmicOnsets(notes, drumHits);
	if (rhythmic.length === 0 || tempo <= 0) return 0;
	return detectBeatOffset(rhythmic, 60 / tempo);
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

// ------------------------------------------------------------------- grid --

/**
 * Strokes closer together than this are one gesture rather than two positions —
 * the same window the note entry path uses to call a chord a chord.
 */
const SIMULTANEOUS_SEC = 0.045;

/** Beats per grid step, so a gap can be compared against the grids directly. */
const GRID_BEATS: { grid: Grid; beats: number }[] = [
	{ grid: 8, beats: 0.5 },
	{ grid: 16, beats: 0.25 },
	{ grid: 32, beats: 0.125 },
];

/**
 * Short gaps seen this many times are a played subdivision, not timing noise.
 * Two still reads as accidents — a flam and a pad crosstalk in one take — but
 * a third is somebody doing it on purpose.
 */
const REPEATED_GAPS = 3;

/**
 * The finest straight subdivision the playing actually uses.
 *
 * Quantizing to a grid finer than what was played is not free: every hair of
 * human timing survives as a thirty-second-note figure nobody intended, and the
 * tieless model spends it on rests. So measure the shortest gap the player
 * produced *repeatedly* — the 15th percentile of the gaps between onsets, which
 * rides over one flam, one grace note, or one pad crosstalk — and take the
 * coarsest grid that still holds it.
 *
 * The percentile alone has a blind spot: a drummer's double strokes. In a take
 * of quarters with a few doubles, the short gaps all sit inside the ignored
 * 15%, the grid stays coarse, and the doubles are quantized onto their own
 * first stroke. So the fast end is counted as well as skimmed — a gap that
 * reads as a single step of a finer grid, seen `REPEATED_GAPS` times, earns
 * that grid no matter where the percentile landed.
 *
 * Gaps are judged by ratio rather than by difference, because rhythm is heard
 * multiplicatively: the boundary between a sixteenth and an eighth sits at
 * their geometric mean, not halfway between them.
 */
function detectGrid(onsetsSec: number[], tempo: number): Grid {
	if (tempo <= 0) return 16;
	const sorted = [...onsetsSec].sort((a, b) => a - b);
	const gaps: number[] = [];
	for (let i = 1; i < sorted.length; i++) {
		const gap = sorted[i] - sorted[i - 1];
		if (gap > SIMULTANEOUS_SEC) gaps.push((gap * tempo) / 60);
	}
	// One gap is one interval, which says nothing about a subdivision; fall back
	// to the sixteenth that has always been the default.
	if (gaps.length < 2) return 16;

	gaps.sort((a, b) => a - b);
	const shortest = gaps[Math.floor(gaps.length * 0.15)];
	let coarsest: Grid = 32;
	for (const { grid, beats } of GRID_BEATS) {
		const finer = GRID_BEATS.find((g) => g.grid > grid);
		if (!finer || shortest >= Math.sqrt(beats * finer.beats)) {
			coarsest = grid;
			break;
		}
	}

	// The geometric-mean boundaries around one sixteenth (0.25 beats): anything
	// below the lower bound reads as a thirty-second or finer.
	const sixteenthFloor = Math.sqrt(0.25 * 0.125);
	const sixteenthCeil = Math.sqrt(0.5 * 0.25);
	const thirtySeconds = gaps.filter((g) => g < sixteenthFloor).length;
	const sixteenths = gaps.filter(
		(g) => g >= sixteenthFloor && g < sixteenthCeil,
	).length;
	let resolved: Grid = coarsest;
	if (thirtySeconds >= REPEATED_GAPS) resolved = 32;
	else if (sixteenths >= REPEATED_GAPS && coarsest === 8) resolved = 16;

	// Swing lives at thirds of a beat, and a straight grid reads it as a limp:
	// the long gap of a swung pair falls between an eighth and a dotted eighth,
	// the short one between a sixteenth and an eighth. So when enough gaps sit
	// squarely on thirds that no straight grid explains, and the take as a
	// whole fits thirds clearly better, the triplet grid wins. Whole-beat gaps
	// count for neither side — every grid holds them.
	const stepError = (g: number, stepBeats: number) => {
		const steps = g / stepBeats;
		return Math.min(1, Math.abs(steps - Math.round(steps)) / 0.5);
	};
	const third = 1 / 3;
	const onThirds = gaps.filter(
		(g) => Math.round(g / third) % 3 !== 0 && stepError(g, third) < 0.25,
	).length;
	if (onThirds >= REPEATED_GAPS) {
		const straightStep = 4 / resolved;
		const straightError =
			gaps.reduce((sum, g) => sum + stepError(g, straightStep), 0) /
			gaps.length;
		const tripletError =
			gaps.reduce((sum, g) => sum + stepError(g, third), 0) / gaps.length;
		if (tripletError < straightError * 0.7) return 12;
	}
	return resolved;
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
export function decompose(
	ticks: number,
): { duration: Duration; dotted: boolean; ticks: number }[] {
	const parts: { duration: Duration; dotted: boolean; ticks: number }[] = [];
	let left = ticks;
	while (left >= SHORTEST_TICKS) {
		const fit = LEGAL_DURATIONS.find((d) => d.ticks <= left);
		if (!fit) break;
		parts.push({
			duration: fit.duration,
			dotted: fit.dotted,
			ticks: fit.ticks,
		});
		left -= fit.ticks;
	}
	return parts;
}

/** One third of a beat: the step of the triplet-eighth grid. */
const TRIPLET_STEP = PPQ / 3;

/**
 * Cover `ticks` with durations legal on the triplet grid, beat-aware.
 *
 * From a beat line, straight durations serve — three triplet eighths in a row
 * are just a quarter — and partial beats are filled with triplet units. The
 * phase matters because a bracket has to add up to a whole beat: a straight
 * quarter started a third of the way into a beat could never be bracketed, so
 * the beat under way is finished in triplet units first.
 */
function decomposeTriplet(
	ticks: number,
	phase: number,
): { duration: Duration; dotted: boolean; ticks: number; triplet: boolean }[] {
	const parts: {
		duration: Duration;
		dotted: boolean;
		ticks: number;
		triplet: boolean;
	}[] = [];
	let left = ticks;
	let at = ((phase % PPQ) + PPQ) % PPQ;
	while (left >= TRIPLET_STEP) {
		if (at === 0) {
			// Whole beats take ordinary durations, dotted ones included: only a
			// value that ends on a beat line keeps the brackets whole.
			const straight = LEGAL_DURATIONS.find(
				(d) => d.ticks % PPQ === 0 && d.ticks <= left,
			);
			if (straight) {
				parts.push({ ...straight, triplet: false });
				left -= straight.ticks;
				continue;
			}
		}
		const room = PPQ - at;
		const take =
			left >= TRIPLET_STEP * 2 && room >= TRIPLET_STEP * 2
				? TRIPLET_STEP * 2
				: TRIPLET_STEP;
		parts.push({
			duration: take === TRIPLET_STEP ? "8" : "q",
			dotted: false,
			ticks: take,
			triplet: true,
		});
		left -= take;
		at = (at + take) % PPQ;
	}
	return parts;
}

/** The decomposition the grid calls for; only the triplet grid brackets. */
function cover(
	ticks: number,
	at: number,
	grid: Grid,
): { duration: Duration; dotted: boolean; ticks: number; triplet: boolean }[] {
	return grid === 12
		? decomposeTriplet(ticks, at)
		: decompose(ticks).map((part) => ({ ...part, triplet: false }));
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

/**
 * Collapse notes that land on the same tick into chords, high note first.
 * A part cannot hold two independent voices, so simultaneity has to become one
 * event or be dropped.
 */
function groupIntoChords(
	quantized: QuantizedNote[],
): { startTick: number; notes: QuantizedNote[] }[] {
	const chordMap = new Map<number, QuantizedNote[]>();
	for (const note of quantized) {
		const existing = chordMap.get(note.startTick);
		if (existing) existing.push(note);
		else chordMap.set(note.startTick, [note]);
	}
	return [...chordMap.entries()]
		.sort((a, b) => a[0] - b[0])
		.map(([startTick, group]) => ({
			startTick,
			notes: group.sort((a, b) => b.midi - a.midi),
		}));
}

/** Shift by octaves until the pitch sits inside `[low, high]`. */
export function foldIntoRange(
	midi: number,
	[low, high]: [number, number],
): number {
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

	let cursor = 0;
	const rest = (ticks: number) => {
		for (const part of cover(ticks, cursor, grid)) {
			events.push({
				id: newId(),
				duration: part.duration,
				dotted: part.dotted,
				rest: true,
				notes: [],
				triplet: part.triplet || undefined,
			});
			cursor += part.ticks;
		}
	};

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
		const [head] = cover(held, cursor, grid);
		if (!head) continue;
		const headTicks = head.ticks;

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
			triplet: head.triplet || undefined,
		});
		cursor = start + headTicks;

		const gap = Math.min(nextStart, start + Math.max(held, headTicks)) - cursor;
		if (gap > 0) rest(gap);
	}

	return events;
}

/** Closer than this is hardware double-triggering, not a played ornament. */
const DOUBLE_TRIGGER_SEC = 0.012;

/** Same-pad strokes with every gap inside this are a roll, not a rhythm. */
const ROLL_GAP_SEC = 0.08;

/** Fewer strokes than this is a double or a drag, not a roll. */
const ROLL_MIN_STROKES = 4;

/** A drum hit after coalescing: main strokes only, ornaments folded in. */
interface DrumStroke {
	timeSec: number;
	drum: DrumKey;
	strength: number;
	/** Strokes that landed just ahead of this one, written as grace notes. */
	graces: DrumKey[];
	/** Set when this stroke stands for a roll, with when the roll ended. */
	rollEndSec?: number;
}

/**
 * Fold ornaments out of the raw hits before anything measures them.
 *
 * Played fast enough, strokes stop being rhythm and become texture, and a
 * quantizer that treats them as rhythm writes nonsense: a buzz roll turns
 * into a bar of thirty-seconds and drags the whole take's grid down with it,
 * and a flam is close enough to its main note to be merged away entirely. So
 * each pad's stream is read for gestures first — a run of fast strokes
 * becomes one stroke that remembers how long it lasted, a stroke landing just
 * ahead of another becomes its grace note, and anything closer than a human
 * hand can play is double-triggering and merges silently. What remains is
 * rhythm, and only rhythm reaches the grid.
 */
function coalesceStrokes(hits: DrumHit[]): DrumStroke[] {
	const byDrum = new Map<DrumKey, DrumHit[]>();
	for (const hit of hits) {
		const list = byDrum.get(hit.drum);
		if (list) list.push(hit);
		else byDrum.set(hit.drum, [hit]);
	}

	const strokes: DrumStroke[] = [];
	for (const [drum, list] of byDrum) {
		list.sort((a, b) => a.timeSec - b.timeSec);

		// Rolls first, because a roll's inner strokes must not become flams.
		const singles: DrumStroke[] = [];
		let i = 0;
		while (i < list.length) {
			let j = i;
			while (
				j + 1 < list.length &&
				list[j + 1].timeSec - list[j].timeSec <= ROLL_GAP_SEC
			) {
				j++;
			}
			if (j - i + 1 >= ROLL_MIN_STROKES) {
				singles.push({
					timeSec: list[i].timeSec,
					drum,
					strength: Math.max(...list.slice(i, j + 1).map((h) => h.strength)),
					graces: [],
					rollEndSec: list[j].timeSec,
				});
			} else {
				for (let k = i; k <= j; k++) {
					singles.push({
						timeSec: list[k].timeSec,
						drum,
						strength: list[k].strength,
						graces: [],
					});
				}
			}
			i = j + 1;
		}

		// Then the ornaments among what is left. The main note of a flam is the
		// later stroke — the grace leans into the beat, it does not sit on it.
		const kept: DrumStroke[] = [];
		for (const stroke of singles) {
			const prev = kept[kept.length - 1];
			const gap = prev
				? stroke.timeSec - prev.timeSec
				: Number.POSITIVE_INFINITY;
			if (prev && prev.rollEndSec === undefined && gap <= SIMULTANEOUS_SEC) {
				if (gap <= DOUBLE_TRIGGER_SEC && stroke.rollEndSec === undefined) {
					prev.strength = Math.max(prev.strength, stroke.strength);
					continue;
				}
				stroke.graces = [...prev.graces, prev.drum];
				kept[kept.length - 1] = stroke;
				continue;
			}
			kept.push(stroke);
		}
		strokes.push(...kept);
	}

	return strokes.sort((a, b) => a.timeSec - b.timeSec);
}

/**
 * Build a percussion part. Drum hits have no meaningful sounding length, so each
 * event simply runs until the next hit — the notation shows rhythm, not sustain.
 */
function buildDrumEvents(
	strokes: DrumStroke[],
	tempo: number,
	beatOffsetSec: number,
	grid: Grid,
	startOffset: number,
	/** Written length of the final hit, which has no next onset to measure. */
	tailTicks?: number,
): ScoreEvent[] {
	const step = gridTicks(grid);
	const ticksPerSecond = (tempo / 60) * PPQ;
	const snap = (sec: number) =>
		Math.max(
			0,
			Math.round(((sec - beatOffsetSec) * ticksPerSecond) / step) * step,
		);

	// Simultaneous strokes (kick + hi-hat) become one chord on the staff. The
	// same pad twice on one slot is different: coalescing already folded away
	// everything closer than a played double, so what remains is a double
	// stroke, and it takes the next slot rather than vanishing into the set.
	interface Slot {
		drums: Set<DrumKey>;
		graces: DrumKey[];
		rollEndTick?: number;
	}
	const byTick = new Map<number, Slot>();
	const chronological = [...strokes].sort((a, b) => a.timeSec - b.timeSec);
	for (const stroke of chronological) {
		let tick = snap(stroke.timeSec);
		while (byTick.get(tick)?.drums.has(stroke.drum)) tick += step;
		const slot = byTick.get(tick) ?? { drums: new Set<DrumKey>(), graces: [] };
		slot.drums.add(stroke.drum);
		slot.graces.push(...stroke.graces);
		if (stroke.rollEndSec !== undefined) {
			slot.rollEndTick = Math.max(
				slot.rollEndTick ?? 0,
				snap(stroke.rollEndSec),
			);
		}
		byTick.set(tick, slot);
	}

	const ordered = [...byTick.entries()].sort((a, b) => a[0] - b[0]);
	const events: ScoreEvent[] = [];
	let cursor = 0;

	const rest = (ticks: number) => {
		for (const part of cover(ticks, cursor, grid)) {
			events.push({
				id: newId(),
				duration: part.duration,
				dotted: part.dotted,
				rest: true,
				notes: [],
				triplet: part.triplet || undefined,
			});
			cursor += part.ticks;
		}
	};

	for (let i = 0; i < ordered.length; i++) {
		const [tick, slot] = ordered[i];
		const start = tick - startOffset;
		if (start < cursor) continue;
		if (start > cursor) rest(start - cursor);

		const nextStart =
			i + 1 < ordered.length
				? ordered[i + 1][0] - startOffset
				: start + (tailTicks ?? step);
		// Cap at one beat: drum parts read as rhythm, and a held whole-note kick
		// before a long gap is misleading. A roll is the exception — its strokes
		// really did sound for that long, so it may run to a half note.
		const cap =
			slot.rollEndTick !== undefined
				? Math.min(2 * PPQ, Math.max(PPQ, slot.rollEndTick - tick + step))
				: PPQ;
		const span = Math.max(step, Math.min(nextStart - start, cap));
		const [head] = cover(span, cursor, grid);
		if (!head) continue;

		events.push({
			id: newId(),
			duration: head.duration,
			dotted: head.dotted,
			rest: false,
			notes: [...slot.drums].map((key) => ({
				midi: getDrum(key).gmMidi,
				drum: key,
			})),
			triplet: head.triplet || undefined,
			graceNotes:
				slot.graces.length > 0
					? slot.graces.map((key) => ({
							midi: getDrum(key).gmMidi,
							drum: key,
						}))
					: undefined,
			tremolo: slot.rollEndTick !== undefined ? 3 : undefined,
		});
		// The next iteration's leading rest covers anything up to the next hit.
		cursor = start + head.ticks;
	}

	return events;
}

/**
 * How long to write the last hit of a take.
 *
 * A drum part has no sustain, so the builder normally lets each hit run to the
 * next one — but the final hit has no next one, and defaulting it to a single
 * grid unit notates four even kicks as three quarters and a sixteenth. The gap
 * the player just established is the best available guess, capped at a beat for
 * the same reason the builder caps every other hit.
 *
 * Measured on snapped, deduplicated positions rather than raw times: playing a
 * hair late would otherwise yield an unwritable gap, and the two strokes of a
 * closing kick-and-crash would read as a gap of nothing.
 */
function drumTailTicks(hits: DrumHit[], tempo: number, grid: Grid): number {
	const step = gridTicks(grid);
	const ticksPerSecond = (tempo / 60) * PPQ;
	const positions = [
		...new Set(
			hits.map((hit) =>
				Math.max(0, Math.round((hit.timeSec * ticksPerSecond) / step) * step),
			),
		),
	].sort((a, b) => a - b);

	if (positions.length < 2) return PPQ;
	const gap = positions[positions.length - 1] - positions[positions.length - 2];
	return Math.max(step, Math.min(gap, PPQ));
}

export interface PerformanceOptions {
	instrumentId: string;
	/**
	 * The tempo to write against, or `"detect"` to read it out of the playing.
	 * A player following a click is following the score's tempo and there is
	 * nothing to estimate; a player playing free has to be measured.
	 */
	tempo: number | "detect";
	/** The quantization grid, or `"detect"` to take it from the playing. */
	grid: Grid | "detect";
}

export interface Performance {
	events: ScoreEvent[];
	/** The tempo the events were written against, given or detected. */
	tempo: number;
	/** The grid they were quantized to, given or detected. */
	grid: Grid;
}

/**
 * A live performance -> one part's events.
 *
 * This shares everything downstream of the clock with `arrange`: the same
 * quantizer, the same tieless duration decomposition, the same chord
 * collapsing. What it drops is the *phase*. A recording arrives with an unknown
 * downbeat that has to be guessed at; a take starts when the player starts, so
 * time zero is simply their first note. There is no beat offset to detect and
 * no leading bars to trim — the first thing they played lands on beat one.
 *
 * Tempo and grid are returned as well as used, because the caller has to write
 * a detected tempo into the score: notating a take at 96 and then playing it at
 * 120 is not a rounding error, it is a different piece.
 */
export function eventsFromPerformance(
	notes: RawNote[],
	drumHits: DrumHit[],
	options: PerformanceOptions,
): Performance {
	const { instrumentId } = options;
	const isDrums = getInstrument(instrumentId).playback === "drums";

	// Ornaments are folded away before anything is measured: a roll's strokes
	// would otherwise read as a thirty-second grid for the whole take, and a
	// flam as a subdivision somebody meant. For a drum part the coalesced
	// strokes are also the rhythmic evidence — the raw pitched twins of each
	// pad would smuggle the ornaments right back in.
	const strokes = isDrums ? coalesceStrokes(drumHits) : [];
	const rhythmic = isDrums
		? rhythmicOnsets([], strokes)
		: rhythmicOnsets(notes, drumHits);

	const tempo =
		options.tempo === "detect"
			? detectTempo(rhythmic, { preferUsual: true }).bpm
			: options.tempo;
	// Detected after the tempo and never before it: a gap of a third of a second
	// is a sixteenth or an eighth depending entirely on how fast this is.
	const grid =
		options.grid === "detect"
			? detectGrid(
					rhythmic.map((note) => note.startSec),
					tempo,
				)
			: options.grid;

	const events = isDrums
		? buildDrumEvents(
				strokes,
				tempo,
				0,
				grid,
				0,
				drumTailTicks(strokes, tempo, grid),
			)
		: buildEvents(
				groupIntoChords(quantize(notes, tempo, 0, grid)),
				{ instrumentId },
				grid,
				0,
			);

	return { events, tempo, grid };
}

/** Turn transcribed notes into a playable, renderable `Score`.
 *
 * `sync`, when given, is filled with how the score relates to the recording's
 * clock — callers that play the original audio under the score need to know
 * how much leading material was dropped.
 */
export function arrange(
	notes: RawNote[],
	options: ArrangeOptions,
	sync?: { skippedSec: number },
): Score {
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

	const drumHits = options.drumHits ?? [];
	const ticksPerSecond = (options.tempo / 60) * PPQ;

	// Drop whole bars of leading silence rather than opening with empty measures.
	// Both note and drum timelines share one offset so the parts stay aligned.
	const bar = measureTicks(options.timeSig);
	const firstTicks = [
		...(quantized.length > 0 ? [quantized[0].startTick] : []),
		...(drumHits.length > 0
			? [
					Math.max(
						0,
						(drumHits[0].timeSec - options.beatOffsetSec) * ticksPerSecond,
					),
				]
			: []),
	];
	const startOffset =
		firstTicks.length > 0 ? Math.floor(Math.min(...firstTicks) / bar) * bar : 0;
	if (sync) sync.skippedSec = startOffset / ticksPerSecond;

	const chords = groupIntoChords(quantized);

	// Percussion parts are driven by `drumHits`, so they take no pitched notes.
	const pitchedIndices = specs
		.map((spec, index) => ({ spec, index }))
		.filter(({ spec }) => getInstrument(spec.instrumentId).playback !== "drums")
		.map(({ index }) => index);

	const ranges = pitchedIndices.map((index) => resolvedRange(specs[index]));
	const perPart: { startTick: number; notes: QuantizedNote[] }[][] = specs.map(
		() => [],
	);

	if (pitchedIndices.length > 0) {
		for (const chord of chords) {
			const buckets = assignToParts(chord.notes, ranges);
			buckets.forEach((indices, bucket) => {
				if (indices.length === 0) return;
				perPart[pitchedIndices[bucket]].push({
					startTick: chord.startTick,
					notes: indices.map((i) => chord.notes[i]),
				});
			});
		}
	}

	score.parts = specs.map<Part>((spec, index) => {
		const instrument = getInstrument(spec.instrumentId);
		const staves = stavesForInstrument(spec.instrumentId);
		staves[0].events =
			instrument.playback === "drums"
				? buildDrumEvents(
						coalesceStrokes(drumHits),
						options.tempo,
						options.beatOffsetSec,
						options.grid,
						startOffset,
					)
				: buildEvents(perPart[index], spec, options.grid, startOffset);
		return {
			id: newId(),
			instrumentId: spec.instrumentId,
			name: spec.name ?? instrument.name,
			staves,
		};
	});

	return score;
}
