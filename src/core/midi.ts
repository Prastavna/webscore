// Web MIDI ports, kept behind one small surface.
//
// This layer only knows about hardware: which ports exist, whether they are
// still plugged in, what bytes arrive on them, and what can be sent back. It
// deliberately says nothing about the score, so note entry, recording and
// routing all sit on top of `onNote` without this file learning about parts,
// durations or the cursor.
//
// It also decides nothing about which traffic counts. Filtering by device and
// channel is a preference — two people with the same rig want it set
// differently — so ports report everything and the store decides what to keep.
//
// Two things make the browser API awkward enough to wrap. Access is asynchronous
// and permission-gated, so every caller would otherwise repeat the same
// try/catch; and ports come and go while the page is open, so a snapshot taken
// at connect time is stale by the time someone unplugs a keyboard. Both are
// handled once, here.

export type MidiStatus =
	/** No Web MIDI in this browser, or the page is not on a secure origin. */
	| "unsupported"
	/** Supported, not asked for yet. */
	| "idle"
	/** Waiting on the permission prompt. */
	| "asking"
	/** Listening. Devices may still be an empty list. */
	| "ready"
	/** The user or a policy said no. */
	| "blocked";

export interface MidiDevice {
	id: string;
	name: string;
	manufacturer: string;
	/** False once the port is unplugged; the entry lingers so it can be shown. */
	connected: boolean;
}

/** Both directions, as one snapshot, since a state change can alter either. */
export interface MidiPortList {
	inputs: MidiDevice[];
	outputs: MidiDevice[];
}

/**
 * A knob, wheel or pedal moved on the device.
 *
 * Only continuous controllers arrive here. Which numbers mean what is
 * convention rather than protocol — 64 is the sustain pedal on every keyboard
 * ever made, but nothing in MIDI says so — which is why this layer reports the
 * number and lets the caller decide what it is for.
 */
export interface MidiControl {
	deviceId: string;
	deviceName: string;
	/** Controller number. 64 is sustain, 66 sostenuto, 120/123 all-notes-off. */
	controller: number;
	/** 0–127 as sent. A switch pedal sends only 0 and 127; a swell sweeps. */
	value: number;
	channel: number;
	time: number;
}

export interface MidiNote {
	deviceId: string;
	deviceName: string;
	/** False for note-off, and for the note-on-with-zero-velocity that many
	 * keyboards send instead of one. */
	on: boolean;
	midi: number;
	/** 0–127 as sent; note-off velocity is rarely meaningful. */
	velocity: number;
	/** 1-based, the way device manuals number channels. */
	channel: number;
	/**
	 * When the message arrived, on `performance.now()`'s clock.
	 *
	 * Taken from the event rather than read at handling time: the browser stamps
	 * it when the message is received, so it survives a busy main thread that
	 * would otherwise smear a fast fill into whatever the renderer left free.
	 */
	time: number;
}

const NOTE_OFF = 0x80;
const NOTE_ON = 0x90;
const CONTROL_CHANGE = 0xb0;

class MidiPorts {
	private access: MIDIAccess | null = null;
	private noteHandlers = new Set<(note: MidiNote) => void>();
	private controlHandlers = new Set<(control: MidiControl) => void>();
	private deviceHandlers = new Set<(ports: MidiPortList) => void>();
	/** Ports we have already attached a listener to, so replugs don't double up. */
	private bound = new Set<string>();

	/** Whether asking is even worth it. Secure-context-gated, so http:// fails. */
	get supported(): boolean {
		return (
			typeof navigator !== "undefined" &&
			typeof navigator.requestMIDIAccess === "function"
		);
	}

	/**
	 * Ask the browser for MIDI access, prompting the user the first time.
	 *
	 * Safe to call again once connected: it returns the same access object
	 * rather than re-prompting.
	 */
	async connect(): Promise<MidiStatus> {
		if (!this.supported) return "unsupported";
		if (this.access) return "ready";
		try {
			// No sysex: it raises the permission bar and buys nothing for notes.
			const access = await navigator.requestMIDIAccess();
			this.access = access;
			access.onstatechange = () => {
				this.bindPorts();
				this.emitDevices();
			};
			this.bindPorts();
			this.emitDevices();
			return "ready";
		} catch {
			return "blocked";
		}
	}

	/**
	 * True when access was granted earlier in this browser, which lets the app
	 * reconnect on load without throwing a prompt at someone who has no keyboard
	 * plugged in. Unknown outside Chromium, where it answers false.
	 */
	async alreadyPermitted(): Promise<boolean> {
		if (!this.supported || !navigator.permissions) return false;
		try {
			const status = await navigator.permissions.query({
				name: "midi" as PermissionName,
			});
			return status.state === "granted";
		} catch {
			return false;
		}
	}

	private static describe(port: MIDIPort): MidiDevice {
		return {
			id: port.id,
			name: port.name || "Unnamed MIDI device",
			manufacturer: port.manufacturer || "",
			connected: port.state === "connected",
		};
	}

