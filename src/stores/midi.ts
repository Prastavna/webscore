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
import { drumForDeviceNote, getInstrument } from "@/core/instruments";
import { type MidiDevice, type MidiStatus, midiIn } from "@/core/midi";
import { midiToName } from "@/core/pitch";
import { player } from "@/core/playback";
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
	/** Quantization resolution: 16 means nothing shorter than a sixteenth. */
	grid: Grid;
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
		status: midiIn.supported ? "idle" : "unsupported",
		devices: [],
		lastNote: "",
		held: [],
		stepEntry: true,
		monitor: true,
		octaveShift: 0,
		lastNoteAt: 0,
		wired: false,
		recording: false,
		grid: 16,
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
		/** Held notes as they will be written, which is what the rail names. */
		heldPitches: (state) =>
			state.held.map((m) => clampMidi(m + state.octaveShift * 12)),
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
			this.status = await midiIn.connect();

			if (this.status === "ready") {
				this.devices = midiIn.devices();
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

		/** Reconnect silently when the browser already remembers a yes. */
		async restore() {
			if (this.status !== "idle") return;
			if (await midiIn.alreadyPermitted()) await this.connect();
		},

		/** Arm a take. Nothing is captured until the first note actually lands. */
		startRecording() {
			if (!this.listening) return;
			this.takeStart = null;
			this.takeNotes = [];
			this.takeDrums = [];
			this.takeHeld = [];
			this.recording = true;
			useUiStore().announce("Recording. Play when you are ready.");
		},

		/** End the take, quantize it against the score's tempo, and write it in. */
		stopRecording() {
			if (!this.recording) return;
			this.recording = false;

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

			const events = eventsFromPerformance(this.takeNotes, this.takeDrums, {
				instrumentId: part.instrumentId,
				tempo: score.score.tempo,
				grid: this.grid,
			});
			const played = this.takeNotes.length + this.takeDrums.length;
			this.takeNotes = [];
			this.takeDrums = [];

			if (events.length === 0) {
				ui.announce("Nothing that was played fits this part.");
				return;
			}

			score.insertEvents(events);
			ui.announce(
				`${played} ${played === 1 ? "note" : "notes"} recorded into ${part.name}.`,
			);
		},

		toggleRecording() {
			if (this.recording) this.stopRecording();
			else this.startRecording();
		},

		setGrid(grid: Grid) {
			this.grid = grid;
		},

		/** Seconds since the first note of the take. */
		elapsed(time = performance.now()): number {
			return this.takeStart === null ? 0 : (time - this.takeStart) / 1000;
		},

		/**
		 * Sound one incoming note through the app's synth.
		 *
		 * The voice is the one the part being edited plays back with, so
		 * monitoring and playback agree — a note entered onto the guitar part
		 * sounds plucked while you enter it.
		 */
		sound(midi: number, velocity: number) {
			const part = useScoreStore().currentPart;
			const instr = getInstrument(part?.instrumentId ?? "");
			if (instr.playback === "drums") {
				// A pad with no voice on the staff writes nothing, so it makes no
				// sound either; hearing a hit that will not appear is a lie.
				const drum = drumForDeviceNote(midi);
				if (drum) player.preview("drums", drum.gmMidi, velocity);
				return;
			}
			player.preview(instr.playback, this.transposed(midi), velocity);
		},

		/** A device note as it will be written. Drum pads never come through here. */
		transposed(midi: number): number {
			return clampMidi(midi + this.octaveShift * 12);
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
			midiIn.disconnect();
			this.status = midiIn.supported ? "idle" : "unsupported";
			this.devices = [];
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

			midiIn.onDevices((devices) => {
				const ui = useUiStore();
				const before = new Set(
					this.devices.filter((d) => d.connected).map((d) => d.id),
				);
				this.devices = devices;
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

			midiIn.onNote((note) => {
				if (!note.on) {
					this.held = this.held.filter((m) => m !== note.midi);
					if (this.recording) this.closeHeldNote(note.midi, note.time);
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

				if (this.recording) {
					this.captureNote(note.midi, note.velocity, note.time);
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
