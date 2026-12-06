// What the app knows about MIDI hardware right now.
//
// The core module owns the ports; this store owns the story told about them —
// status, the device list, and the last key that arrived. That last one is the
// point of the whole first slice: a device that appears in a list may still be
// silent, and watching a note name change as you press keys is the only quick
// way to prove the cable, the channel and the permission all work.
import { defineStore } from "pinia";

import { type Grid, eventsFromPerformance } from "@/core/arrange";
import type { DrumHit } from "@/core/drums";
import { drumForDeviceNote, getDrum, getInstrument } from "@/core/instruments";
import { voiceFor } from "@/core/kits";
import { type MidiDevice, type MidiStatus, midiPorts } from "@/core/midi";
import { midiToName } from "@/core/pitch";
import { type MidiOut, player } from "@/core/playback";
import type { RawNote } from "@/core/transcribe";

import { useScoreStore } from "./score";
import { useUiStore } from "./ui";

/**
 * Notes struck within this window of each other are written as one chord.
 *
 * Two hands never land on the same millisecond, and a kick and a hi-hat played
 * together arrive a few milliseconds apart, so keying purely off overlap would
 * split them into two events. The window is short enough that a deliberate
 * flam still reads as two.
 */
const CHORD_WINDOW_MS = 45;

/**
 * What a footswitch or knob can be made to do.
 *
 * Deliberately small: these are the things worth reaching for without taking a
 * hand off the keys. Anything you can do while not playing belongs in the
 * command palette, where it is discoverable, rather than on a pedal nobody
 * else's rig has.
 */
/**
 * The quantization setting, which is a grid or the instruction to work one out.
 * `"auto"` is not a fourth grid: it resolves to one of the three at the end of
 * the take, once there is a performance to measure.
 */
export type GridSetting = Grid | "auto";

/** How a resolved grid is said out loud. */
const GRID_NAMES: Record<Grid, string> = {
	8: "eighths",
	12: "triplet eighths",
	16: "sixteenths",
	32: "thirty-seconds",
};

/**
 * The last take, kept raw after it has been written in.
 *
 * Quantization is a guess, and the only way to fix a wrong guess used to be
 * playing the whole thing again. Holding the performance itself makes every
 * reading revisable: the take can be requantized onto another grid, or its
 * detected tempo halved or doubled, and the events it wrote are swapped for
 * the new reading in place.
 */
export interface LastTake {
	notes: RawNote[];
	drums: DrumHit[];
	/** What the take wrote into the score, so a re-read can find and swap it. */
	eventIds: string[];
	partId: string;
	/** The tempo the current reading was written against. */
	tempo: number;
	/** Whether that tempo was read off the playing rather than off the score. */
	tempoDetected: boolean;
	/** The grid the current reading is quantized to. */
	grid: Grid;
}

/** Timers driving a raw-take audition. Module-level: they are not state. */
let auditionTimers: number[] = [];

export type CcAction =
	| "record"
	| "step-entry"
	| "monitor"
	| "click"
	| "octave-up"
	| "octave-down";

export const CC_ACTIONS: { id: CcAction; label: string }[] = [
	{ id: "record", label: "Start / stop recording" },
	{ id: "step-entry", label: "Write hits on / off" },
	{ id: "monitor", label: "Sound on / off" },
	{ id: "click", label: "Click on / off" },
	{ id: "octave-up", label: "Octave up" },
	{ id: "octave-down", label: "Octave down" },
];

/** The sustain pedal, which keeps its meaning unless deliberately rebound. */
const SUSTAIN_CC = 64;

/** Taps kept for the speed reading; enough to settle on, few enough to steer. */
const TAP_TEMPO_MAX = 12;

/** Stillness this long ends the tapping and reads the speed off it. */
const TAP_TEMPO_SETTLE_MS = 2000;

/** Taps the latency measurement collects before settling on a figure. */
const CALIBRATION_TAPS = 8;

/** Fewer taps than this and the measurement is a guess, not a reading. */
const CALIBRATION_MIN_TAPS = 4;

/**
 * A destination the player can send a whole score to.
 *
 * All-notes-off goes to every channel rather than the ones in use: a route can
 * be dropped mid-piece, and by then which channels were sounding is exactly
 * what we no longer know.
 */
function outputFor(
	deviceId: string,
	latencyMs: () => number = () => 0,
): MidiOut {
	// Read at send time, not captured: the figure is something you adjust by ear
	// while the piece is playing, and a route can outlive several attempts.
	const at = (time: number) => time - latencyMs();
	return {
		leadSec: () => latencyMs() / 1000,
		program: (channel, program, time) =>
			midiPorts.send(deviceId, [0xc0 | channel, program & 0x7f], at(time)),
		noteOn: (channel, midi, velocity, time) =>
			midiPorts.send(
				deviceId,
				[0x90 | channel, midi & 0x7f, velocity & 0x7f],
				at(time),
			),
		noteOff: (channel, midi, time) =>
			midiPorts.send(deviceId, [0x80 | channel, midi & 0x7f, 0], at(time)),
		panic: () => {
			// Drop what is queued first, or the notes still to come would arrive
			// after the silence and start the piece up again.
			midiPorts.clear(deviceId);
			for (let channel = 0; channel < 16; channel++) {
				midiPorts.send(deviceId, [0xb0 | channel, 123, 0]);
			}
		},
	};
}

/** Keep a transposed note inside the range MIDI can express. */
function clampMidi(midi: number): number {
	return Math.min(127, Math.max(0, midi));
}

/**
 * A note still held when recording stops is written as ending there, rather
 * than being thrown away — a player usually lets the last chord ring.
 */
interface HeldNote {
	/** As the device sent it, so a note-off still finds its note-on. */
	midi: number;
	/** Transposed, which is what actually gets written. See `octaveShift`. */
	pitch: number;
	startSec: number;
}

