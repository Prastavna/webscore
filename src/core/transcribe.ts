// Audio -> raw note events, via Spotify's Basic Pitch running in the browser.
//
// The model (~900 KB) is vendored in `public/models/basic-pitch/` and fetched on
// first use, so transcription needs no backend and no API key.

// Imported lazily: Basic Pitch pulls in TensorFlow.js (~2.5 MB), which would
// otherwise sit in the main bundle for every user who never transcribes.
import type { BasicPitch } from "@spotify/basic-pitch";

/** One transcribed note, before any quantization. */
export interface RawNote {
	startSec: number;
	endSec: number;
	midi: number;
	/** 0..1, from the model's confidence. */
	amplitude: number;
}

export type Sensitivity = "conservative" | "balanced" | "sensitive";

/**
 * Onset / frame confidence thresholds. Lower thresholds surface more notes at
 * the cost of spurious ones — the right setting depends on how clean the
 * recording is, so it is exposed in the UI.
 */
const THRESHOLDS: Record<
	Sensitivity,
	{ onset: number; frame: number; minFrames: number }
> = {
	conservative: { onset: 0.6, frame: 0.4, minFrames: 11 },
	balanced: { onset: 0.4, frame: 0.3, minFrames: 8 },
	sensitive: { onset: 0.25, frame: 0.22, minFrames: 5 },
};

export interface TranscribeOptions {
	sensitivity?: Sensitivity;
	/** Discard anything outside this sounding range (MIDI note numbers). */
	minMidi?: number;
	maxMidi?: number;
	onProgress?: (fraction: number) => void;
}

const MODEL_URL = `${import.meta.env.BASE_URL}models/basic-pitch/model.json`;

type BasicPitchModule = typeof import("@spotify/basic-pitch");

let libraryPromise: Promise<BasicPitchModule> | null = null;
let cachedModel: BasicPitch | null = null;

/**
 * Load the library once per session and reuse the model instance — both the
 * chunk download and the graph load are expensive.
 */
async function getLibrary(): Promise<{
	lib: BasicPitchModule;
	model: BasicPitch;
}> {
	if (!libraryPromise) libraryPromise = import("@spotify/basic-pitch");
	const lib = await libraryPromise;
	if (!cachedModel) cachedModel = new lib.BasicPitch(MODEL_URL);
	return { lib, model: cachedModel };
}

/** Warm the chunk and model ahead of a transcription run. */
export function preloadModel(): void {
	void getLibrary().catch(() => {
		// Preloading is best-effort; transcribe() surfaces any real failure.
	});
}

/**
 * Run the model over a 22050 Hz mono buffer (see `decodeForTranscription`).
 * Notes come back sorted by start time.
 */
export async function transcribe(
	mono: AudioBuffer,
	options: TranscribeOptions = {},
): Promise<RawNote[]> {
	const { onset, frame, minFrames } =
		THRESHOLDS[options.sensitivity ?? "balanced"];

	const { lib, model } = await getLibrary();

	const frames: number[][] = [];
	const onsets: number[][] = [];
	const contours: number[][] = [];

	await model.evaluateModel(
		mono,
		(f, o, c) => {
			frames.push(...f);
			onsets.push(...o);
			contours.push(...c);
		},
		(percent) => options.onProgress?.(percent),
	);

	const events = lib.noteFramesToTime(
		lib.addPitchBendsToNoteEvents(
			contours,
			lib.outputToNotesPoly(frames, onsets, onset, frame, minFrames),
		),
	);

	const min = options.minMidi ?? 0;
	const max = options.maxMidi ?? 127;

	return events
		.filter((e) => e.pitchMidi >= min && e.pitchMidi <= max)
		.map((e) => ({
			startSec: e.startTimeSeconds,
			endSec: e.startTimeSeconds + e.durationSeconds,
			midi: e.pitchMidi,
			amplitude: e.amplitude,
		}))
		.sort((a, b) => a.startSec - b.startSec || a.midi - b.midi);
}
