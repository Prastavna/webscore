// Render a score to WAV offline.
//
// This is not a recording of the page: it builds a second graph in an
// OfflineAudioContext and lets the browser run it faster than real time. The
// built-in voices come from `core/synth.ts`, the same code the live player
// uses; sampled kits are loaded through smplr against that offline context and
// fall back to the synth when a sample cannot be fetched. The result is a
// 16-bit stereo WAV, the format every DAW and phone accepts.

import {
	CacheStorage,
	DrumAbuse,
	DrumMachine,
	SampleLoader,
	Scheduler,
	type Smplr,
	Soundfont,
	audioBufferToWav16,
} from "smplr";

import { performanceTotalTicks } from "./form";
import { drumByMidi } from "./instruments";
import { type Voice, getKit, voiceFor } from "./kits";
import { partGain, partIsAudible } from "./mix";
import { type Part, type Score, PPQ } from "./model";
import { performanceNotesForPart } from "./performance";
import { SynthRenderer } from "./synth";

/** Same trick as the live sound bank: every note goes straight to Web Audio. */
const NEVER_QUEUE_MS = 24 * 60 * 60 * 1000;
const DEFAULT_SAMPLE_RATE = 44_100;
const DEFAULT_TAIL_SECONDS = 2;

export interface WavExportOptions {
	sampleRate?: number;
	/** Tail after the last written tick, so a crash or release is not clipped. */
	tailSeconds?: number;
	/** Render each part separately instead of one mix. */
	stems?: boolean;
	/** 0..1, with a short stage label for the dialog. */
	onProgress?: (progress: number, stage: string) => void;
	signal?: AbortSignal;
}

export interface RenderedWav {
	blob: Blob;
	filename: string;
	duration: number;
	/** The part this stem came from; absent on the mix. */
	partName?: string;
}

/** Seconds of written performance, before the release tail. */
export function scoreDurationSeconds(score: Score): number {
	const ticks = performanceTotalTicks(score);
	const ticksPerSecond = (score.tempo / 60) * PPQ;
	return ticksPerSecond > 0 ? ticks / ticksPerSecond : 0;
}

/** A safe download name, from the title and an optional part name. */
export function wavFilename(score: Score, partName?: string): string {
	const title =
		score.title
			.replace(/[^\w\- ]+/g, "")
			.trim()
			.replace(/\s+/g, "-") || "score";
	if (!partName) return `${title}.wav`;
	const part =
		partName
			.replace(/[^\w\- ]+/g, "")
			.trim()
			.replace(/\s+/g, "-") || "part";
	return `${title}-${part}.wav`;
}

function cancelled(signal: AbortSignal | undefined): boolean {
	return signal?.aborted === true;
}

function throwIfCancelled(signal: AbortSignal | undefined): void {
	if (cancelled(signal))
		throw new DOMException("Export cancelled.", "AbortError");
}

/**
 * Stop waiting for a render when the signal aborts.
 *
 * `OfflineAudioContext.startRendering()` has no abort method, so the browser
 * finishes the work in the background; this rejects the promise the UI is
 * awaiting instead of leaving Cancel inert until the whole render completes.
 * No blob is created for an aborted run.
 */
function withAbort<T>(
	work: Promise<T>,
	signal: AbortSignal | undefined,
): Promise<T> {
	if (!signal) return work;
	if (signal.aborted) {
		return Promise.reject(new DOMException("Export cancelled.", "AbortError"));
	}
	return new Promise<T>((resolve, reject) => {
		const onAbort = () =>
			reject(new DOMException("Export cancelled.", "AbortError"));
		signal.addEventListener("abort", onAbort, { once: true });
		work.then(
			(value) => {
				signal.removeEventListener("abort", onAbort);
				resolve(value);
			},
			(error: unknown) => {
				signal.removeEventListener("abort", onAbort);
				reject(error);
			},
		);
	});
}

interface LoadedKit {
	player: Smplr;
	voice: Voice;
}

/**
 * Build an offline sampled instrument, or return null so the caller can use
 * the built-in synth.
 *
 * A kit that cannot be fetched — offline with an empty cache, a host that
 * dropped — is not a failed export; it is the same "sing with the synth"
 * fallback the live player uses.
 */
async function loadOfflineKit(
	ctx: OfflineAudioContext,
	voice: Voice,
	destination: AudioNode,
	onProgress: ((progress: number, stage: string) => void) | undefined,
): Promise<LoadedKit | null> {
	const kit = getKit(voice.kitId);
	if (kit.source.engine === "builtin") return null;
	const storage = CacheStorage("webscore-samples");
	const loader = SampleLoader(ctx, { storage });
	const scheduler = Scheduler(ctx, { lookaheadMs: NEVER_QUEUE_MS });
	const shared = {
		destination,
		loader,
		scheduler,
		storage,
		onLoadProgress: ({ loaded, total }: { loaded: number; total: number }) => {
			onProgress?.(total > 0 ? loaded / total : 0, `Loading ${kit.name}`);
		},
	};
	try {
		let player: Smplr;
		switch (kit.source.engine) {
			case "soundfont":
				player = Soundfont(ctx, {
					...shared,
					instrument: kit.source.instrument,
					kit: "FluidR3_GM",
				});
				break;
			case "drum-machine":
				player = DrumMachine(ctx, {
					...shared,
					instrument: kit.source.machine,
				});
				break;
			case "drum-abuse":
				player = DrumAbuse(ctx, {
					...shared,
					source: { kind: "machine", machine: kit.source.machine },
				});
				break;
			default:
				return null;
		}
		await player.ready;
		return { player, voice };
	} catch {
		return null;
	}
}

