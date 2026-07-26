// Dependency-free Web Audio playback: Karplus-Strong plucked strings,
// ADSR synth for pitched instruments, synthesized drum kit.

import { type PlaybackKind, getInstrument } from "./instruments";
import { PPQ, type Score, eventTicks } from "./model";

/** How long to wait for a blocked AudioContext before giving up on it. */
const RESUME_TIMEOUT_MS = 1000;

function midiToFreq(midi: number): number {
	return 440 * 2 ** ((midi - 69) / 12);
}

/** Karplus-Strong plucked string rendered into a buffer. */
function pluckBuffer(
	ctx: AudioContext,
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

export class Player {
	private ctx: AudioContext | null = null;
	private master: GainNode | null = null;
	private pluckCache = new Map<string, AudioBuffer>();
	private timer: number | null = null;
	private startTime = 0;
	private ticksPerSecond = 0;

	private ensureCtx(): AudioContext {
		if (!this.ctx) {
			this.ctx = new AudioContext();
			this.master = this.ctx.createGain();
			this.master.gain.value = 0.5;
			this.master.connect(this.ctx.destination);
		}
		return this.ctx;
	}

	/** Per-playback bus so stop() can kill everything scheduled at once. */
	private bus: GainNode | null = null;

	private out(): AudioNode {
		this.ensureCtx();
		return this.bus ?? (this.master as GainNode);
	}

	private schedulePluck(midi: number, time: number, seconds: number) {
		const ctx = this.ensureCtx();
		const length = Math.min(seconds + 0.5, 3);
		const cacheKey = `${midi}:${length.toFixed(2)}`;
		let buf = this.pluckCache.get(cacheKey);
		if (!buf) {
			buf = pluckBuffer(ctx, midi, length);
			this.pluckCache.set(cacheKey, buf);
		}
		const src = ctx.createBufferSource();
		src.buffer = buf;
		const gain = ctx.createGain();
		gain.gain.setValueAtTime(0.8, time);
		gain.gain.setTargetAtTime(0, time + seconds, 0.08);
		src.connect(gain).connect(this.out());
		src.start(time);
		src.stop(time + length);
	}

	private scheduleSynth(midi: number, time: number, seconds: number) {
		const ctx = this.ensureCtx();
		const freq = midiToFreq(midi);
		const gain = ctx.createGain();
		gain.gain.setValueAtTime(0, time);
		gain.gain.linearRampToValueAtTime(0.25, time + 0.02);
		gain.gain.setTargetAtTime(0.18, time + 0.05, 0.1);
		gain.gain.setTargetAtTime(0, time + seconds, 0.06);
		gain.connect(this.out());
		for (const [type, mult, level] of [
			["triangle", 1, 1],
			["sine", 2, 0.3],
		] as const) {
			const osc = ctx.createOscillator();
			osc.type = type;
			osc.frequency.value = freq * mult;
			const g = ctx.createGain();
			g.gain.value = level;
			osc.connect(g).connect(gain);
			osc.start(time);
			osc.stop(time + seconds + 0.4);
		}
	}

	private noiseBuffer(): AudioBuffer {
		const ctx = this.ensureCtx();
		const n = ctx.sampleRate;
		const buf = ctx.createBuffer(1, n, ctx.sampleRate);
		const data = buf.getChannelData(0);
		for (let i = 0; i < n; i++) data[i] = Math.random() * 2 - 1;
		return buf;
	}

	private noise: AudioBuffer | null = null;

	private scheduleNoise(
		time: number,
		seconds: number,
		filterType: BiquadFilterType,
		freq: number,
		level: number,
	) {
		const ctx = this.ensureCtx();
		if (!this.noise) this.noise = this.noiseBuffer();
		const src = ctx.createBufferSource();
		src.buffer = this.noise;
		src.loop = true;
		const filter = ctx.createBiquadFilter();
		filter.type = filterType;
		filter.frequency.value = freq;
		const gain = ctx.createGain();
		gain.gain.setValueAtTime(level, time);
		gain.gain.exponentialRampToValueAtTime(0.001, time + seconds);
		src.connect(filter).connect(gain).connect(this.out());
		src.start(time);
		src.stop(time + seconds);
	}

	private scheduleDrop(
		time: number,
		from: number,
		to: number,
		seconds: number,
		level: number,
	) {
		const ctx = this.ensureCtx();
		const osc = ctx.createOscillator();
		osc.type = "sine";
		osc.frequency.setValueAtTime(from, time);
		osc.frequency.exponentialRampToValueAtTime(to, time + seconds);
		const gain = ctx.createGain();
		gain.gain.setValueAtTime(level, time);
		gain.gain.exponentialRampToValueAtTime(0.001, time + seconds);
		osc.connect(gain).connect(this.out());
		osc.start(time);
		osc.stop(time + seconds);
	}

	private scheduleDrum(gmMidi: number, time: number) {
		switch (gmMidi) {
			case 36: // kick
				this.scheduleDrop(time, 140, 45, 0.25, 1.0);
				break;
			case 38: // snare
				this.scheduleDrop(time, 220, 120, 0.15, 0.5);
				this.scheduleNoise(time, 0.18, "highpass", 1200, 0.6);
				break;
			case 42: // closed hat
				this.scheduleNoise(time, 0.06, "highpass", 7000, 0.4);
				break;
			case 46: // open hat
				this.scheduleNoise(time, 0.35, "highpass", 6000, 0.35);
				break;
			case 48: // hi tom
				this.scheduleDrop(time, 300, 180, 0.25, 0.7);
				break;
			case 45: // mid tom
				this.scheduleDrop(time, 220, 130, 0.3, 0.7);
				break;
			case 41: // floor tom
				this.scheduleDrop(time, 150, 80, 0.35, 0.8);
				break;
			case 49: // crash
				this.scheduleNoise(time, 1.2, "bandpass", 4500, 0.5);
				break;
			case 51: // ride
				this.scheduleNoise(time, 0.7, "bandpass", 6500, 0.3);
				break;
			default:
				this.scheduleNoise(time, 0.15, "highpass", 2000, 0.4);
		}
	}

	private scheduleNote(
		kind: PlaybackKind,
		midi: number,
		time: number,
		seconds: number,
	) {
		if (kind === "pluck") this.schedulePluck(midi, time, seconds);
		else if (kind === "drums") this.scheduleDrum(midi, time);
		else this.scheduleSynth(midi, time, seconds);
	}

	/** Bumped by every play()/stop() so a slow resume cannot schedule late. */
	private generation = 0;

	/**
	 * Play the score. onTick fires with the current tick position (for the
	 * playhead); onEnd when playback finishes or is stopped.
	 *
	 * Resolves false when the browser refused to start audio — the caller should
	 * surface that, since the alternative is silence with no explanation.
	 */
	async play(
		score: Score,
		onTick: (tick: number) => void,
		onEnd: () => void,
	): Promise<boolean> {
		this.stop();
		const generation = ++this.generation;
		const ctx = this.ensureCtx();

		// A suspended context has a frozen clock: `currentTime` stays at 0, so
		// scheduling against it silently puts every note on a clock that never
		// advances. Wait for the context to actually start before reading it.
		if (ctx.state !== "running") {
			// When autoplay policy blocks audio, resume() neither resolves nor
			// rejects — it stays pending until a user gesture arrives. Awaiting it
			// bare would hang playback forever, so race it against a deadline and
			// judge by the resulting state.
			await Promise.race([
				ctx.resume().catch(() => undefined),
				new Promise((resolve) => setTimeout(resolve, RESUME_TIMEOUT_MS)),
			]);
			// Superseded by another play() or a stop() while we were waiting.
			if (generation !== this.generation) return false;
		}
		if (ctx.state !== "running") {
			onEnd();
			return false;
		}

		this.bus = ctx.createGain();
		this.bus.connect(this.master as GainNode);

		this.ticksPerSecond = (score.tempo / 60) * PPQ;

		// Every note is scheduled up front, so the whole loop has to finish before
		// the first note is due — otherwise its start time is already in the past
		// and Web Audio fires it (and everything else behind schedule) at once,
		// which reads as a garbled or missing opening. Building ~1300 nodes for a
		// 1000-note score measured ~60 ms, so scale the lead with the work.
		const eventCount = score.parts.reduce(
			(total, part) => total + part.events.length,
			0,
		);
		const t0 = ctx.currentTime + Math.min(0.6, 0.12 + eventCount * 0.0004);
		this.startTime = t0;
		let totalTicks = 0;

		for (const part of score.parts) {
			const instr = getInstrument(part.instrumentId);
			let tick = 0;
			for (const event of part.events) {
				const ticks = eventTicks(event);
				if (!event.rest) {
					const time = t0 + tick / this.ticksPerSecond;
					const seconds = ticks / this.ticksPerSecond;
					for (const note of event.notes) {
						this.scheduleNote(instr.playback, note.midi, time, seconds);
					}
				}
				tick += ticks;
			}
			totalTicks = Math.max(totalTicks, tick);
		}

		if (totalTicks === 0) {
			onEnd();
			return false;
		}

		this.timer = window.setInterval(() => {
			const tick = (ctx.currentTime - this.startTime) * this.ticksPerSecond;
			if (tick >= totalTicks) {
				this.stop();
				onEnd();
			} else {
				onTick(Math.max(0, tick));
			}
		}, 30);

		return true;
	}

	stop() {
		this.generation++;
		if (this.timer !== null) {
			window.clearInterval(this.timer);
			this.timer = null;
		}
		if (this.ctx && this.bus) {
			// Fade the playback bus out fast, then disconnect everything on it.
			const bus = this.bus;
			this.bus = null;
			const now = this.ctx.currentTime;
			bus.gain.setTargetAtTime(0, now, 0.02);
			window.setTimeout(() => bus.disconnect(), 200);
		}
	}
}

export const player = new Player();