interface MidiState {
	status: MidiStatus;
	devices: MidiDevice[];
	/** Ports that can be played to, for the thru below. */
	outputs: MidiDevice[];
	/** Where incoming notes are echoed, or null to keep them in the browser. */
	outputId: string | null;
	/** Whether the built-in sounds play as well while an output is chosen. */
	alsoLocal: boolean;
	/**
	 * How long each output takes to make a sound, in milliseconds, by port id.
	 *
	 * Kept per port because it is a fact about the hardware, not about the
	 * session: a USB module and a soft synth on the same machine are different
	 * numbers, and swapping between them should not mean dialling it in again.
	 */
	outputLatency: Record<string, number>;
	/**
	 * Which inputs are listened to, by port id. Absent means yes: a device
	 * plugged in later should play, not be silently ignored.
	 */
	deviceEnabled: Record<string, boolean>;
	/** Only this channel is accepted. Zero means all sixteen. */
	channelFilter: number;
	/** Controller number to the action it fires. */
	ccBindings: Record<number, CcAction>;
	/** The action waiting to be attached to the next controller touched. */
	learning: CcAction | null;
	/** Last note-on, as "C4 · Keystation 49", or "" before anything is played. */
	lastNote: string;
	/** MIDI numbers currently held, so the panel can show a chord as it is held. */
	held: number[];
	/** Whether incoming notes are written into the score or only displayed. */
	stepEntry: boolean;
	/** Whether incoming notes are sounded through the app's own synth. */
	monitor: boolean;
	/**
	 * Octaves added to every pitched note, for controllers too short to reach
	 * the register being written. Drum pads are exempt: a kit's note numbers are
	 * a lookup table, not a keyboard, and shifting them lands on another voice.
	 */
	octaveShift: number;
	/** When the last note-on was written, for grouping near-simultaneous hits. */
	lastNoteAt: number;
	/** True once listeners are attached, so a second connect does not stack them. */
	wired: boolean;

	// ----- recording -----
	recording: boolean;
	/** True while the count-in is still clicking and nothing is being captured. */
	countingIn: boolean;
	/**
	 * Quantization resolution: 16 means nothing shorter than a sixteenth, and
	 * `"auto"` means read it off the take.
	 */
	grid: GridSetting;
	/**
	 * The last take, raw, plus what it was read as. Kept rather than only
	 * announced: a guess the app made about your playing should stay on screen,
	 * revisable, next to the controls that made it.
	 */
	lastTake: LastTake | null;
	/** True while the raw take is being played back for comparison. */
	auditioning: boolean;
	/** Whether a click runs under the take, and defines where its beats are. */
	click: boolean;
	/** True while the click runs on its own, for settling into a speed. */
	rehearsing: boolean;
	/** True while pad taps are being read as the click's speed. */
	tappingTempo: boolean;
	/** The taps so far, on `performance.now()`'s clock. */
	tapTimes: number[];
	/** Ends the tapping after a stretch of stillness. */
	tapTimer: number | null;
	/** Bars of clicking before capture starts. Zero still gives one downbeat. */
	countInBars: number;
	/**
	 * Milliseconds to pull every captured hit earlier.
	 *
	 * Between the key contact and the browser handing over the message there is
	 * a fixed delay, and a player hearing the click compensates for their own
	 * output latency on top of it. Both land the take consistently behind the
	 * beat, which is one number to subtract rather than a rhythm to fix by hand.
	 */
	latencyMs: number;
	/**
	 * True while the tap-along latency measurement runs. The latency figure is
	 * a number nobody knows by eye, so instead of asking for it on a slider the
	 * app plays the click, has the player tap along, and reads the median
	 * distance between tap and beat — which is exactly the error a take suffers.
	 */
	calibrating: boolean;
	/** Signed ms offsets of each calibration tap from its nearest click beat. */
	calibrationTaps: number[];
	/** The calibration downbeat on `performance.now()`'s clock. */
	calibrationStart: number | null;
	calibrationBeatSec: number;
	/** Settles the measurement even if the player stops tapping early. */
	calibrationTimer: number | null;
	/** True while the sustain pedal is down. */
	sustain: boolean;
	/** Notes whose note-off the pedal is holding open. */
	sustained: number[];
	/**
	 * Timestamp of the first note of the take, on `performance.now()`'s clock.
	 * Null until it arrives — the take starts when you play, not when you arm it,
	 * so there is no dead air to trim and no count-in to sit through.
	 */
	takeStart: number | null;
	/** Notes completed so far this take, in seconds from `takeStart`. */
	takeNotes: RawNote[];
	takeDrums: DrumHit[];
	/** Note-ons still waiting for their note-off. */
	takeHeld: HeldNote[];
}

