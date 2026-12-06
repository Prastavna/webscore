// Web Audio playback: Karplus-Strong plucked strings, an ADSR synth for
// pitched instruments, and a synthesized drum kit — plus whatever sampled kit
// a part has been given, which `core/soundbank.ts` loads and this schedules
// alongside its own voices. The synth stands in whenever a kit is not loaded,
// so a part always sounds even if the samples never arrive.
//
// Notes are scheduled just in time — a rolling lookahead window rather than the
// whole score up front. A ten-minute transcription is thousands of events, and
// building every node before the first note is due either delays the start or
// (worse) schedules the opening in the past, which garbles it. The window keeps
// the pre-roll small and constant no matter how long the score is.

import { performanceTotalTicks } from "./form";
import { type PlaybackKind, gmChannels } from "./instruments";
import { type Voice, programFor, voiceFor } from "./kits";
import { clampVolume, mixVelocity, partGain } from "./mix";
import { PPQ, type Score } from "./model";
import { performanceNotesForPart } from "./performance";
import { clampSpeed } from "./practice";
import { soundbank } from "./soundbank";

/** How long to wait for a blocked AudioContext before giving up on it. */
const RESUME_TIMEOUT_MS = 1000;

/** Pre-roll before the first note; enough to build the opening's nodes. */
const START_DELAY_S = 0.15;

/**
 * How far ahead of the clock notes are scheduled. Must comfortably exceed the
 * scheduling timer's period, including the ~1 s the browser throttles timers to
 * in a background tab. A hidden tab can be throttled far harder than that, so
 * `play` also flushes the whole remainder when the page is hidden.
 */
const LOOKAHEAD_S = 5;

/**
 * How a `play()` call ended.
 *
 * "superseded" means a stop, or a newer play, arrived while this one was still
 * getting ready — waiting on a blocked context or on a kit's samples. The call
 * that superseded it owns the transport now, so this one has nothing to report
 * and nothing to undo.
 */
export type PlayStatus = "started" | "blocked" | "empty" | "superseded";

/**
 * Somewhere other than this browser to play notes.
 *
 * The player knows nothing about Web MIDI — ports, permission and device ids
 * all belong to `core/midi.ts`. It knows only that something can be asked to
 * start and stop notes at given moments, which keeps the transport testable
 * and lets the same interface stand in for anything else later.
 *
 * Every `time` here is on `performance.now()`'s clock, not the audio clock.
 */
export interface MidiOut {
	/**
	 * How far ahead of when it should sound this destination wants a message,
	 * in seconds.
	 *
	 * A destination that compensates for its own hardware delay sends earlier
	 * than the note is due, and the transport has to start far enough ahead of
	 * the clock for "earlier" to still be in the future — otherwise the opening
	 * bar is handed over already late and arrives in a heap.
	 */
	leadSec(): number;
	/** Choose the sound a channel plays before anything is sent to it. */
	program(channel: number, program: number, time: number): void;
	noteOn(channel: number, midi: number, velocity: number, time: number): void;
	noteOff(channel: number, midi: number, time: number): void;
	/** Everything off and nothing pending: the transport stopped. */
	panic(): void;
}

/** The original recording, played in sync under the transcribed score. */
export interface AudioTrack {
	buffer: AudioBuffer;
	/** Seconds into the buffer that score tick 0 corresponds to. */
	offsetSec: number;
	/** Playback rate compensating a score tempo edited after transcription. */
	rate: number;
}

export interface PlayOptions {
	audio?: AudioTrack;
	/** First performance tick to sound. Defaults to the top. */
	startTick?: number;
	/** Performance tick to stop at. Ignored for a plain read (which runs to the end). */
	endTick?: number;
	/** Repeat the `startTick..endTick` span until stopped. */
	loop?: boolean;
	/** Playback speed, 0.5..1.2. Notation is untouched. */
	speed?: number;
	/** One bar of click before the first note. */
	countIn?: boolean;
	/** Click during playback. */
	metronome?: boolean;
	/** Master level, 0..1. */
	masterVolume?: number;
}