	devices(): MidiDevice[] {
		const list: MidiDevice[] = [];
		this.access?.inputs.forEach((port) => list.push(MidiPorts.describe(port)));
		return list;
	}

	/** Ports that can be played *to*: a sound module, a synth, another app. */
	outputs(): MidiDevice[] {
		const list: MidiDevice[] = [];
		this.access?.outputs.forEach((port) => list.push(MidiPorts.describe(port)));
		return list;
	}

	/**
	 * Send raw bytes to an output port, optionally at a future moment.
	 *
	 * `time` is on `performance.now()`'s clock, and the browser holds the
	 * message until then. That is what makes playing a score out over MIDI
	 * viable at all: the notes of a phrase can be handed over early and still
	 * arrive in time, rather than depending on a timer firing punctually.
	 *
	 * Silently does nothing when the port has gone away, which is the common
	 * case rather than an error: someone unplugs a module mid-phrase and the
	 * notes still in flight have nowhere to go.
	 */
	send(deviceId: string, bytes: number[], time?: number) {
		const port = this.access?.outputs.get(deviceId);
		if (!port || port.state !== "connected") return;
		try {
			port.send(bytes, time);
		} catch {
			// A port can close between the check and the send.
		}
	}

	/**
	 * Drop whatever is queued for a port but not yet sent.
	 *
	 * Stopping playback has to un-schedule the rest of the piece, or the module
	 * keeps playing a score the app has already stopped. Not every browser
	 * implements it, so a caller must still send its own all-notes-off.
	 */
	clear(deviceId: string) {
		// `clear()` is in the Web MIDI spec but not in this TypeScript DOM lib,
		// and not in every browser either, hence both the cast and the guard.
		const port = this.access?.outputs.get(deviceId) as
			| (MIDIOutput & { clear?: () => void })
			| undefined;
		port?.clear?.();
	}

	/** Subscribe to note-on/note-off. Returns the unsubscribe. */
	onNote(handler: (note: MidiNote) => void): () => void {
		this.noteHandlers.add(handler);
		return () => this.noteHandlers.delete(handler);
	}

	/** Subscribe to knob, wheel and pedal movement. Returns the unsubscribe. */
	onControl(handler: (control: MidiControl) => void): () => void {
		this.controlHandlers.add(handler);
		return () => this.controlHandlers.delete(handler);
	}

	/** Subscribe to the port lists, which change on every plug and unplug. */
	onDevices(handler: (ports: MidiPortList) => void): () => void {
		this.deviceHandlers.add(handler);
		return () => this.deviceHandlers.delete(handler);
	}

	/**
	 * Read the port lists again and listen to anything new on them.
	 *
	 * `onstatechange` is meant to make this unnecessary, and usually does. But a
	 * port that arrives while the page is in the background, or a driver that
	 * presents itself without announcing it, leaves a keyboard plugged in and
	 * unheard — which from the outside looks like the app only noticing a device
	 * after it has been unplugged and plugged back in. This is the way out of
	 * that, and it costs nothing to ask.
	 */
	rescan() {
		if (!this.access) return;
		this.bindPorts();
		this.emitDevices();
	}

	/** Stop listening. The permission stands, so `connect` re-attaches cheaply. */
	disconnect() {
		if (!this.access) return;
		this.access.onstatechange = null;
		this.access.inputs.forEach((port) => {
			port.onmidimessage = null;
		});
		this.bound.clear();
		this.access = null;
		this.emitDevices();
	}

	private bindPorts() {
		this.access?.inputs.forEach((port) => {
			if (this.bound.has(port.id)) return;
			this.bound.add(port.id);
			port.onmidimessage = (event) => this.handleMessage(port, event);
		});
	}

	private handleMessage(port: MIDIInput, event: MIDIMessageEvent) {
		const data = event.data;
		if (!data || data.length < 3) return;
		const kind = data[0] & 0xf0;
		if (kind === CONTROL_CHANGE) {
			const control: MidiControl = {
				deviceId: port.id,
				deviceName: port.name || "MIDI device",
				controller: data[1],
				value: data[2],
				channel: (data[0] & 0x0f) + 1,
				time: event.timeStamp,
			};
			for (const handler of this.controlHandlers) handler(control);
			return;
		}
		if (kind !== NOTE_ON && kind !== NOTE_OFF) return;
		const velocity = data[2];
		const note: MidiNote = {
			deviceId: port.id,
			deviceName: port.name || "MIDI device",
			// A note-on at velocity 0 is a note-off; most keyboards send it that way.
			on: kind === NOTE_ON && velocity > 0,
			midi: data[1],
			velocity,
			channel: (data[0] & 0x0f) + 1,
			time: event.timeStamp,
		};
		for (const handler of this.noteHandlers) handler(note);
	}

	private emitDevices() {
		const ports: MidiPortList = {
			inputs: this.devices(),
			outputs: this.outputs(),
		};
		for (const handler of this.deviceHandlers) handler(ports);
	}
}

export const midiPorts = new MidiPorts();
