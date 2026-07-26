// Audio -> drum hits.
//
// Basic Pitch is a pitch model and produces nothing usable for percussion, so
// drums take a separate path: onset detection followed by a timbre classifier.
//
// Onsets are detected *per frequency band* rather than on the full spectrum.
// That matters because kit voices mask each other: a kick carries so much more
// energy than a hi-hat struck at the same instant that whole-spectrum features
// are ~77% kick and the hat vanishes. Watching the low, mid and high bands
// separately lets each voice announce itself independently, which is also what
// makes simultaneous strokes (kick + hat, snare + hat) recoverable.
//
// This is signal processing, not machine learning. It is reliable on
// drum-forward or isolated-drum audio and degrades on dense full mixes, where
// pitched instruments contribute onsets of their own. Results are a starting
// point the user can correct in the editor.

import type { DrumKey } from "./model";
import type { Sensitivity } from "./transcribe";

export interface DrumHit {
	timeSec: number;
	drum: DrumKey;
	/** Onset strength, normalised to 0..1. */
	strength: number;
}

const FRAME = 1024;
const HOP = 256;
const BINS = FRAME / 2;

/** Minimum time between two hits — closer onsets are the same stroke. */
const MIN_GAP_SEC = 0.035;

/** Band edges in Hz. Roughly: drum shells, everything above, cymbals. */
const LOW_MAX_HZ = 250;
const MID_MAX_HZ = 3500;

type Band = "low" | "mid" | "high";
const BANDS: Band[] = ["low", "mid", "high"];

/** Peak-picking aggressiveness, keyed to the shared sensitivity setting. */
const PICKING: Record<Sensitivity, { multiplier: number; floor: number }> = {
	conservative: { multiplier: 1.9, floor: 0.07 },
	balanced: { multiplier: 1.45, floor: 0.04 },
	sensitive: { multiplier: 1.15, floor: 0.022 },
};

// ------------------------------------------------------------------- fft --

/** In-place iterative radix-2 FFT. `re`/`im` must have power-of-two length. */
function fft(re: Float64Array, im: Float64Array): void {
	const n = re.length;

	for (let i = 1, j = 0; i < n; i++) {
		let bit = n >> 1;
		for (; j & bit; bit >>= 1) j ^= bit;
		j ^= bit;
		if (i < j) {
			const tr = re[i];
			re[i] = re[j];
			re[j] = tr;
			const ti = im[i];
			im[i] = im[j];
			im[j] = ti;
		}
	}

	for (let len = 2; len <= n; len <<= 1) {
		const angle = (-2 * Math.PI) / len;
		const wr = Math.cos(angle);
		const wi = Math.sin(angle);
		const half = len >> 1;
		for (let i = 0; i < n; i += len) {
			let cr = 1;
			let ci = 0;
			for (let k = 0; k < half; k++) {
				const a = i + k;
				const b = a + half;
				const vr = re[b] * cr - im[b] * ci;
				const vi = re[b] * ci + im[b] * cr;
				re[b] = re[a] - vr;
				im[b] = im[a] - vi;
				re[a] += vr;
				im[a] += vi;
				const next = cr * wr - ci * wi;
				ci = cr * wi + ci * wr;
				cr = next;
			}
		}
	}
}

const HANN = (() => {
	const w = new Float64Array(FRAME);
	for (let i = 0; i < FRAME; i++) {
		w[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (FRAME - 1)));
	}
	return w;
})();

/** Magnitude spectrum of the frame starting at `offset`. */
function spectrumAt(data: Float32Array, offset: number): Float64Array {
	const re = new Float64Array(FRAME);
	const im = new Float64Array(FRAME);
	for (let i = 0; i < FRAME; i++) {
		const index = offset + i;
		re[i] = index >= 0 && index < data.length ? data[index] * HANN[i] : 0;
	}
	fft(re, im);
	const magnitude = new Float64Array(BINS);
	for (let k = 0; k < BINS; k++) magnitude[k] = Math.hypot(re[k], im[k]);
	return magnitude;
}

// --------------------------------------------------------------- onsets --

type BandFlux = Record<Band, Float64Array>;

/**
 * Spectral flux per band: summed positive change in magnitude between frames.
 * Percussive attacks produce a broadband jump, which is what this measures.
 */
