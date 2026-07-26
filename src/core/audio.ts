// Audio file decoding for transcription.
//
// Basic Pitch's `evaluateModel` throws unless the AudioBuffer is exactly
// 22050 Hz mono (its README claims it resamples internally; it does not), so
// everything here funnels into that one shape.

export const TRANSCRIBE_SAMPLE_RATE = 22050;

/** Files we hand to `decodeAudioData`. Support is ultimately browser-dependent. */
export const ACCEPTED_AUDIO_TYPES =
	".mp3,.wav,.ogg,.m4a,.flac,.aac,.webm,audio/*";

/** Beyond this the transcription pass gets slow enough to feel broken. */
export const MAX_AUDIO_SECONDS = 10 * 60;
export const MAX_AUDIO_BYTES = 60 * 1024 * 1024;

export interface DecodedAudio {
	/** Mono, 22050 Hz — ready for the model. */
	mono: AudioBuffer;
	/** Duration of the source file, in seconds. */
	durationSec: number;
	/** Normalised 0..1 envelope for the waveform preview. */
	peaks: number[];
}

/**
 * Decode, downmix and resample in one pass.
 *
 * `decodeAudioData` resamples to the context rate, so decoding straight into a
 * 22050 Hz context does most of the work; rendering through a 1-channel
 * destination handles the downmix (and re-rates any browser that decoded at the
 * file's native rate instead).
 */
export async function decodeForTranscription(
	file: File,
): Promise<DecodedAudio> {
	if (file.size > MAX_AUDIO_BYTES) {
		throw new Error(
			`File is ${(file.size / 1024 / 1024).toFixed(0)} MB — the limit is ${MAX_AUDIO_BYTES / 1024 / 1024} MB.`,
		);
	}

	const bytes = await file.arrayBuffer();
	const decoded = await new OfflineAudioContext(
		1,
		1,
		TRANSCRIBE_SAMPLE_RATE,
	).decodeAudioData(bytes);

	if (decoded.duration > MAX_AUDIO_SECONDS) {
		throw new Error(
			`Audio is ${formatDuration(decoded.duration)} — the limit is ${formatDuration(MAX_AUDIO_SECONDS)}.`,
		);
	}

	const mono = await toMono22050(decoded);
	return {
		mono,
		durationSec: decoded.duration,
		peaks: computePeaks(mono, 240),
	};
}

async function toMono22050(buffer: AudioBuffer): Promise<AudioBuffer> {
	if (
		buffer.numberOfChannels === 1 &&
		buffer.sampleRate === TRANSCRIBE_SAMPLE_RATE
	) {
		return buffer;
	}
	const frames = Math.max(
		1,
		Math.ceil(buffer.duration * TRANSCRIBE_SAMPLE_RATE),
	);
	const ctx = new OfflineAudioContext(1, frames, TRANSCRIBE_SAMPLE_RATE);
	const source = ctx.createBufferSource();
	source.buffer = buffer;
	source.connect(ctx.destination);
	source.start();
	return ctx.startRendering();
}

/** Peak amplitude per bin, normalised so the loudest bin is 1. */
function computePeaks(buffer: AudioBuffer, bins: number): number[] {
	const data = buffer.getChannelData(0);
	const per = Math.max(1, Math.floor(data.length / bins));
	const peaks: number[] = [];
	let loudest = 0;
	for (let i = 0; i < bins; i++) {
		let peak = 0;
		const start = i * per;
		for (let j = start; j < start + per && j < data.length; j++) {
			const v = Math.abs(data[j]);
			if (v > peak) peak = v;
		}
		peaks.push(peak);
		if (peak > loudest) loudest = peak;
	}
	return loudest > 0 ? peaks.map((p) => p / loudest) : peaks;
}

export function formatDuration(seconds: number): string {
	const total = Math.round(seconds);
	const m = Math.floor(total / 60);
	const s = total % 60;
	return `${m}:${s.toString().padStart(2, "0")}`;
}
