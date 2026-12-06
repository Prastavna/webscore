// The built-in voices, scheduled against any audio context.
//
// The live player and the offline WAV renderer must sound the same. Keeping
// the Karplus-Strong pluck, the ADSR synth and the drum kit here means a mix
// exported to a file is made of the same nodes as the one heard in the page,
// rather than a second approximation that drifts when either is edited.

import type { PlaybackKind } from "./instruments";

function midiToFreq(midi: number): number {
	return 440 * 2 ** ((midi - 69) / 12);
}

/** Karplus-Strong plucked string rendered into a buffer. */
function pluckBuffer(
	ctx: BaseAudioContext,
	midi: number,
	seconds: number,
): AudioBuffer {
	const sr = ctx.sampleRate;
	const n = Math.floor(sr * seconds);
	const buf = ctx.createBuffer(1, n, sr);
	const data = buf.getChannelData(0);
	const period = Math.max(2, Math.round(sr / midiToFreq(midi)));
	const ring = new Float32Array(period);
	for (let i = 0; i < period; i++) ring[i] = Math.random() * 2 - 1;
	let idx = 0;
	for (let i = 0; i < n; i++) {
		const cur = ring[idx];
		const next = ring[(idx + 1) % period];
		ring[idx] = 0.997 * 0.5 * (cur + next);
		data[i] = cur;
		idx = (idx + 1) % period;
	}
	return buf;
}

export class SynthRenderer {
	private pluckCache = new Map<string, AudioBuffer>();
	private noise: AudioBuffer | null = null;

	constructor(private readonly ctx: BaseAudioContext) {}

	/** Sound one built-in note into `destination` at an absolute context time. */
	schedule(
		kind: PlaybackKind,
		midi: number,
		destination: AudioNode,
		time: number,
		seconds: number,
		gain = 1,
	) {
		if (kind === "pluck") this.pluck(midi, destination, time, seconds, gain);
		else if (kind === "drums") this.drum(midi, destination, time, gain);
		else this.synth(midi, destination, time, seconds, gain);
	}

	private pluck(
		midi: number,
		destination: AudioNode,
		time: number,
		seconds: number,
		gain: number,
	) {
		const length = Math.min(seconds + 0.5, 3);
		const cacheKey = `${midi}:${length.toFixed(2)}`;
		let buf = this.pluckCache.get(cacheKey);
		if (!buf) {
			buf = pluckBuffer(this.ctx, midi, length);
			this.pluckCache.set(cacheKey, buf);
		}
		const src = this.ctx.createBufferSource();
		src.buffer = buf;
		const level = this.ctx.createGain();
		level.gain.setValueAtTime(0.8 * gain, time);
		level.gain.setTargetAtTime(0, time + seconds, 0.08);
		src.connect(level).connect(destination);
		src.start(time);
		src.stop(time + length);
	}

	private synth(
		midi: number,
		destination: AudioNode,
		time: number,
		seconds: number,
		gain: number,
	) {
		const freq = midiToFreq(midi);
		const envelope = this.ctx.createGain();
		envelope.gain.setValueAtTime(0, time);
		envelope.gain.linearRampToValueAtTime(0.25 * gain, time + 0.02);
		envelope.gain.setTargetAtTime(0.18 * gain, time + 0.05, 0.1);
		envelope.gain.setTargetAtTime(0, time + seconds, 0.06);
		envelope.connect(destination);
		for (const [type, mult, level] of [
			["triangle", 1, 1],
			["sine", 2, 0.3],
		] as const) {
			const osc = this.ctx.createOscillator();
			osc.type = type;
			osc.frequency.value = freq * mult;
			const partial = this.ctx.createGain();
			partial.gain.value = level;
			osc.connect(partial).connect(envelope);
			osc.start(time);
			osc.stop(time + seconds + 0.4);
		}
	}

	private noiseBuffer(): AudioBuffer {
		if (this.noise) return this.noise;
		const n = this.ctx.sampleRate;
		const buf = this.ctx.createBuffer(1, n, this.ctx.sampleRate);
		const data = buf.getChannelData(0);
		for (let i = 0; i < n; i++) data[i] = Math.random() * 2 - 1;
		this.noise = buf;
		return buf;
	}

	private scheduleNoise(
		destination: AudioNode,
		time: number,
		seconds: number,
		filterType: BiquadFilterType,
		freq: number,
		level: number,
	) {
		const src = this.ctx.createBufferSource();
		src.buffer = this.noiseBuffer();
		src.loop = true;
		const filter = this.ctx.createBiquadFilter();
		filter.type = filterType;
		filter.frequency.value = freq;
		const gain = this.ctx.createGain();
		gain.gain.setValueAtTime(level, time);
		gain.gain.exponentialRampToValueAtTime(0.001, time + seconds);
		src.connect(filter).connect(gain).connect(destination);
		src.start(time);
		src.stop(time + seconds);
	}

	private drop(
		destination: AudioNode,
		time: number,
		from: number,
		to: number,
		seconds: number,
		level: number,
	) {
		const osc = this.ctx.createOscillator();
		osc.type = "sine";
		osc.frequency.setValueAtTime(from, time);
		osc.frequency.exponentialRampToValueAtTime(to, time + seconds);
		const gain = this.ctx.createGain();
		gain.gain.setValueAtTime(level, time);
		gain.gain.exponentialRampToValueAtTime(0.001, time + seconds);
		osc.connect(gain).connect(destination);
		osc.start(time);
		osc.stop(time + seconds);
	}

	private drum(
		gmMidi: number,
		destination: AudioNode,
		time: number,
		gain: number,
	) {
		const noise = (
			seconds: number,
			filter: BiquadFilterType,
			freq: number,
			level: number,
		) =>
			this.scheduleNoise(
				destination,
				time,
				seconds,
				filter,
				freq,
				level * gain,
			);
		const drop = (from: number, to: number, seconds: number, level: number) =>
			this.drop(destination, time, from, to, seconds, level * gain);
		switch (gmMidi) {
			case 36: // kick
				drop(140, 45, 0.25, 1);
				break;
			case 37: // cross-stick
				noise(0.04, "bandpass", 1800, 0.35);
				drop(500, 320, 0.05, 0.25);
				break;
			case 38: // snare
			case 40: // rimshot — same shell, tighter
				drop(220, 120, 0.15, 0.5);
				noise(gmMidi === 40 ? 0.1 : 0.18, "highpass", 1200, 0.6);
				break;
			case 42: // closed hat
				noise(0.06, "highpass", 7000, 0.4);
				break;
			case 46: // open hat
				noise(0.35, "highpass", 6000, 0.35);
				break;
			case 48: // hi tom
				drop(300, 180, 0.25, 0.7);
				break;
			case 45: // mid tom
				drop(220, 130, 0.3, 0.7);
				break;
			case 41: // floor tom
				drop(150, 80, 0.35, 0.8);
				break;
			case 49: // crash
			case 57: // crash 2
				noise(1.2, "bandpass", 4500, 0.5);
				break;
			case 51: // ride
			case 59: // ride 2
				noise(0.7, "bandpass", 6500, 0.3);
				break;
			case 53: // ride bell
				noise(0.45, "bandpass", 5200, 0.45);
				drop(780, 740, 0.25, 0.2);
				break;
			case 52: // china
				noise(0.9, "bandpass", 3600, 0.45);
				break;
			case 55: // splash
				noise(0.4, "bandpass", 6000, 0.35);
				break;
			default:
				noise(0.15, "highpass", 2000, 0.4);
		}
	}
}