function bandFlux(data: Float32Array, binHz: number): BandFlux {
	const frames = Math.max(0, Math.floor((data.length - FRAME) / HOP) + 1);
	const flux: BandFlux = {
		low: new Float64Array(frames),
		mid: new Float64Array(frames),
		high: new Float64Array(frames),
	};
	const lowMax = Math.ceil(LOW_MAX_HZ / binHz);
	const midMax = Math.ceil(MID_MAX_HZ / binHz);
	let previous: Float64Array | null = null;

	for (let f = 0; f < frames; f++) {
		const magnitude = spectrumAt(data, f * HOP);
		if (previous) {
			let low = 0;
			let mid = 0;
			let high = 0;
			for (let k = 1; k < BINS; k++) {
				const diff = magnitude[k] - previous[k];
				if (diff <= 0) continue;
				if (k < lowMax) low += diff;
				else if (k < midMax) mid += diff;
				else high += diff;
			}
			flux.low[f] = low;
			flux.mid[f] = mid;
			flux.high[f] = high;
		}
		previous = magnitude;
	}

	// Normalise each band against its own peak so a quiet band still registers.
	for (const band of BANDS) {
		const series = flux[band];
		const max = series.reduce((m, v) => (v > m ? v : m), 0);
		if (max > 0) for (let f = 0; f < series.length; f++) series[f] /= max;
	}
	return flux;
}

/** Local median over a window, used as the adaptive onset threshold. */
function movingMedian(values: Float64Array, radius: number): Float64Array {
	const out = new Float64Array(values.length);
	const window: number[] = [];
	for (let i = 0; i < values.length; i++) {
		const from = Math.max(0, i - radius);
		const to = Math.min(values.length - 1, i + radius);
		window.length = 0;
		for (let j = from; j <= to; j++) window.push(values[j]);
		window.sort((a, b) => a - b);
		out[i] = window[window.length >> 1];
	}
	return out;
}

function pickPeaks(flux: Float64Array, sensitivity: Sensitivity): number[] {
	const { multiplier, floor } = PICKING[sensitivity];
	const median = movingMedian(flux, 12);
	const frames: number[] = [];
	for (let f = 1; f < flux.length - 1; f++) {
		const value = flux[f];
		if (value < median[f] * multiplier + floor) continue;
		if (value < flux[f - 1] || value < flux[f + 1]) continue;
		frames.push(f);
	}
	return frames;
}

interface Cluster {
	frame: number;
	fired: Record<Band, boolean>;
	flux: Record<Band, number>;
}

/** Group per-band peaks that land within one stroke of each other. */
function clusterPeaks(
	perBand: Record<Band, number[]>,
	flux: BandFlux,
	minGapFrames: number,
): Cluster[] {
	const all: { frame: number; band: Band }[] = [];
	for (const band of BANDS) {
		for (const frame of perBand[band]) all.push({ frame, band });
	}
	all.sort((a, b) => a.frame - b.frame);

	const clusters: Cluster[] = [];
	for (const { frame, band } of all) {
		const last = clusters[clusters.length - 1];
		if (last && frame - last.frame < minGapFrames) {
			last.fired[band] = true;
			last.flux[band] = Math.max(last.flux[band], flux[band][frame]);
			continue;
		}
		clusters.push({
			frame,
			fired: { low: false, mid: false, high: false, [band]: true } as Record<
				Band,
				boolean
			>,
			flux: {
				low: flux.low[frame],
				mid: flux.mid[frame],
				high: flux.high[frame],
			},
		});
	}
	return clusters;
}

// ------------------------------------------------------------ classifier --

/**
 * What one onset looks like spectrally. Band values are fractions of total
 * energy, so they are independent of how hard the drum was struck.
 *
 * Exported because measurement and policy are worth keeping apart: the
 * thresholds in `classifyOnset` were tuned against these numbers.
 */
export interface OnsetFeatures {
	low: number;
	mid: number;
	high: number;
	/** Spectral centroid over the whole frame, in Hz. */
	centroidHz: number;
	/** Centroid restricted to below 500 Hz — separates a kick from a tom. */
	lowCentroidHz: number;
	/** Geometric/arithmetic mean ratio: high means noise, low means tonal. */
	flatness: number;
	/** How long the >3.5 kHz content rings, in milliseconds. */
	brightTailMs: number;
	/** Which bands produced an onset, and how strongly. */
	fired: Record<Band, boolean>;
	flux: Record<Band, number>;
}

/**
 * How long the bright part of a hit rings. Separates a closed hi-hat from an
 * open one, and a ride from a crash.
 */