interface PendingNote {
	voice: Voice;
	midi: number;
	startTick: number;
	durTicks: number;
	/** How hard the note is struck, from its written dynamic and articulations. */
	velocity: number;
	/** Which MIDI channel this note belongs to when played out. */
	channel: number;
	/** The part's mixer level, 0..1. */
	gain: number;
}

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
	/** Master level, 0..1, applied on top of the fixed headroom. */
	private masterLevel = 1;

	private ensureCtx(): AudioContext {
		if (!this.ctx) {
			this.ctx = new AudioContext();
			this.master = this.ctx.createGain();
			this.master.gain.value = 0.5 * this.masterLevel;
			this.master.connect(this.ctx.destination);
		}
		// Sampled kits write to the master rather than to the per-playback bus:
		// they schedule into Web Audio through smplr, which is handed one output
		// at construction, so `stop()` silences them by asking them to stop
		// rather than by cutting the node they hang off.
		soundbank.attach(this.ctx, this.master as GainNode);
		return this.ctx;
	}

	/** Set the master level; applied immediately, including mid-playback. */
	setMasterVolume(level: number) {
		this.masterLevel = clampVolume(level);
		if (this.master) {
			const now = this.ctx?.currentTime ?? 0;
			this.master.gain.setTargetAtTime(0.5 * this.masterLevel, now, 0.01);
		}
	}

	/**
	 * Create and resume the context. Call from any user gesture (the app wires
	 * this to the first pointer/key event) so that by the time Play is pressed
	 * the context is already running — autoplay policy can otherwise leave it
	 * suspended, which plays back as silence.
	 */
	unlock(): void {
		const ctx = this.ensureCtx();
		if (ctx.state === "suspended") {
			void ctx.resume().catch(() => {
				// A later gesture (or play() itself) retries.
			});
		}
	}

	/** Per-playback bus so stop() can kill everything scheduled at once. */
	private bus: GainNode | null = null;
	private sourceNode: AudioBufferSourceNode | null = null;
	private onVisibility: (() => void) | null = null;

	/** Set only for the length of one `preview` call. See `out`. */
	private previewDest: AudioNode | null = null;

	/**
	 * Set only for the length of one scheduled note, to apply that part's mixer
	 * level without threading a destination through every synthesiser.
	 */
	private voiceGain: GainNode | null = null;

	/**
	 * Where the next scheduled node connects.
	 *
	 * A preview outranks the per-playback bus so a monitored keypress survives
	 * stop() — the note under your finger is not part of the score being played.
	 * Setting a field rather than threading a destination through all five
	 * schedulers is safe because `preview` sets and clears it inside one
	 * synchronous call, which no JIT-scheduled note can interleave with.
	 */
	private out(): AudioNode {
		this.ensureCtx();
		return (
			this.previewDest ??
			this.voiceGain ??
			this.bus ??
			(this.master as GainNode)
		);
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
			case 37: // cross-stick
				this.scheduleNoise(time, 0.04, "bandpass", 1800, 0.35);
				this.scheduleDrop(time, 500, 320, 0.05, 0.25);
				break;
			case 38: // snare
			case 40: // rimshot — same shell, tighter
				this.scheduleDrop(time, 220, 120, 0.15, 0.5);
				this.scheduleNoise(
					time,
					gmMidi === 40 ? 0.1 : 0.18,
					"highpass",
					1200,
					0.6,
				);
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
			case 57: // crash 2
				this.scheduleNoise(time, 1.2, "bandpass", 4500, 0.5);
				break;
			case 51: // ride
			case 59: // ride 2
				this.scheduleNoise(time, 0.7, "bandpass", 6500, 0.3);
				break;
			case 53: // ride bell
				this.scheduleNoise(time, 0.45, "bandpass", 5200, 0.45);
				this.scheduleDrop(time, 780, 740, 0.25, 0.2);
				break;
			case 52: // china
				this.scheduleNoise(time, 0.9, "bandpass", 3600, 0.45);
				break;
			case 55: // splash
				this.scheduleNoise(time, 0.4, "bandpass", 6000, 0.35);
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

	/**
	 * Sound one note in the part's own kit, or in the synth when that kit is
	 * not here to sound it.
	 *
	 * Deciding per note rather than per part is what makes a kit that finishes
	 * downloading mid-piece simply start being heard, instead of being ignored
	 * until the next Play.
	 */
	private scheduleVoice(
		voice: Voice,
		midi: number,
		time: number,
		seconds: number,
		velocity: number,
		gain = 1,
	) {
		const level = clampVolume(gain);
		if (level <= 0) return;
		if (
			soundbank.play(voice, midi, time, seconds, mixVelocity(velocity, level))
		)
			return;
		if (level === 1) {
			this.scheduleNote(voice.kind, midi, time, seconds);
			return;
		}
		// The built-in voices have fixed output levels, so the part's mixer is a
		// gain node in front of them. A sampled kit has no per-part node to hang
		// that on; its velocity already carries the level above.
		const ctx = this.ensureCtx();
		const node = ctx.createGain();
		node.gain.value = level;
		node.connect(this.out());
		this.voiceGain = node;
		try {
			this.scheduleNote(voice.kind, midi, time, seconds);
		} finally {
			this.voiceGain = null;
		}
		window.setTimeout(
			() => node.disconnect(),
			Math.max(0, time - ctx.currentTime + seconds + 2) * 1000,
		);
	}

	/** Gain the click hangs off, so stopping it silences what is already queued. */
	private clickBus: GainNode | null = null;
	private clickTimer: number | null = null;

	/** A short blip. Pitched up on the downbeat so bars are countable by ear. */
	private scheduleClick(time: number, accent: boolean) {
		const ctx = this.ensureCtx();
		if (!this.clickBus) {
			this.clickBus = ctx.createGain();
			this.clickBus.gain.value = 0.5;
			this.clickBus.connect(this.master as GainNode);
		}
		const osc = ctx.createOscillator();
		osc.type = "square";
		osc.frequency.value = accent ? 1600 : 1050;
		const gain = ctx.createGain();
		gain.gain.setValueAtTime(accent ? 0.32 : 0.2, time);
		gain.gain.exponentialRampToValueAtTime(0.001, time + 0.04);
		osc.connect(gain).connect(this.clickBus);
		osc.start(time);
		osc.stop(time + 0.05);
	}

	/**
	 * The audio clock and `performance.now()` are unrelated, and MIDI messages
	 * are stamped on the latter. `getOutputTimestamp` gives one instant read on
	 * both at once, which is what lets a beat scheduled in audio time be named
	 * as the moment a player heard it.
	 */
	private toPerformanceTime(contextTime: number): number {
		const ctx = this.ensureCtx();
		const stamp = ctx.getOutputTimestamp?.();
		if (
			stamp &&
			stamp.contextTime !== undefined &&
			stamp.performanceTime !== undefined
		) {
			return stamp.performanceTime + (contextTime - stamp.contextTime) * 1000;
		}
		// Both clocks read as close together as a single statement allows.
		return performance.now() + (contextTime - ctx.currentTime) * 1000;
	}

	/**
	 * Click `bars` bars, then resolve on the downbeat that follows.
	 *
	 * The resolved time is computed from the scheduled beat rather than from
	 * when the timer happened to fire, so timer jitter cannot shift a whole
	 * take off the grid — the caller learns exactly when beat one was heard.
	 */
	async countIn(
		tempo: number,
		beatsPerBar: number,
		bars: number,
		beatValue = 4,
	): Promise<{ performanceTime: number; contextTime: number }> {
		const ctx = this.ensureCtx();
		if (ctx.state !== "running") {
			await Promise.race([
				ctx.resume().catch(() => undefined),
				new Promise((resolve) => setTimeout(resolve, RESUME_TIMEOUT_MS)),
			]);
		}
		const scheduled = this.scheduleCountIn(tempo, beatsPerBar, bars, beatValue);
		await new Promise((resolve) =>
			setTimeout(
				resolve,
				Math.max(0, (scheduled.contextTime - ctx.currentTime) * 1000),
			),
		);
		return scheduled;
	}

	/** Schedule the count-in clicks and return the downbeat without waiting. */
	private scheduleCountIn(
		tempo: number,
		beatsPerBar: number,
		bars: number,
		beatValue: number,
	): { performanceTime: number; contextTime: number } {
		const ctx = this.ensureCtx();
		// A beat is the time signature's beat, not always a quarter. 6/8 counts
		// six eighths at twice the quarter-note rate, which is what a player
		// hears when the page says 6/8.
		const beatSec = (60 / tempo) * (4 / beatValue);
		// Enough pre-roll to build the first blip's nodes, as with playback.
		const origin = ctx.currentTime + START_DELAY_S;
		const beats = Math.max(0, Math.round(bars * beatsPerBar));
		for (let i = 0; i < beats; i++) {
			this.scheduleClick(origin + i * beatSec, i % beatsPerBar === 0);
		}
		const downbeat = origin + beats * beatSec;
		this.scheduleClick(downbeat, true);
		const performanceTime = this.toPerformanceTime(downbeat);
		return { performanceTime, contextTime: downbeat };
	}

	/**
	 * Keep clicking from `from` (a context time, usually a count-in's downbeat)
	 * until stopped. Beats are scheduled a window ahead, the way notes are, so a
	 * busy main thread cannot make the click itself uneven.
	 */
	startClick(
		tempo: number,
		beatsPerBar: number,
		from?: number,
		beatValue = 4,
		skipFirst = false,
	) {
		const ctx = this.ensureCtx();
		this.stopClick();
		const beatSec = (60 / tempo) * (4 / beatValue);
		const origin = from ?? ctx.currentTime + START_DELAY_S;
		let beat = 0;
		const pump = () => {
			const horizon = ctx.currentTime + 0.6;
			while (origin + beat * beatSec < horizon) {
				const time = origin + beat * beatSec;
				// A count-in already sounded its own downbeat.
				if (time > ctx.currentTime && (beat > 0 || !skipFirst)) {
					this.scheduleClick(time, beat % beatsPerBar === 0);
				}
				beat++;
			}
		};
		pump();
		this.clickTimer = window.setInterval(pump, 250);
	}

	/** Silence the click, including the beats already queued ahead of the clock. */
	stopClick() {
		if (this.clickTimer !== null) {
			clearInterval(this.clickTimer);
			this.clickTimer = null;
		}
		if (this.clickBus) {
			this.clickBus.disconnect();
			this.clickBus = null;
		}
	}

	/**
	 * Sound one note immediately, outside any transport playback.
	 *
	 * This is what makes a MIDI keyboard audible: the app's own synth stands in
	 * for the sound a controller without speakers cannot make on its own, using
	 * the same voice the part will play back with, so what you hear while
	 * entering notes is what you hear when you press Play.
	 *
	 * The note is given a fixed length rather than being held until key release.
	 * Every voice here already decays on its own — plucks ring off, the synth
	 * has a release, drums are one-shots — so a held key sounds like the
	 * instrument rather than like a stuck note, and no release plumbing is
	 * needed for the common case of playing at speed.
	 *
	 * `delaySec` holds the note back, which is how this stays in step with a
	 * module playing the same key: an outgoing message cannot be sent before
	 * the key is pressed, so where playback compensates by sending early,
	 * monitoring can only compensate by sounding late.
	 */
	preview(
		voice: Voice,
		midi: number,
		velocity = 100,
		seconds = 0.9,
		delaySec = 0,
	) {
		const ctx = this.ensureCtx();
		// A suspended context has a frozen clock, so scheduling against it is
		// silence. Nudge it and drop this note; the gesture that follows will have
		// woken it for the next one.
		if (ctx.state !== "running") {
			void ctx.resume().catch(() => undefined);
			return;
		}

		// A sampled kit was recorded at a range of levels and takes velocity
		// itself, so it needs none of the gain staging below.
		const time = ctx.currentTime + delaySec;
		if (soundbank.play(voice, midi, time, seconds, velocity)) return;

		// Velocity curve rather than a straight ratio: a linear map makes soft
		// playing inaudible long before the keybed thinks it is soft.
		const level = Math.min(1, Math.max(0.08, (velocity / 127) ** 1.5));
		const gain = ctx.createGain();
		gain.gain.value = level;
		gain.connect(this.master as GainNode);

		this.previewDest = gain;
		try {
			this.scheduleNote(voice.kind, midi, time, seconds);
		} finally {
			this.previewDest = null;
		}

		// Long enough to outlast the longest tail here (a 1.2 s crash).
		setTimeout(() => gain.disconnect(), (delaySec + seconds + 2) * 1000);
	}

	/** Bumped by every play()/stop() so a slow resume cannot schedule late. */
	private generation = 0;

	/** Every part's notes flattened and sorted, ready for the JIT scheduler. */
	private static flatten(score: Score): {
		pending: PendingNote[];
		totalTicks: number;
		channelVoices: { channel: number; program: number }[];
		kitIds: string[];
		audible: boolean;
	} {
		const pending: PendingNote[] = [];
		const channels = gmChannels(score.parts.map((p) => p.instrumentId));
		const channelVoices: { channel: number; program: number }[] = [];
		const kitIds: string[] = [];
		let audible = false;
		// The performance reading is the one source of truth: repeats, endings,
		// jumps, ties, dynamics and voices all arrive already merged. A bar that
		// is played twice contributes its notes twice.
		const totalTicks = performanceTotalTicks(score);
		score.parts.forEach((part, index) => {
			const gain = partGain(part, score);
			if (gain <= 0) return;
			audible = true;
			const voice = voiceFor(part.instrumentId, part.kitId);
			const channel = channels[index];
			kitIds.push(voice.kitId);
			// Programs are numbered from one in the table and from zero on the wire.
			channelVoices.push({
				channel,
				program: programFor(part.instrumentId, part.kitId) - 1,
			});
			for (const note of performanceNotesForPart(part, score)) {
				pending.push({
					voice,
					midi: note.midi,
					startTick: note.startTick,
					durTicks: note.durTicks,
					velocity: note.velocity,
					channel,
					gain,
				});
			}
		});
		pending.sort((a, b) => a.startTick - b.startTick);
		return { pending, totalTicks, channelVoices, kitIds, audible };
	}

	/** Where the score is played, or null for this browser's own synth. */
	private midiOut: MidiOut | null = null;

	/**
	 * Whether the built-in synth plays as well while a destination is set.
	 *
	 * Off by default, because two copies of a note a few milliseconds apart is
	 * usually a fault rather than a feature. On, for the rigs where it is the
	 * point: checking a module against the reference sound, or filling out a
	 * part the hardware has no voice for.
	 */
	private localWithMidi = false;

	/**
	 * Route playback to a MIDI destination, or back to the built-in synth.
	 *
	 * Switching away from a destination silences it first: its notes were
	 * scheduled by us, so leaving them ringing on someone's rack when the route
	 * changes is our doing to undo.
	 */
	setMidiOut(out: MidiOut | null) {
		if (this.midiOut && this.midiOut !== out) this.midiOut.panic();
		this.midiOut = out;
	}

	setLocalSound(on: boolean) {
		this.localWithMidi = on;
	}

	/**
	 * Play the score, optionally with the original recording underneath. onTick
	 * fires with the current tick position (for the playhead); onEnd when
	 * playback finishes or is stopped.
	 *
	 * "blocked" means the browser refused to start audio — the caller should
	 * surface that, since the alternative is silence with no explanation.
	 */
	async play(
		score: Score,
		onTick: (tick: number) => void,
		onEnd: () => void,
		options: PlayOptions = {},
	): Promise<PlayStatus> {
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
			if (generation !== this.generation) return "superseded";
		}
		if (ctx.state !== "running") {
			onEnd();
			return "blocked";
		}

		const { pending, totalTicks, channelVoices, kitIds } =
			Player.flatten(score);
		const speed = clampSpeed(options.speed ?? 1);
		const startTick = Math.max(0, Math.min(options.startTick ?? 0, totalTicks));
		const loopEnd = Math.max(
			startTick,
			Math.min(options.endTick ?? totalTicks, totalTicks),
		);
		const loop = options.loop === true && loopEnd > startTick;
		const endTick = loop ? loopEnd : totalTicks;
		const notes = pending.filter((note) => {
			if (note.startTick < startTick) return false;
			return !loop || note.startTick < endTick;
		});
		if (notes.length === 0 && !options.audio) {
			onEnd();
			return "empty";
		}

		// Get the samples in before the downbeat. A piece that opened on the
		// synth and swapped timbre once the kit landed would sound like a fault,
		// so the wait happens here, once, where it reads as loading. Kits that do
		// not make it inside the deadline simply play as the synth.
		await soundbank.warm(kitIds);
		if (generation !== this.generation) return "superseded";

		if (options.masterVolume !== undefined) {
			this.setMasterVolume(options.masterVolume);
		}

		this.bus = ctx.createGain();
		this.bus.connect(this.master as GainNode);

		// Speed scales the clock, not the notation: every tick keeps its written
		// place, and the scheduler simply reaches it sooner or later.
		const tps = (score.tempo / 60) * PPQ * speed;
		this.ticksPerSecond = tps;
		// Enough pre-roll to build the opening, and enough for a destination that
		// wants its messages early to still get them in the future. A count-in
		// provides its own runway, so the notes can follow it directly.
		let t0: number;
		if (options.countIn) {
			const count = this.scheduleCountIn(
				score.tempo * speed,
				score.timeSig.beats,
				1,
				score.timeSig.beatValue,
			);
			t0 = count.contextTime;
		} else {
			const preRoll = Math.max(
				START_DELAY_S,
				this.midiOut ? this.midiOut.leadSec() + START_DELAY_S : 0,
			);
			t0 = ctx.currentTime + preRoll;
		}
		this.startTime = t0;

		// The recording runs on the same bus, so stop() fades it with the notes.
		// A loop is score-side only; repeating a recording under it is a separate
		// feature, so play-along is left out of the loop rather than drifting.
		let finalTick = endTick;
		if (options.audio && !loop) {
			const { buffer, offsetSec, rate } = options.audio;
			const startSec = (startTick / tps) * rate;
			const bufferOffset = Math.max(
				0,
				Math.min(offsetSec + startSec, buffer.duration),
			);
			const src = ctx.createBufferSource();
			src.buffer = buffer;
			src.playbackRate.value = rate;
			const gain = ctx.createGain();
			gain.gain.value = 0.9;
			src.connect(gain).connect(this.bus);
			src.start(t0, bufferOffset);
			this.sourceNode = src;
			const remainingSec = Math.max(0, buffer.duration - bufferOffset) / rate;
			finalTick = Math.max(finalTick, startTick + remainingSec * tps);
		}

		// Both captured for this playback, so changing the route or the local
		// setting mid-piece cannot leave half the notes going somewhere nothing
		// will turn off, or half a phrase doubled and half not.
		const out = this.midiOut;
		const alsoLocal = !out || this.localWithMidi;
		if (out) {
			const startedAt = this.toPerformanceTime(t0);
			for (const voice of channelVoices) {
				out.program(voice.channel, voice.program, startedAt);
			}
		}

		// A count-in already sounded the downbeat; the playback click continues
		// from it without repeating that beat. Without a count-in, the click owns
		// the first beat too.
		if (options.metronome) {
			this.startClick(
				score.tempo * speed,
				score.timeSig.beats,
				t0,
				score.timeSig.beatValue,
				options.countIn === true,
			);
		}

		// JIT scheduling: keep a rolling window of nodes built ahead of the clock.
		// A loop repeats the same filtered list, cycle by cycle, rather than
		// asking the score to grow a second copy of itself.
		const loopTicks = loop ? endTick - startTick : 0;
		const loopSec = loopTicks > 0 ? loopTicks / tps : 0;
		let next = 0;
		let cycle = 0;

		const emit = (note: PendingNote, startSec: number, anchor: number) => {
			const seconds = note.durTicks / tps;
			if (out) {
				// Percussion ignores note length, and holding a kick for a whole
				// note on a module that does not is a stuck drum; give every hit
				// a short gate instead.
				const gate =
					note.voice.kind === "drums" ? Math.min(seconds, 0.1) : seconds;
				out.noteOn(
					note.channel,
					note.midi,
					mixVelocity(note.velocity, note.gain),
					anchor + startSec * 1000,
				);
				out.noteOff(note.channel, note.midi, anchor + (startSec + gate) * 1000);
			}
			if (alsoLocal) {
				this.scheduleVoice(
					note.voice,
					note.midi,
					t0 + startSec,
					seconds,
					note.velocity,
					note.gain,
				);
			}
		};

		const scheduleUntil = (untilSec: number) => {
			// Audio time and `performance.now()` run on different hardware clocks
			// and drift apart over a long piece, so the mapping between them is
			// taken again on every pump rather than once at the start.
			const anchor = out ? this.toPerformanceTime(t0) : 0;
			const relative = (note: PendingNote) =>
				(note.startTick - startTick) / tps;
			if (!loop) {
				while (next < notes.length && relative(notes[next]) <= untilSec) {
					const note = notes[next++];
					emit(note, relative(note), anchor);
				}
				return;
			}
			while (true) {
				const cycleStart = cycle * loopSec;
				if (cycleStart > untilSec) break;
				while (
					next < notes.length &&
					cycleStart + relative(notes[next]) <= untilSec
				) {
					const note = notes[next++];
					emit(note, cycleStart + relative(note), anchor);
				}
				if (next < notes.length) break;
				if (cycleStart + loopSec > untilSec) break;
				cycle++;
				next = 0;
			}
		};
		scheduleUntil(LOOKAHEAD_S);

		// Hidden tabs throttle timers hard enough to starve the window. A plain
		// read can be handed over in full; a loop must stay bounded, or it would
		// schedule forever.
		this.onVisibility = () => {
			if (!document.hidden) return;
			scheduleUntil(
				loop
					? Math.max(LOOKAHEAD_S, loopSec * 2 + 1)
					: Number.POSITIVE_INFINITY,
			);
		};
		document.addEventListener("visibilitychange", this.onVisibility);
		if (document.hidden) this.onVisibility();

		this.timer = window.setInterval(() => {
			const elapsed = ctx.currentTime - this.startTime;
			scheduleUntil(elapsed + LOOKAHEAD_S);
			const positionSec = loop
				? Math.max(0, elapsed) % Math.max(0.001, loopSec)
				: Math.max(0, elapsed);
			const tick = startTick + positionSec * tps;
			if (!loop && tick >= finalTick) {
				this.stop();
				onEnd();
			} else {
				onTick(Math.max(0, tick));
			}
		}, 30);

		return "started";
	}

	stop() {
		this.generation++;
		// The click is part of the transport, not a separate performance; every
		// stop silences it, including a stop triggered by reaching the end.
		this.stopClick();
		// A destination holds the rest of the piece already queued, so silencing
		// it is not optional — otherwise the module plays on after the app stops.
		this.midiOut?.panic();
		// Sampled notes are not on the playback bus that gets faded below; they
		// are voices smplr is holding, and it has to be asked to let them go.
		soundbank.stopAll();
		if (this.timer !== null) {
			window.clearInterval(this.timer);
			this.timer = null;
		}
		if (this.onVisibility) {
			document.removeEventListener("visibilitychange", this.onVisibility);
			this.onVisibility = null;
		}
		if (this.sourceNode) {
			// Stopping the source frees the decoded recording promptly; the bus
			// fade below covers the audible edge.
			const src = this.sourceNode;
			this.sourceNode = null;
			window.setTimeout(() => {
				try {
					src.stop();
				} catch {
					// Already stopped or never started; nothing to release.
				}
			}, 200);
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