export const useMidiStore = defineStore("midi", {
	state: (): MidiState => ({
		status: midiPorts.supported ? "idle" : "unsupported",
		devices: [],
		outputs: [],
		outputId: null,
		alsoLocal: false,
		outputLatency: {},
		deviceEnabled: {},
		channelFilter: 0,
		ccBindings: {},
		learning: null,
		lastNote: "",
		held: [],
		stepEntry: true,
		monitor: true,
		octaveShift: 0,
		lastNoteAt: 0,
		wired: false,
		recording: false,
		countingIn: false,
		grid: "auto",
		lastTake: null,
		auditioning: false,
		click: true,
		rehearsing: false,
		tappingTempo: false,
		tapTimes: [],
		tapTimer: null,
		countInBars: 1,
		latencyMs: 0,
		calibrating: false,
		calibrationTaps: [],
		calibrationStart: null,
		calibrationBeatSec: 0.5,
		calibrationTimer: null,
		sustain: false,
		sustained: [],
		takeStart: null,
		takeNotes: [],
		takeDrums: [],
		takeHeld: [],
	}),

	getters: {
		listening: (state) => state.status === "ready",
		/** Ports that are actually plugged in, which is what the rail counts. */
		connectedDevices: (state) => state.devices.filter((d) => d.connected),
		/** Notes captured so far, for the counter on the record button. */
		takeCount: (state) =>
			state.takeNotes.length + state.takeDrums.length + state.takeHeld.length,
		connectedOutputs: (state) => state.outputs.filter((d) => d.connected),
		/** The current output's figure, or zero when nothing is routed. */
		outputLatencyMs: (state) =>
			state.outputId ? (state.outputLatency[state.outputId] ?? 0) : 0,
		/**
		 * How long to hold a monitored note back so it lands with the module's.
		 *
		 * Only when both are sounding: on its own the built-in synth has nothing
		 * to line up with, and delaying it would just make the keyboard feel slow.
		 */
		localDelaySec(): number {
			return this.outputId && this.alsoLocal ? this.outputLatencyMs / 1000 : 0;
		},
		/** Inputs currently being listened to, which is not all that are plugged in. */
		activeDevices: (state) =>
			state.devices.filter(
				(d) => d.connected && state.deviceEnabled[d.id] !== false,
			),
		/** Held notes as they will be written, which is what the rail names. */
		heldPitches: (state) =>
			state.held.map((m) => clampMidi(m + state.octaveShift * 12)),
		/** The take card's sentence about the current reading. */
		takeSummary: (state) =>
			state.lastTake
				? `${state.lastTake.tempo} bpm, ${GRID_NAMES[state.lastTake.grid]}`
				: "",
	},

	actions: {
		/**
		 * Ask for MIDI access. The first call shows the browser's permission
		 * prompt, so this belongs on a button or a command, not on page load.
		 */
		async connect() {
			const ui = useUiStore();
			if (this.status === "unsupported") {
				ui.announce("This browser cannot use MIDI devices.");
				return;
			}
			if (this.status === "ready") return;

			this.status = "asking";
			// Connecting is a click, and a click is the only thing that can start
			// an AudioContext. Take it, or the first monitored note is silence.
			player.unlock();
			this.wire();
			this.status = await midiPorts.connect();

			if (this.status === "ready") {
				this.devices = midiPorts.devices();
				this.outputs = midiPorts.outputs();
				const count = this.connectedDevices.length;
				ui.announce(
					count === 0
						? "MIDI is on. No device is plugged in yet."
						: `MIDI is on. ${count} ${count === 1 ? "device" : "devices"} found: ${this.connectedDevices
								.map((d) => d.name)
								.join(", ")}.`,
				);
			} else if (this.status === "blocked") {
				ui.announce("MIDI access was refused by the browser.");
			}
		},

		/**
		 * Look again for devices.
		 *
		 * Ports are supposed to announce themselves as they come and go, and the
		 * list keeps itself current when they do. When they do not, the only
		 * evidence is a keyboard that is plugged in and absent from the list, and
		 * the fix has to be reachable without unplugging anything.
		 */
		refreshDevices() {
			if (!this.listening) return;
			// The device handler picks the new lists up, but assign as well: this
			// has to leave the rail right even if a port list arrives unchanged.
			midiPorts.rescan();
			this.devices = midiPorts.devices();
			this.outputs = midiPorts.outputs();
			const found = this.connectedDevices;
			useUiStore().announce(
				found.length === 0
					? "Looked again. Nothing is plugged in."
					: `${found.length} ${found.length === 1 ? "device" : "devices"} found: ${found
							.map((d) => d.name)
							.join(", ")}.`,
			);
		},

		/** Reconnect silently when the browser already remembers a yes. */
		async restore() {
			if (this.status !== "idle") return;
			if (await midiPorts.alreadyPermitted()) await this.connect();
		},

		/**
		 * Arm a take.
		 *
		 * With the click on, the click defines where the beats are and the take is
		 * anchored to its downbeat — otherwise you would be playing along to one
		 * grid while being written onto another. With it off, the old behaviour
		 * stands: nothing is captured until the first note lands, so there is no
		 * dead air to trim and no count-in to sit through.
		 */
		async startRecording() {
			if (!this.listening) return;
			// Arming a take mid-measurement means the measurement lost.
			if (this.calibrating) this.endCalibration();
			// The count-in brings its own click, and a half-read tap speed dies.
			this.stopRehearse();
			this.cancelTapTempo();
			// A new take supersedes the card; the old reading stands as written.
			this.stopAudition();
			this.lastTake = null;
			this.takeStart = null;
			this.takeNotes = [];
			this.takeDrums = [];
			this.takeHeld = [];
			this.sustained = [];
			this.recording = true;

			const ui = useUiStore();
			if (!this.click) {
				ui.announce("Recording. Play when you are ready.");
				return;
			}

			const score = useScoreStore();
			const { tempo, timeSig } = score.score;
			this.countingIn = true;
			ui.announce(
				this.countInBars > 0
					? `Counting in ${this.countInBars} ${this.countInBars === 1 ? "bar" : "bars"}.`
					: "Recording on the beat.",
			);

			// Notes played during the count-in are dropped rather than kept as a
			// pickup: the score starts at bar one and has no way to write anything
			// before it.
			const downbeat = await player.countIn(
				tempo,
				timeSig.beats,
				this.countInBars,
				timeSig.beatValue,
			);
			this.countingIn = false;
			// Stopped, or the ports went away, while the count-in was running.
			if (!this.recording) return;

			this.takeStart = downbeat.performanceTime;
			player.startClick(
				tempo,
				timeSig.beats,
				downbeat.contextTime,
				timeSig.beatValue,
				true,
			);
			ui.announce("Recording.");
		},

		/** End the take, quantize it against the score's tempo, and write it in. */
		stopRecording() {
			if (!this.recording) return;
			this.recording = false;
			player.stopClick();
			this.sustain = false;
			this.sustained = [];

			// Stopped before the count-in finished: there is nothing to write, and
			// saying so would be noise on top of a take that never started.
			if (this.countingIn) {
				this.countingIn = false;
				this.takeHeld = [];
				return;
			}

			const ui = useUiStore();
			const score = useScoreStore();
			const part = score.currentPart;

			// Anything still down ends here rather than being dropped.
			const endSec = this.elapsed();
			for (const note of this.takeHeld) {
				this.takeNotes.push({
					startSec: note.startSec,
					endSec: Math.max(note.startSec + 0.05, endSec),
					midi: note.pitch,
					amplitude: 0.8,
				});
			}
			this.takeHeld = [];

			if (!part || this.takeCount === 0) {
				ui.announce("Nothing was recorded.");
				return;
			}

			// Whether the tempo is a fact or a question.
			//
			// Under a click it is a fact: the player was following it, and measuring
			// them instead would answer with their own error. Free, it is a question
			// — but only worth asking of a score with nothing else in it, because a
			// take cannot re-time music that is already written. A second take joins
			// the piece the first one set.
			const detectTempo = !this.click && !score.hasNotes;

			const take = eventsFromPerformance(this.takeNotes, this.takeDrums, {
				instrumentId: part.instrumentId,
				tempo: detectTempo ? "detect" : score.score.tempo,
				grid: this.grid === "auto" ? "detect" : this.grid,
			});
			const played = this.takeNotes.length + this.takeDrums.length;

			if (take.events.length === 0) {
				this.takeNotes = [];
				this.takeDrums = [];
				ui.announce("Nothing that was played fits this part.");
				return;
			}

			score.insertEvents(take.events);
			// After the insert, and without a second snapshot: the insert's
			// entry already holds the old notes and tempo, so one undo puts
			// both back.
			if (detectTempo) score.setTempo(take.tempo, false);

			// The raw performance moves into the card rather than being dropped,
			// which is what lets a wrong reading be fixed without a replay.
			this.lastTake = {
				notes: this.takeNotes,
				drums: this.takeDrums,
				eventIds: take.events.map((e) => e.id),
				partId: part.id,
				tempo: take.tempo,
				tempoDetected: detectTempo,
				grid: take.grid,
			};
			this.takeNotes = [];
			this.takeDrums = [];

			const inferred = [
				detectTempo ? `${take.tempo} bpm` : null,
				this.grid === "auto" ? GRID_NAMES[take.grid] : null,
			].filter(Boolean);
			ui.announce(
				`${played} ${played === 1 ? "note" : "notes"} recorded into ${part.name}.` +
					(inferred.length > 0 ? ` Read as ${inferred.join(", ")}.` : ""),
			);
		},

		toggleRecording() {
			if (this.recording) this.stopRecording();
			else void this.startRecording();
		},

		setGrid(grid: GridSetting) {
			this.grid = grid;
		},

		/**
		 * Quantize the kept take again and swap the new reading into the score.
		 *
		 * `tempo` rescales what a beat is, which rewrites every note's length at
		 * once — the fix for a free take read at double or half speed. When the
		 * tempo moves, the caller passes `"auto"` for the grid: the sixteenths of
		 * the old tempo are the eighths of the new one, so a grid chosen earlier
		 * no longer means what it meant.
		 */
		rereadTake(grid: GridSetting, tempo?: number) {
			const take = this.lastTake;
			if (!take || this.recording) return;
			this.stopAudition();
			const ui = useUiStore();
			const score = useScoreStore();
			const part = score.score.parts.find((p) => p.id === take.partId);
			if (!part) {
				this.lastTake = null;
				ui.announce("The part this take was written into is gone.");
				return;
			}
			const reading = eventsFromPerformance(take.notes, take.drums, {
				instrumentId: part.instrumentId,
				tempo: tempo ?? take.tempo,
				grid: grid === "auto" ? "detect" : grid,
			});
			if (!score.replaceEvents(take.partId, take.eventIds, reading.events)) {
				// The passage has been edited since; re-reading over an edit made on
				// purpose would be worse than letting the card go.
				this.lastTake = null;
				ui.announce("The take has been edited, so it can't be re-read.");
				return;
			}
			// After the swap, without a second snapshot: the swap's entry holds
			// the old notes and tempo, so one undo puts both back.
			if (tempo !== undefined && take.tempoDetected) {
				score.setTempo(tempo, false);
			}
			take.eventIds = reading.events.map((e) => e.id);
			take.tempo = reading.tempo;
			take.grid = reading.grid;
			ui.announce(
				`Re-read as ${reading.tempo} bpm, ${GRID_NAMES[reading.grid]}.`,
			);
		},

		/** Halve or double a detected tempo — the octave the guesser can miss. */
		scaleTakeTempo(factor: 0.5 | 2) {
			const take = this.lastTake;
			if (!take?.tempoDetected) return;
			const tempo = Math.round(take.tempo * factor);
			if (tempo < 20 || tempo > 400) return;
			this.rereadTake("auto", tempo);
		},

		/**
		 * Play the take back as it was performed, not as it was written.
		 *
		 * The card's question is "did the app hear me right?", and answering it
		 * needs both halves: Play gives the quantized score, this gives the raw
		 * timing it was read from.
		 */
		auditionTake() {
			if (this.auditioning) {
				this.stopAudition();
				return;
			}
			const take = this.lastTake;
			if (!take || this.recording) return;
			const part = useScoreStore().score.parts.find(
				(p) => p.id === take.partId,
			);
			const voice = voiceFor(part?.instrumentId ?? "", part?.kitId);
			player.unlock();
			this.auditioning = true;
			let endSec = 0;
			const schedule = (atSec: number, fire: () => void) => {
				auditionTimers.push(window.setTimeout(fire, atSec * 1000));
				endSec = Math.max(endSec, atSec);
			};
			if (voice.kind === "drums") {
				for (const hit of take.drums) {
					const drum = getDrum(hit.drum);
					schedule(hit.timeSec, () =>
						player.preview(
							voice,
							drum.gmMidi,
							Math.max(20, Math.round(hit.strength * 127)),
						),
					);
				}
			} else {
				for (const note of take.notes) {
					schedule(note.startSec, () =>
						player.preview(
							voice,
							note.midi,
							Math.max(20, Math.round(note.amplitude * 127)),
							Math.max(0.15, note.endSec - note.startSec),
						),
					);
				}
			}
			schedule(endSec + 1, () => this.stopAudition());
		},

		stopAudition() {
			for (const timer of auditionTimers) clearTimeout(timer);
			auditionTimers = [];
			this.auditioning = false;
		},

		/** Close the card; the reading stands as written. */
		keepTake() {
			this.stopAudition();
			this.lastTake = null;
		},

		/** Throw the written reading away and arm another take. */
		retryTake() {
			const take = this.lastTake;
			if (!take || this.recording) return;
			this.stopAudition();
			useScoreStore().replaceEvents(take.partId, take.eventIds, []);
			this.lastTake = null;
			void this.startRecording();
		},

		setCountInBars(bars: number) {
			this.countInBars = Math.min(4, Math.max(0, Math.round(bars)));
		},

		setLatencyMs(ms: number) {
			this.latencyMs = Math.min(250, Math.max(0, Math.round(ms)));
		},

		/**
		 * Measure the input latency instead of asking for it to be dialled in.
		 *
		 * One bar of count-in, then a running click; the player taps any pad on
		 * the beats. Each tap is filed as its distance from the nearest beat, and
		 * the median becomes the latency setting. The median rather than the
		 * mean, because one stray tap while finding the groove should not drag
		 * the figure with it.
		 */
		async calibrateLatency() {
			if (!this.listening || this.recording || this.calibrating) return;
			// The measurement brings its own click and reads taps its own way.
			this.stopRehearse();
			this.cancelTapTempo();
			const ui = useUiStore();
			const { tempo, timeSig } = useScoreStore().score;
			this.calibrating = true;
			this.calibrationTaps = [];
			this.calibrationStart = null;
			this.calibrationBeatSec = 60 / tempo;
			ui.announce("One bar of click, then tap any pad on each beat.");

			const downbeat = await player.countIn(
				tempo,
				timeSig.beats,
				1,
				timeSig.beatValue,
			);
			// Cancelled, or the ports went away, while the count-in was running.
			if (!this.calibrating) return;
			this.calibrationStart = downbeat.performanceTime;
			player.startClick(
				tempo,
				timeSig.beats,
				downbeat.contextTime,
				timeSig.beatValue,
				true,
			);
			// Settle with whatever arrived once the window has clearly passed, so
			// a player who stops tapping is not left with a click running forever.
			this.calibrationTimer = window.setTimeout(
				() => this.finishCalibration(),
				(CALIBRATION_TAPS + 4) * this.calibrationBeatSec * 1000,
			);
		},

		/** One tap against the click, filed as its distance from the nearest beat. */
		captureCalibrationTap(time: number) {
			if (this.calibrationStart === null) return;
			const beats =
				(time - this.calibrationStart) / 1000 / this.calibrationBeatSec;
			// Earlier than half a beat before the downbeat is not a tap at it.
			if (beats < -0.5) return;
			const offset =
				(beats - Math.round(beats)) * this.calibrationBeatSec * 1000;
			this.calibrationTaps.push(offset);
			if (this.calibrationTaps.length >= CALIBRATION_TAPS) {
				this.finishCalibration();
			}
		},

		/** Tear the measurement down and hand back what was tapped. */
		endCalibration(): number[] {
			this.calibrating = false;
			player.stopClick();
			if (this.calibrationTimer !== null) {
				clearTimeout(this.calibrationTimer);
				this.calibrationTimer = null;
			}
			const taps = this.calibrationTaps;
			this.calibrationTaps = [];
			this.calibrationStart = null;
			return taps;
		},

		/** Stop measuring without touching the setting. */
		cancelCalibration() {
			if (!this.calibrating) return;
			this.endCalibration();
			useUiStore().announce("Stopped measuring. The latency is unchanged.");
		},

		finishCalibration() {
			if (!this.calibrating) return;
			const taps = this.endCalibration().sort((a, b) => a - b);
			const ui = useUiStore();
			if (taps.length < CALIBRATION_MIN_TAPS) {
				ui.announce("Too few taps to measure. The latency is unchanged.");
				return;
			}
			const median = taps[Math.floor(taps.length / 2)];
			// A negative median means tapping ahead of the click, and beat one is
			// as early as a take can be pulled — the same clamp `elapsed` applies.
			this.latencyMs = Math.min(250, Math.max(0, Math.round(median)));
			ui.announce(
				median < -5
					? "You tapped ahead of the click, so the latency stays at 0 ms."
					: `Input latency set to ${this.latencyMs} ms from your tapping.`,
			);
		},

		toggleClick() {
			this.click = !this.click;
			if (!this.click) this.stopRehearse();
			useUiStore().announce(
				this.click
					? "A click will play under the take."
					: "No click. The take starts on your first note.",
			);
		},

		/**
		 * Run the click on its own, to settle into a speed before recording.
		 *
		 * The click-on path is the one that never guesses the tempo, and this is
		 * what makes it comfortable to stay on: hear the speed, nudge it or tap
		 * a new one, and only arm a take once it feels like the music.
		 */
		toggleRehearse() {
			if (this.rehearsing) {
				this.stopRehearse();
				useUiStore().announce("The click stopped.");
				return;
			}
			if (this.recording || this.calibrating) return;
			const { tempo, timeSig } = useScoreStore().score;
			player.unlock();
			player.startClick(tempo, timeSig.beats, undefined, timeSig.beatValue);
			this.rehearsing = true;
			useUiStore().announce(
				`The click is running at ${tempo} bpm. Record when it feels right.`,
			);
		},

		stopRehearse() {
			if (!this.rehearsing) return;
			this.rehearsing = false;
			player.stopClick();
		},

		/** Set the click's speed, keeping a running click honest about it. */
		setClickTempo(bpm: number) {
			const score = useScoreStore();
			score.setTempo(bpm);
			if (this.rehearsing) {
				player.startClick(
					score.score.tempo,
					score.score.timeSig.beats,
					undefined,
					score.score.timeSig.beatValue,
				);
			}
		},

		/**
		 * Read the click's speed off a few taps instead of asking for a number.
		 *
		 * Nobody who needs this knows what bpm they want; everyone can tap the
		 * speed in their head. The median gap between taps becomes the tempo,
		 * and a stretch of stillness ends the reading.
		 */
		beginTapTempo() {
			if (this.tappingTempo) {
				this.cancelTapTempo();
				useUiStore().announce("Stopped. The speed is unchanged.");
				return;
			}
			if (!this.listening || this.recording || this.calibrating) return;
			this.tappingTempo = true;
			this.tapTimes = [];
			useUiStore().announce(
				"Tap any pad at the speed you want. Four taps will do.",
			);
		},

		captureTempoTap(time: number) {
			this.tapTimes.push(time);
			if (this.tapTimes.length > TAP_TEMPO_MAX) this.tapTimes.shift();
			if (this.tapTimer !== null) clearTimeout(this.tapTimer);
			this.tapTimer = window.setTimeout(
				() => this.finishTapTempo(),
				TAP_TEMPO_SETTLE_MS,
			);
		},

		cancelTapTempo() {
			this.tappingTempo = false;
			this.tapTimes = [];
			if (this.tapTimer !== null) {
				clearTimeout(this.tapTimer);
				this.tapTimer = null;
			}
		},

		finishTapTempo() {
			if (!this.tappingTempo) return;
			const taps = [...this.tapTimes];
			this.cancelTapTempo();
			const ui = useUiStore();
			// Two gaps is the least that can be called a speed rather than a gap.
			if (taps.length < 3) {
				ui.announce("Too few taps to read a speed. The click is unchanged.");
				return;
			}
			const gaps = taps
				.slice(1)
				.map((t, i) => t - taps[i])
				.sort((a, b) => a - b);
			const median = gaps[Math.floor(gaps.length / 2)];
			this.setClickTempo(Math.round(60000 / median));
			ui.announce(`The click is now ${useScoreStore().score.tempo} bpm.`);
		},

		/**
		 * Take the sustain pedal down or up.
		 *
		 * Down, a note-off is deferred rather than obeyed: the string is still
		 * ringing, and writing it as released the instant the finger lifts turns
		 * a pedalled chord into a row of staccato blips. Up, everything the pedal
		 * was holding ends at once, which is what the damper actually does.
		 */
		setSustain(down: boolean, time: number) {
			if (down === this.sustain) return;
			this.sustain = down;
			if (down) return;
			for (const midi of this.sustained) this.closeHeldNote(midi, time);
			this.sustained = [];
		},

		/** A panic message, or a device going away mid-phrase. */
		allNotesOff(time: number) {
			this.held = [];
			if (this.recording) {
				this.setSustain(false, time);
				// closeHeldNote splices what it finds, so drain rather than iterate.
				while (this.takeHeld.length > 0) {
					this.closeHeldNote(this.takeHeld[0].midi, time);
				}
			}
		},

		/**
		 * Seconds into the take, with the latency offset already taken off.
		 *
		 * Clamped at zero: a player leaning a hair ahead of the click produces a
		 * negative time, and beat one is as early as the score can express.
		 */
		elapsed(time = performance.now()): number {
			if (this.takeStart === null) return 0;
			const at = (time - this.takeStart) / 1000 - this.latencyMs / 1000;
			return Math.max(0, at);
		},

		/**
		 * Sound one incoming note through the app's synth.
		 *
		 * The voice is the one the part being edited plays back with, so
		 * monitoring and playback agree — a note entered onto the guitar part
		 * sounds plucked while you enter it.
		 */
		sound(midi: number, velocity: number) {
			// Routed to a module, the note is already on its way there; sounding it
			// here as well doubles it a few milliseconds out of phase, which is
			// wanted only when it is asked for.
			if (this.outputId && !this.alsoLocal) return;
			const part = useScoreStore().currentPart;
			const voice = voiceFor(part?.instrumentId ?? "", part?.kitId);
			if (voice.kind === "drums") {
				// A pad with no voice on the staff writes nothing, so it makes no
				// sound either; hearing a hit that will not appear is a lie.
				const drum = drumForDeviceNote(midi);
				if (drum) {
					player.preview(
						voice,
						drum.gmMidi,
						velocity,
						undefined,
						this.localDelaySec,
					);
				}
				return;
			}
			player.preview(
				voice,
				this.writtenMidi(midi),
				velocity,
				undefined,
				this.localDelaySec,
			);
		},

		/** A device note as it will be written. Drum pads never come through here. */
		transposed(midi: number): number {
			return clampMidi(midi + this.octaveShift * 12);
		},

		/**
		 * Whether a message from this device on this channel should be listened to.
		 *
		 * Two instruments on one computer is the case that needs this: a keyboard
		 * and a kit both send note-ons, and without a filter the kit's pads land
		 * in whichever part the cursor happens to be in.
		 */
		accepts(deviceId: string, channel: number): boolean {
			if (this.deviceEnabled[deviceId] === false) return false;
			return this.channelFilter === 0 || this.channelFilter === channel;
		},

		toggleDevice(deviceId: string) {
			const on = this.deviceEnabled[deviceId] !== false;
			this.deviceEnabled[deviceId] = !on;
			const name =
				this.devices.find((d) => d.id === deviceId)?.name ?? "That device";
			useUiStore().announce(on ? `${name} muted.` : `${name} listening.`);
		},

		setChannelFilter(channel: number) {
			this.channelFilter = Math.min(16, Math.max(0, Math.round(channel)));
			useUiStore().announce(
				this.channelFilter === 0
					? "Listening on every MIDI channel."
					: `Listening on MIDI channel ${this.channelFilter} only.`,
			);
		},

		/**
		 * Send everything that would have made a sound to a module instead.
		 *
		 * One setting covers both directions, because they are one question to
		 * the person asking it: the notes you play and the score you press Play
		 * on either come out of the computer or out of the rack, and having them
		 * disagree is a rig nobody asked for.
		 */
		setOutput(deviceId: string | null) {
			// Whatever the old port was holding down is not ours to leave ringing.
			if (this.outputId && this.outputId !== deviceId) {
				outputFor(this.outputId).panic();
			}
			this.outputId = deviceId;
			player.setMidiOut(
				deviceId ? outputFor(deviceId, () => this.outputLatencyMs) : null,
			);
			player.setLocalSound(this.alsoLocal);
			const name = this.outputs.find((d) => d.id === deviceId)?.name;
			useUiStore().announce(
				name
					? `The score and your playing go to ${name}.`
					: "Playing through this computer.",
			);
		},

		/** How long the chosen module takes to answer, measured by ear. */
		setOutputLatency(ms: number) {
			if (!this.outputId) return;
			this.outputLatency[this.outputId] = Math.min(
				250,
				Math.max(0, Math.round(ms)),
			);
		},

		/** Hear the built-in sounds alongside the module rather than instead of it. */
		toggleAlsoLocal() {
			this.alsoLocal = !this.alsoLocal;
			player.setLocalSound(this.alsoLocal);
			useUiStore().announce(
				this.alsoLocal
					? "The built-in sounds play alongside the MIDI output."
					: "Only the MIDI output sounds.",
			);
		},

		/** Pass one note on to the chosen output, if there is one. */
		echo(on: boolean, midi: number, velocity: number, channel: number) {
			if (!this.outputId) return;
			midiPorts.send(this.outputId, [
				(on ? 0x90 : 0x80) | ((channel - 1) & 0x0f),
				midi & 0x7f,
				velocity & 0x7f,
			]);
		},

		/**
		 * The number a device note is written and sounded as.
		 *
		 * A drum pad keeps its own number, since that number names a voice rather
		 * than a register; everything else takes the octave shift.
		 */
		writtenMidi(midi: number): number {
			const part = useScoreStore().currentPart;
			if (getInstrument(part?.instrumentId ?? "").playback === "drums") {
				return midi;
			}
			return this.transposed(midi);
		},

		/** Arm the next controller touched to fire `action`. */
		learn(action: CcAction | null) {
			this.learning = action;
			if (action) {
				useUiStore().announce(
					"Press the pedal or move the knob you want to use.",
				);
			}
		},

		bind(controller: number, action: CcAction) {
			this.ccBindings[controller] = action;
			this.learning = null;
			const label = CC_ACTIONS.find((a) => a.id === action)?.label ?? action;
			useUiStore().announce(`Controller ${controller} now does: ${label}.`);
		},

		unbind(controller: number) {
			delete this.ccBindings[controller];
		},

		runCcAction(action: CcAction) {
			if (action === "record") this.toggleRecording();
			else if (action === "step-entry") this.toggleStepEntry();
			else if (action === "monitor") this.toggleMonitor();
			else if (action === "click") this.toggleClick();
			else if (action === "octave-up") this.shiftOctave(1);
			else this.shiftOctave(-1);
		},

		toggleMonitor() {
			this.monitor = !this.monitor;
			useUiStore().announce(
				this.monitor
					? "MIDI notes are being played through the app."
					: "MIDI notes are silent.",
			);
		},

		/** Move the written register without moving your hands. */
		shiftOctave(delta: number) {
			const next = Math.min(3, Math.max(-3, this.octaveShift + delta));
			if (next === this.octaveShift) return;
			this.octaveShift = next;
			useUiStore().announce(
				next === 0
					? "MIDI notes are written at pitch."
					: `MIDI notes are written ${Math.abs(next)} ${
							Math.abs(next) === 1 ? "octave" : "octaves"
						} ${next > 0 ? "up" : "down"}.`,
			);
		},

		toggleStepEntry() {
			this.stepEntry = !this.stepEntry;
			useUiStore().announce(
				this.stepEntry
					? "MIDI notes are being written into the score."
					: "MIDI notes are shown but not written.",
			);
		},

		disconnect() {
			// Write out whatever was played before the ports go away.
			if (this.recording) this.stopRecording();
			if (this.calibrating) this.endCalibration();
			this.stopRehearse();
			this.cancelTapTempo();
			// Anything the module is still holding is ours to release.
			if (this.outputId) outputFor(this.outputId).panic();
			player.setMidiOut(null);
			midiPorts.disconnect();
			this.status = midiPorts.supported ? "idle" : "unsupported";
			this.devices = [];
			this.outputs = [];
			this.outputId = null;
			this.learning = null;
			this.held = [];
			this.lastNote = "";
			useUiStore().announce("MIDI input is off.");
		},

		/**
		 * Log one note-on into the take.
		 *
		 * Both a pitched note and a drum hit are recorded for every key, because
		 * which one gets used is decided at stop time by the part in the cursor —
		 * that way moving the cursor to the drum part after playing still writes
		 * the take as drums, and nothing has to be replayed.
		 */
		captureNote(midi: number, velocity: number, time: number) {
			if (this.takeStart === null) this.takeStart = time;
			const at = this.elapsed(time);

			this.takeHeld.push({ midi, pitch: this.transposed(midi), startSec: at });

			const drum = drumForDeviceNote(midi);
			if (drum) {
				this.takeDrums.push({
					timeSec: at,
					drum: drum.key,
					strength: velocity / 127,
				});
			}
		},

		/** Pair a note-off with its note-on and file the finished note. */
		closeHeldNote(midi: number, time: number) {
			const index = this.takeHeld.findIndex((n) => n.midi === midi);
			if (index === -1) return;
			const [held] = this.takeHeld.splice(index, 1);
			const endSec = this.elapsed(time);
			this.takeNotes.push({
				startSec: held.startSec,
				// A drum pad's note-off arrives instantly; give it a floor so the
				// quantizer sees a note rather than a zero-length blip.
				endSec: Math.max(held.startSec + 0.05, endSec),
				// The transpose in force when the key went down, not when it came
				// up, so changing octaves mid-take cannot bend a ringing note.
				midi: held.pitch,
				amplitude: 0.8,
			});
		},

		/** Attach the core listeners once; they outlive connect/disconnect cycles. */
		wire() {
			if (this.wired) return;
			this.wired = true;

			midiPorts.onDevices((ports) => {
				const ui = useUiStore();
				const before = new Set(
					this.devices.filter((d) => d.connected).map((d) => d.id),
				);
				const devices = ports.inputs;
				this.devices = devices;
				this.outputs = ports.outputs;
				// An output that has been unplugged is no longer a route.
				if (
					this.outputId &&
					!ports.outputs.some((d) => d.id === this.outputId && d.connected)
				) {
					this.outputId = null;
					player.setMidiOut(null);
					ui.announce("The MIDI output went away. Playing here instead.");
				}
				for (const device of devices) {
					if (device.connected && !before.has(device.id)) {
						ui.announce(`${device.name} connected.`);
					}
				}
				for (const device of devices) {
					if (!device.connected && before.has(device.id)) {
						ui.announce(`${device.name} disconnected.`);
						this.held = [];
					}
				}
			});

			midiPorts.onControl((control) => {
				if (!this.accepts(control.deviceId, control.channel)) return;

				// Learning binds on a press, not a release, so letting go of the
				// pedal you just assigned does not immediately fire it.
				if (this.learning && control.value >= 64) {
					this.bind(control.controller, this.learning);
					return;
				}

				const bound = this.ccBindings[control.controller];
				if (bound) {
					// Fire on the press only; a footswitch sends both edges and a
					// toggle bound to both would come back to where it started.
					if (control.value >= 64) this.runCcAction(bound);
					return;
				}

				// 64 is the sustain pedal everywhere, and a switch pedal reports its
				// two positions as 0 and 127; the halfway point is the convention
				// for the continuous ones.
				if (control.controller === SUSTAIN_CC) {
					this.setSustain(control.value >= 64, control.time);
					return;
				}
				// 120 is "all sound off", 123 "all notes off". Either way, nothing
				// on that device is still sounding.
				if (control.controller === 120 || control.controller === 123) {
					this.allNotesOff(control.time);
				}
			});

			midiPorts.onNote((note) => {
				if (!this.accepts(note.deviceId, note.channel)) return;
				// The thru carries the note as it will be written, so an external
				// module agrees with the app's own monitoring rather than sounding
				// an octave away from it. A note-off goes out even with monitoring
				// switched off mid-note, which is the difference between a silent
				// keyboard and a stuck one.
				if (!note.on || this.monitor) {
					this.echo(
						note.on,
						this.writtenMidi(note.midi),
						note.velocity,
						note.channel,
					);
				}

				if (!note.on) {
					this.held = this.held.filter((m) => m !== note.midi);
					if (!this.recording || this.countingIn) return;
					// The pedal holds the note open; it ends when the pedal lifts.
					if (this.sustain) {
						if (!this.sustained.includes(note.midi)) {
							this.sustained.push(note.midi);
						}
						return;
					}
					this.closeHeldNote(note.midi, note.time);
					return;
				}

				// Decided before the note joins `held`, so the first note of a chord
				// starts a new event and the rest merge into it.
				const now = Date.now();
				const chord =
					this.held.length > 0 && now - this.lastNoteAt < CHORD_WINDOW_MS;

				// `held` keeps device numbers, not transposed ones, so a note-off
				// still finds its note-on across a change of octave.
				if (!this.held.includes(note.midi)) this.held.push(note.midi);
				this.lastNote = `${midiToName(this.transposed(note.midi))} · ${note.deviceName}`;
				this.lastNoteAt = now;

				if (this.monitor) this.sound(note.midi, note.velocity);

				// A calibration tap is a measurement, not an entry: nothing is
				// written, whatever pad or key it landed on.
				if (this.calibrating) {
					this.captureCalibrationTap(note.time);
					return;
				}

				// Likewise a tempo tap: it names a speed, not a note.
				if (this.tappingTempo) {
					this.captureTempoTap(note.time);
					return;
				}

				if (this.recording) {
					// Re-striking a key the pedal is still holding ends the old note
					// there, rather than leaving two of the same pitch overlapping.
					if (this.sustained.includes(note.midi)) {
						this.closeHeldNote(note.midi, note.time);
						this.sustained = this.sustained.filter((m) => m !== note.midi);
					}
					if (!this.countingIn) {
						this.captureNote(note.midi, note.velocity, note.time);
					}
					return;
				}
				if (this.stepEntry) {
					useScoreStore().inputMidiNote(
						note.midi,
						chord,
						this.octaveShift * 12,
					);
				}
			});
		},
	},
});