function brightTailMs(
	data: Float32Array,
	startFrame: number,
	binHz: number,
	sampleRate: number,
): number {
	const brightness = (magnitude: Float64Array) => {
		let sum = 0;
		for (let k = Math.ceil(MID_MAX_HZ / binHz); k < magnitude.length; k++) {
			sum += magnitude[k] * magnitude[k];
		}
		return sum;
	};

	const peak = brightness(spectrumAt(data, startFrame * HOP));
	if (peak <= 0) return 0;

	const MAX_FRAMES = 44; // ~510 ms
	for (let step = 1; step <= MAX_FRAMES; step++) {
		const offset = (startFrame + step) * HOP;
		if (offset + FRAME >= data.length) break;
		if (brightness(spectrumAt(data, offset)) < peak * 0.2) {
			return (step * HOP * 1000) / sampleRate;
		}
	}
	return (MAX_FRAMES * HOP * 1000) / sampleRate;
}

/** Measure one onset. */
export function describeOnset(
	data: Float32Array,
	cluster: Cluster,
	binHz: number,
	sampleRate: number,
): OnsetFeatures {
	const magnitude = spectrumAt(data, cluster.frame * HOP);
	const lowMax = Math.ceil(LOW_MAX_HZ / binHz);
	const midMax = Math.ceil(MID_MAX_HZ / binHz);
	const lowCentroidMax = Math.ceil(500 / binHz);

	let low = 0;
	let mid = 0;
	let high = 0;
	let weighted = 0;
	let lowWeighted = 0;
	let lowPower = 0;
	let logSum = 0;
	let linearSum = 0;
	let counted = 0;

	for (let k = 1; k < BINS; k++) {
		const hz = k * binHz;
		const power = magnitude[k] * magnitude[k];
		weighted += hz * power;
		if (k < lowMax) low += power;
		else if (k < midMax) mid += power;
		else high += power;
		if (k < lowCentroidMax) {
			lowWeighted += hz * power;
			lowPower += power;
		}
		if (hz >= 100) {
			logSum += Math.log(magnitude[k] + 1e-10);
			linearSum += magnitude[k];
			counted++;
		}
	}

	const total = low + mid + high || 1;
	const geometric = counted > 0 ? Math.exp(logSum / counted) : 0;
	const arithmetic = counted > 0 ? linearSum / counted : 0;

	return {
		low: low / total,
		mid: mid / total,
		high: high / total,
		centroidHz: weighted / total,
		lowCentroidHz: lowPower > 0 ? lowWeighted / lowPower : 0,
		flatness: arithmetic > 0 ? geometric / arithmetic : 0,
		brightTailMs: brightTailMs(data, cluster.frame, binHz, sampleRate),
		fired: cluster.fired,
		flux: cluster.flux,
	};
}

/**
 * Which kit voices are present in one onset.
 *
 * Each band that fired is asked what could have caused it. Two properties of
 * the measurements drive the rules, and both were established by measuring
 * known hits rather than guessed:
 *
 *   * Band *energy* is dominated by whichever voice is loudest — a kick struck
 *     with a hi-hat measures 99% low energy. So presence is decided from the
 *     per-band *flux*, which is normalised within its own band.
 *   * Band *ratios* still work for rejecting spill, because a voice that is not
 *     really there contributes little relative energy.
 *
 * Always returns at least one voice.
 */