/** Schedule one part's notes, sampled where possible and synthesized otherwise. */
async function schedulePart(
	ctx: OfflineAudioContext,
	score: Score,
	part: Part,
	destination: AudioNode,
	synth: SynthRenderer,
	ticksPerSecond: number,
	onProgress: ((progress: number, stage: string) => void) | undefined,
): Promise<void> {
	const voice = voiceFor(part.instrumentId, part.kitId);
	const loaded = await loadOfflineKit(ctx, voice, destination, onProgress);
	const kit = getKit(voice.kitId);
	for (const note of performanceNotesForPart(part, score)) {
		const time = note.startTick / ticksPerSecond;
		const seconds = note.durTicks / ticksPerSecond;
		if (loaded) {
			if (voice.kind === "drums") {
				const drum = drumByMidi(note.midi);
				const sample = drum && kit.drumVoices?.[drum.key];
				if (sample) {
					loaded.player.start({ note: sample, time, velocity: note.velocity });
					continue;
				}
			} else {
				loaded.player.start({
					note: note.midi,
					time,
					duration: seconds,
					velocity: note.velocity,
				});
				continue;
			}
		}
		synth.schedule(voice.kind, note.midi, destination, time, seconds, 1);
	}
}

async function renderParts(
	score: Score,
	parts: Part[],
	options: WavExportOptions,
	ticksPerSecond: number,
): Promise<AudioBuffer> {
	const sampleRate = options.sampleRate ?? DEFAULT_SAMPLE_RATE;
	const duration =
		scoreDurationSeconds(score) + (options.tailSeconds ?? DEFAULT_TAIL_SECONDS);
	const ctx = new OfflineAudioContext(
		2,
		Math.max(1, Math.ceil(duration * sampleRate)),
		sampleRate,
	);
	const master = ctx.createGain();
	master.gain.value = 0.5 * (score.masterVolume ?? 1);
	master.connect(ctx.destination);
	const synth = new SynthRenderer(ctx);

	for (const part of parts) {
		if (!partIsAudible(part, score)) continue;
		const gain = partGain(part, score);
		if (gain <= 0) continue;
		const bus = ctx.createGain();
		bus.gain.value = gain;
		bus.connect(master);
		await schedulePart(
			ctx,
			score,
			part,
			bus,
			synth,
			ticksPerSecond,
			options.onProgress,
		);
		throwIfCancelled(options.signal);
	}

	options.onProgress?.(0.9, "Rendering");
	return withAbort(ctx.startRendering(), options.signal);
}

/**
 * Render one mix, or one file per audible part when `stems` is set.
 *
 * The caller owns the download. Progress is reported as a fraction plus a
 * short stage name; an aborted signal stops before a blob is made.
 */
export async function renderScoreToWav(
	score: Score,
	options: WavExportOptions = {},
): Promise<RenderedWav[]> {
	const ticksPerSecond = (score.tempo / 60) * PPQ;
	const duration =
		scoreDurationSeconds(score) + (options.tailSeconds ?? DEFAULT_TAIL_SECONDS);
	if (ticksPerSecond <= 0 || duration <= 0) {
		throw new Error("This score has nothing to render.");
	}
	throwIfCancelled(options.signal);

	const audible = score.parts.filter((part) => partIsAudible(part, score));
	if (audible.length === 0) {
		throw new Error("Every part is muted.");
	}

	if (!options.stems) {
		const buffer = await renderParts(score, audible, options, ticksPerSecond);
		throwIfCancelled(options.signal);
		options.onProgress?.(1, "Encoding");
		return [
			{
				blob: audioBufferToWav16(buffer),
				filename: wavFilename(score),
				duration,
			},
		];
	}

	const out: RenderedWav[] = [];
	for (let i = 0; i < audible.length; i++) {
		throwIfCancelled(options.signal);
		const part = audible[i];
		options.onProgress?.(i / audible.length, `Rendering ${part.name}`);
		const buffer = await renderParts(score, [part], options, ticksPerSecond);
		options.onProgress?.((i + 1) / audible.length, "Encoding");
		out.push({
			blob: audioBufferToWav16(buffer),
			filename: wavFilename(score, part.name),
			duration,
			partName: part.name,
		});
	}
	return out;
}