export function classifyOnset(f: OnsetFeatures): DrumKey[] {
	const voices: DrumKey[] = [];
	let tom = false;

	// --- bass voices ----------------------------------------------------------
	// Pitched low voices put essentially all their energy under 250 Hz, even when
	// something else is struck alongside them. Their fundamental then separates
	// kick from the toms.
	const pitchedLow = (centroid: number): DrumKey => {
		if (centroid < 105) return "kick";
		if (centroid < 150) return "floortom";
		if (centroid < 220) return "tom2";
		return "tom1";
	};

	if (f.fired.low && f.low > 0.85) {
		const voice = pitchedLow(f.lowCentroidHz);
		tom = voice !== "kick";
		voices.push(voice);
	} else if (f.fired.low && !f.fired.high && f.flatness < 0.25) {
		// A high-tuned rack tom straddles the 250 Hz band edge, so its energy is
		// split rather than low-dominant. It stays distinguishable from a snare by
		// being tonal and by not reaching the cymbal band at all.
		tom = true;
		voices.push(pitchedLow(Math.max(f.lowCentroidHz, 220)));
	}

	// --- snare ----------------------------------------------------------------
	// A tom's shell resonance fires the mid band on its own, so do not double it
	// up as a snare. A long bright tail means the mid energy is cymbal wash.
	const cymbalWash = f.brightTailMs > 150 && f.flux.high > f.flux.mid * 0.9;
	// Note: low-band energy looks like a tempting extra snare cue (a snare's
	// shell fundamental sits under 250 Hz where a hat has almost nothing), but in
	// a real groove the hats ring over the decaying kick, so it fires on lone
	// hats too. Measured on a kick/snare/hat loop it recovered 2 snares and
	// invented 5 — the flux comparison alone is the better trade.
	if (
		f.fired.mid &&
		!tom &&
		!cymbalWash &&
		f.mid > 0.03 &&
		f.flux.mid > f.flux.high * 0.75
	) {
		voices.push("snare");
	}

	// --- hats and cymbals -----------------------------------------------------
	// A snare is broadband and always spills upward, so a cymbal is only credited
	// when the high band moved comparably to the mid band. This deliberately errs
	// toward omitting a quiet closed hat under a snare rather than inventing one.
	if (f.fired.high && (!f.fired.mid || f.flux.high > f.flux.mid * 0.85)) {
		// Tail lengths measured from reference hits: closed hat ~45 ms, open hat
		// ~130 ms, ride ~200-220 ms, crash ~360-420 ms.
		if (f.brightTailMs > 330) voices.push("crash");
		else if (f.brightTailMs > 180) voices.push("ride");
		else if (f.brightTailMs > 90) voices.push("openhat");
		else voices.push("hihat");
	}

	if (voices.length === 0) {
		voices.push(f.high > f.mid ? "hihat" : f.low > f.mid ? "kick" : "snare");
	}
	return voices;
}

// ------------------------------------------------------------------ api --

export interface DetectDrumsOptions {
	sensitivity?: Sensitivity;
	onProgress?: (fraction: number) => void;
}

export interface AnalyzedOnset {
	timeSec: number;
	strength: number;
	features: OnsetFeatures;
	voices: DrumKey[];
}

/**
 * Detect drum hits in a mono buffer (see `decodeForTranscription`).
 *
 * One onset can yield several voices (kick + hi-hat); each becomes its own hit
 * at the same time, and the arranger stacks them into a chord.
 */
export function detectDrums(
	mono: AudioBuffer,
	options: DetectDrumsOptions = {},
): DrumHit[] {
	return analyzeOnsets(mono, options)
		.flatMap(({ timeSec, strength, voices }) =>
			voices.map((drum) => ({ timeSec, drum, strength })),
		)
		.sort((a, b) => a.timeSec - b.timeSec);
}

/**
 * The measurement stage on its own, with the features behind each decision.
 * Useful for tuning the classifier and for surfacing why a hit was labelled.
 */
export function analyzeOnsets(
	mono: AudioBuffer,
	options: DetectDrumsOptions = {},
): AnalyzedOnset[] {
	const source = mono.getChannelData(0);
	const sampleRate = mono.sampleRate;
	const binHz = sampleRate / FRAME;
	const sensitivity = options.sensitivity ?? "balanced";

	// Pad the front so a hit in the very first frames still has a preceding
	// frame to produce flux against.
	const data = new Float32Array(source.length + FRAME);
	data.set(source, FRAME);
	const padSec = FRAME / sampleRate;

	options.onProgress?.(0);
	const flux = bandFlux(data, binHz);
	options.onProgress?.(0.6);

	const perBand = {
		low: pickPeaks(flux.low, sensitivity),
		mid: pickPeaks(flux.mid, sensitivity),
		high: pickPeaks(flux.high, sensitivity),
	};
	const minGapFrames = Math.round((MIN_GAP_SEC * sampleRate) / HOP);
	const clusters = clusterPeaks(perBand, flux, minGapFrames);

	const analyzed = clusters.map((cluster, index) => {
		options.onProgress?.(0.6 + (0.4 * index) / Math.max(1, clusters.length));
		// The flux peak trails the attack by roughly half a frame.
		const timeSec = Math.max(
			0,
			(cluster.frame * HOP - HOP / 2) / sampleRate - padSec,
		);
		const features = describeOnset(data, cluster, binHz, sampleRate);
		return {
			timeSec,
			strength: Math.max(cluster.flux.low, cluster.flux.mid, cluster.flux.high),
			features,
			voices: classifyOnset(features),
		};
	});

	options.onProgress?.(1);
	return analyzed;
}
