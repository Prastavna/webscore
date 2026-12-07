// MIDI hardware diagnostics: raw bytes in, publishable evidence out.
//
// Browser-free and deterministic on purpose. The component owns the Web MIDI
// permission prompt and the ports; this module only parses messages, judges
// the checklist and writes the report, so the evidence can be unit tested
// without a device and never reaches for the score.

import { midiToName } from "./pitch";

/** Bumped when the report's shape changes, so an old paste stays readable. */
export const MIDI_DIAGNOSTICS_SCHEMA = "webscore-midi-diagnostics/1";

export type MidiMessageKind =
	| "note-on"
	| "note-off"
	| "control-change"
	| "pitch-bend"
	| "program-change"
	| "aftertouch"
	| "poly-aftertouch"
	| "clock"
	| "transport"
	| "sysex"
	| "system"
	| "unknown";

/**
 * One message, decoded far enough to say what a player just did.
 *
 * Optional fields stay null rather than being invented: a note-off has no
 * velocity worth showing, and a clock tick has no channel.
 */
export interface MidiMessage {
	kind: MidiMessageKind;
	/** The status byte, as sent. */
	status: number;
	/** Every byte, including the status byte. */
	raw: number[];
	/** One line a person can read without knowing the protocol. */
	description: string;
	/** 1-based, the way device manuals number channels. Null for system. */
	channel: number | null;
	note: number | null;
	noteName: string | null;
	velocity: number | null;
	controller: number | null;
	controllerName: string | null;
	/** Controller value, or the pressure of an aftertouch message. */
	value: number | null;
	/** 14-bit pitch bend, 0–16383, centred at 8192. */
	pitchBend: number | null;
	/** The same bend signed, −8192–8191, which is what synths implement. */
	pitchBendSigned: number | null;
	program: number | null;
	pressure: number | null;
	sysex: number[] | null;
	/** Start, continue, stop, active sensing and so on. */
	action: string | null;
	/** True when the bytes stopped before the message was complete. */
	short: boolean;
}

/** The CCs worth naming in a report; everything else is shown by number. */
export const MIDI_CONTROLLER_NAMES: Record<number, string> = {
	1: "Modulation wheel",
	7: "Volume",
	10: "Pan",
	11: "Expression",
	64: "Sustain pedal",
	66: "Sostenuto pedal",
	67: "Soft pedal",
	120: "All sound off",
	121: "Reset all controllers",
	123: "All notes off",
};

/** A generated report's facts about the page it was captured on. */
export interface MidiEnvironmentSnapshot {
	webMidiSupported: boolean;
	secureContext: boolean;
	/** Supplied by the caller: a browser and version, or the user agent. */
	browser: string;
	/** Supplied by the caller: an OS name, or `navigator.platform`. */
	platform: string;
	/** ISO timestamp of the moment the check started. */
	capturedAt: string;
}

export type MidiPortType = "input" | "output";
export type MidiPortState = "connected" | "disconnected";
export type MidiPortConnection = "open" | "closed";

/**
 * One port, flattened for the report.
 *
 * A disconnected port is still listed: the fact that it was seen and then
 * went away is exactly what a hot-plug check wants to record.
 */
export interface MidiPortSnapshot {
	id: string;
	name: string;
	manufacturer: string;
	type: MidiPortType;
	state: MidiPortState;
	connection: MidiPortConnection;
}

/** A message, plus where and when the page received it. */
export interface MidiCapturedEvent {
	/** `performance.now()` when the handler ran, in ms. */
	receivedAt: number;
	/** The browser's own `event.timeStamp`, in ms on the same clock. */
	timeStamp: number;
	portId: string;
	portName: string;
	message: MidiMessage;
}

export interface MidiHotPlugEvent {
	action: "added" | "removed";
	portId: string;
	portName: string;
	portType: MidiPortType;
	/** `performance.now()` when the state change was handled, in ms. */
	at: number;
}

/** Counts that let the checklist survive a bounded event buffer. */
export interface MidiCaptureSummary {
	total: number;
	noteOn: number;
	noteOff: number;
	sustain: number;
	pitchBend: number;
	programChange: number;
	hotPlugAdded: number;
	hotPlugRemoved: number;
}

export type MidiCheckStatus = "pass" | "warn" | "fail" | "untested";

export type MidiCheckId =
	| "web-midi"
	| "secure-origin"
	| "input-port"
	| "note-on"
	| "note-off"
	| "sustain"
	| "pitch-bend"
	| "hot-plug"
	| "output-port";

export interface MidiCheckDefinition {
	id: MidiCheckId;
	label: string;
	/** A required check must pass before a device can be called usable. */
	required: boolean;
	hint: string;
}

export interface MidiCheckResult extends MidiCheckDefinition {
	status: MidiCheckStatus;
	detail: string;
}

/** Stable order: capability, ports, playing, pedals, hot-plug, routing. */
export const MIDI_CHECK_DEFINITIONS: readonly MidiCheckDefinition[] = [
	{
		id: "web-midi",
		label: "Web MIDI available",
		required: true,
		hint: "Chromium-family browsers implement Web MIDI; Safari does not.",
	},
	{
		id: "secure-origin",
		label: "Secure origin",
		required: true,
		hint: "https:// or localhost. A plain http:// page cannot ask.",
	},
	{
		id: "input-port",
		label: "Input port seen",
		required: true,
		hint: "Plug in the keyboard or kit and grant MIDI access.",
	},
	{
		id: "note-on",
		label: "Note-on captured",
		required: true,
		hint: "Press one key or pad while the check runs.",
	},
	{
		id: "note-off",
		label: "Note-off captured",
		required: true,
		hint: "Release it. A note-on with velocity 0 counts as a note-off.",
	},
	{
		id: "sustain",
		label: "Sustain pedal captured",
		required: false,
		hint: "Press and release the sustain pedal, if the device has one.",
	},
	{
		id: "pitch-bend",
		label: "Pitch bend captured",
		required: false,
		hint: "Move the pitch wheel from centre to an end and back.",
	},
	{
		id: "hot-plug",
		label: "Hot-plug add and remove observed",
		required: false,
		hint: "With the check running, unplug the device and plug it back in.",
	},
	{
		id: "output-port",
		label: "Output port seen",
		required: false,
		hint: "A module, synth or other output appears in the list.",
	},
];

export interface MidiChecklistInput {
	/** True once access has been granted at least once this session. */
	started: boolean;
	webMidiSupported: boolean;
	secureContext: boolean;
	ports: MidiPortSnapshot[];
	capture: MidiCaptureSummary;
}

export interface MidiTimingStats {
	eventCount: number;
	noteOnCount: number;
	intervalCount: number;
	/** Interval between successive note-ons, in ms, from `timeStamp`. */
	intervalMinMs: number | null;
	intervalMedianMs: number | null;
	intervalMaxMs: number | null;
	/** Mean absolute deviation from the median interval, in ms. */
	jitterMs: number | null;
	/** `receivedAt − timeStamp` per event, in ms. */
	deliveryLagMinMs: number | null;
	deliveryLagMedianMs: number | null;
	deliveryLagMaxMs: number | null;
}

export interface MidiDiagnosticsReportInput {
	environment: MidiEnvironmentSnapshot;
	ports: MidiPortSnapshot[];
	checks: MidiCheckResult[];
	events: MidiCapturedEvent[];
	timing: MidiTimingStats;
	hotPlug?: MidiHotPlugEvent[];
	/** ISO timestamp of the download, not of the check. */
	generatedAt: string;
	/** Optional free text from the person running the check. */
	notes?: string;
}

function message(
	kind: MidiMessageKind,
	status: number,
	raw: number[],
	description: string,
): MidiMessage {
	return {
		kind,
		status,
		raw,
		description,
		channel: null,
		note: null,
		noteName: null,
		velocity: null,
		controller: null,
		controllerName: null,
		value: null,
		pitchBend: null,
		pitchBendSigned: null,
		program: null,
		pressure: null,
		sysex: null,
		action: null,
		short: false,
	};
}

function isDataByte(value: number): boolean {
	return Number.isInteger(value) && value >= 0 && value <= 127;
}

function shortMessage(
	status: number,
	raw: number[],
	label: string,
	expected: number,
): MidiMessage {
	const result = message(
		"unknown",
		status,
		raw,
		`${label}: short message, expected ${expected} bytes, got ${raw.length}`,
	);
	result.short = true;
	return result;
}

function malformedMessage(
	status: number,
	raw: number[],
	label: string,
): MidiMessage {
	const result = message(
		"unknown",
		status,
		raw,
		`${label}: malformed data byte`,
	);
	result.short = true;
	return result;
}

function plural(count: number, one: string, many = `${one}s`): string {
	return count === 1 ? one : many;
}

/**
 * Decode one complete Web MIDI message.
 *
 * Running status is not supported: a `MIDIMessageEvent` carries a full
 * message, including its status byte, so there is nothing to reconstruct.
 */
export function parseMidiMessage(bytes: ArrayLike<number>): MidiMessage {
	const raw = Array.from(bytes);
	if (raw.length === 0) {
		return message("unknown", 0, raw, "Empty MIDI message");
	}

	const status = raw[0];
	if (status < 0x80) {
		return message(
			"unknown",
			status,
			raw,
			`Data byte without a status byte (0x${status
				.toString(16)
				.padStart(2, "0")})`,
		);
	}

	if (status >= 0xf0) {
		return parseSystemMessage(status, raw);
	}

	const channel = (status & 0x0f) + 1;
	const kind = status & 0xf0;

	if (kind === 0x80) {
		if (raw.length < 3) return shortMessage(status, raw, "Note-off", 3);
		const [note, velocity] = [raw[1], raw[2]];
		if (!isDataByte(note) || !isDataByte(velocity)) {
			return malformedMessage(status, raw, "Note-off");
		}
		const result = message(
			"note-off",
			status,
			raw,
			`${midiToName(note)} off, velocity ${velocity}, channel ${channel}`,
		);
		result.channel = channel;
		result.note = note;
		result.noteName = midiToName(note);
		result.velocity = velocity;
		return result;
	}

	if (kind === 0x90) {
		if (raw.length < 3) return shortMessage(status, raw, "Note-on", 3);
		const [note, velocity] = [raw[1], raw[2]];
		if (!isDataByte(note) || !isDataByte(velocity)) {
			return malformedMessage(status, raw, "Note-on");
		}
		const name = midiToName(note);
		// Most keyboards release a key by sending note-on with velocity zero.
		const off = velocity === 0;
		const result = message(
			off ? "note-off" : "note-on",
			status,
			raw,
			off
				? `${name} off (note-on velocity 0), channel ${channel}`
				: `${name} on, velocity ${velocity}, channel ${channel}`,
		);
		result.channel = channel;
		result.note = note;
		result.noteName = name;
		result.velocity = velocity;
		return result;
	}

	if (kind === 0xa0) {
		if (raw.length < 3) return shortMessage(status, raw, "Poly aftertouch", 3);
		const [note, pressure] = [raw[1], raw[2]];
		if (!isDataByte(note) || !isDataByte(pressure)) {
			return malformedMessage(status, raw, "Poly aftertouch");
		}
		const name = midiToName(note);
		const result = message(
			"poly-aftertouch",
			status,
			raw,
			`${name} aftertouch ${pressure}, channel ${channel}`,
		);
		result.channel = channel;
		result.note = note;
		result.noteName = name;
		result.pressure = pressure;
		result.value = pressure;
		return result;
	}

	if (kind === 0xb0) {
		if (raw.length < 3) {
			return shortMessage(status, raw, "Control change", 3);
		}
		const [controller, value] = [raw[1], raw[2]];
		if (!isDataByte(controller) || !isDataByte(value)) {
			return malformedMessage(status, raw, "Control change");
		}
		const name = MIDI_CONTROLLER_NAMES[controller];
		const result = message(
			"control-change",
			status,
			raw,
			`${name ? `${name} (CC ${controller})` : `Controller ${controller}`} ${value}, channel ${channel}`,
		);
		result.channel = channel;
		result.controller = controller;
		result.controllerName = name ?? null;
		result.value = value;
		return result;
	}

	if (kind === 0xc0) {
		if (raw.length < 2) return shortMessage(status, raw, "Program change", 2);
		const program = raw[1];
		if (!isDataByte(program)) {
			return malformedMessage(status, raw, "Program change");
		}
		const result = message(
			"program-change",
			status,
			raw,
			`Program change ${program}, channel ${channel}`,
		);
		result.channel = channel;
		result.program = program;
		return result;
	}

	if (kind === 0xd0) {
		if (raw.length < 2) {
			return shortMessage(status, raw, "Channel aftertouch", 2);
		}
		const pressure = raw[1];
		if (!isDataByte(pressure)) {
			return malformedMessage(status, raw, "Channel aftertouch");
		}
		const result = message(
			"aftertouch",
			status,
			raw,
			`Channel aftertouch ${pressure}, channel ${channel}`,
		);
		result.channel = channel;
		result.pressure = pressure;
		result.value = pressure;
		return result;
	}

	if (kind === 0xe0) {
		if (raw.length < 3) return shortMessage(status, raw, "Pitch bend", 3);
		const [low, high] = [raw[1], raw[2]];
		if (!isDataByte(low) || !isDataByte(high)) {
			return malformedMessage(status, raw, "Pitch bend");
		}
		const value14 = (high << 7) | low;
		const signed = value14 - 8192;
		const result = message(
			"pitch-bend",
			status,
			raw,
			`Pitch bend ${signed >= 0 ? "+" : ""}${signed} ` +
				`(14-bit ${value14}), channel ${channel}`,
		);
		result.channel = channel;
		result.pitchBend = value14;
		result.pitchBendSigned = signed;
		result.value = value14;
		return result;
	}

	return message(
		"unknown",
		status,
		raw,
		`Unknown channel message 0x${status.toString(16)}`,
	);
}

function parseSystemMessage(status: number, raw: number[]): MidiMessage {
	if (status === 0xf0) {
		const ended = raw[raw.length - 1] === 0xf7;
		const payload = raw.slice(1, ended ? raw.length - 1 : raw.length);
		const result = message(
			"sysex",
			status,
			raw,
			`System exclusive, ${payload.length} ${plural(payload.length, "byte")}`,
		);
		result.sysex = payload;
		result.action = ended ? "complete" : "partial";
		return result;
	}

	if (status === 0xf7) {
		const result = message("sysex", status, raw, "End of system exclusive");
		result.sysex = [];
		result.action = "end";
		return result;
	}

	if (status === 0xf8) {
		const result = message("clock", status, raw, "Timing clock");
		result.action = "clock";
		return result;
	}

	if (status === 0xfa || status === 0xfb || status === 0xfc) {
		const action =
			status === 0xfa ? "start" : status === 0xfb ? "continue" : "stop";
		const label =
			status === 0xfa
				? "Transport start"
				: status === 0xfb
					? "Transport continue"
					: "Transport stop";
		const result = message("transport", status, raw, label);
		result.action = action;
		return result;
	}

	if (status === 0xfe) {
		const result = message("system", status, raw, "Active sensing");
		result.action = "active-sensing";
		return result;
	}

	if (status === 0xff) {
		const result = message("system", status, raw, "System reset");
		result.action = "reset";
		return result;
	}

	if (status === 0xf6) {
		const result = message("system", status, raw, "Tune request");
		result.action = "tune-request";
		return result;
	}

	if (status === 0xf1) {
		if (raw.length < 2) {
			return shortMessage(status, raw, "MTC quarter frame", 2);
		}
		if (!isDataByte(raw[1])) {
			return malformedMessage(status, raw, "MTC quarter frame");
		}
		const result = message("system", status, raw, "MTC quarter frame");
		result.value = raw[1];
		result.action = "mtc-quarter-frame";
		return result;
	}

	if (status === 0xf2) {
		if (raw.length < 3) {
			return shortMessage(status, raw, "Song position", 3);
		}
		if (!isDataByte(raw[1]) || !isDataByte(raw[2])) {
			return malformedMessage(status, raw, "Song position");
		}
		const position = (raw[2] << 7) | raw[1];
		const result = message(
			"system",
			status,
			raw,
			`Song position ${position} beats`,
		);
		result.value = position;
		result.action = "song-position";
		return result;
	}

	if (status === 0xf3) {
		if (raw.length < 2) return shortMessage(status, raw, "Song select", 2);
		if (!isDataByte(raw[1])) {
			return malformedMessage(status, raw, "Song select");
		}
		const result = message("system", status, raw, `Song select ${raw[1]}`);
		result.value = raw[1];
		result.action = "song-select";
		return result;
	}

	return message(
		"unknown",
		status,
		raw,
		`Unknown system message 0x${status.toString(16)}`,
	);
}

/** Fold an event buffer and hot-plug log into the counts a check reads. */
export function summarizeMidiCapture(
	events: MidiCapturedEvent[],
	hotPlug: MidiHotPlugEvent[] = [],
): MidiCaptureSummary {
	const summary: MidiCaptureSummary = {
		total: events.length,
		noteOn: 0,
		noteOff: 0,
		sustain: 0,
		pitchBend: 0,
		programChange: 0,
		hotPlugAdded: 0,
		hotPlugRemoved: 0,
	};
	for (const event of events) {
		const kind = event.message.kind;
		if (kind === "note-on") summary.noteOn++;
		else if (kind === "note-off") summary.noteOff++;
		else if (kind === "pitch-bend") summary.pitchBend++;
		else if (kind === "program-change") summary.programChange++;
		else if (kind === "control-change" && event.message.controller === 64) {
			summary.sustain++;
		}
	}
	for (const change of hotPlug) {
		if (change.action === "added") summary.hotPlugAdded++;
		else summary.hotPlugRemoved++;
	}
	return summary;
}

function median(sorted: number[]): number | null {
	if (sorted.length === 0) return null;
	const middle = Math.floor(sorted.length / 2);
	return sorted.length % 2 === 0
		? (sorted[middle - 1] + sorted[middle]) / 2
		: sorted[middle];
}

function timingRange(values: number[]): {
	min: number | null;
	median: number | null;
	max: number | null;
} {
	if (values.length === 0) return { min: null, median: null, max: null };
	const sorted = [...values].sort((a, b) => a - b);
	return {
		min: sorted[0],
		median: median(sorted),
		max: sorted[sorted.length - 1],
	};
}

/**
 * Describe the timing the page actually observed.
 *
 * This is not audio round-trip latency: the browser cannot measure that from
 * an input-only port. It reports the interval between successive note-ons and
 * how far handling trailed the browser's own timestamp, both labelled in ms.
 */
export function summarizeMidiTiming(
	events: MidiCapturedEvent[],
): MidiTimingStats {
	const noteOns = events.filter((event) => event.message.kind === "note-on");
	const intervals: number[] = [];
	for (let index = 1; index < noteOns.length; index++) {
		const gap = noteOns[index].timeStamp - noteOns[index - 1].timeStamp;
		if (Number.isFinite(gap) && gap >= 0) intervals.push(gap);
	}
	const range = timingRange(intervals);
	const centre = range.median;
	const jitter =
		centre === null
			? null
			: intervals.reduce((sum, gap) => sum + Math.abs(gap - centre), 0) /
				intervals.length;

	const lag = events
		.map((event) => event.receivedAt - event.timeStamp)
		.filter((value) => Number.isFinite(value) && value >= 0);
	const lagRange = timingRange(lag);

	return {
		eventCount: events.length,
		noteOnCount: noteOns.length,
		intervalCount: intervals.length,
		intervalMinMs: range.min,
		intervalMedianMs: range.median,
		intervalMaxMs: range.max,
		jitterMs: jitter,
		deliveryLagMinMs: lagRange.min,
		deliveryLagMedianMs: lagRange.median,
		deliveryLagMaxMs: lagRange.max,
	};
}

/**
 * Judge the checks a person can complete without a lab.
 *
 * Device checks stay untested until access has actually been granted: an
 * empty list after a refusal is not evidence that the keyboard is missing.
 */
export function evaluateMidiChecklist(
	input: MidiChecklistInput,
): MidiCheckResult[] {
	const ready = input.webMidiSupported && input.secureContext;
	const started = input.started && ready;
	const inputs = input.ports.filter((port) => port.type === "input");
	const outputs = input.ports.filter((port) => port.type === "output");
	const connectedInputs = inputs.filter((port) => port.state === "connected");
	const connectedOutputs = outputs.filter((port) => port.state === "connected");

	return MIDI_CHECK_DEFINITIONS.map((definition) => {
		let status: MidiCheckStatus;
		let detail: string;

		if (definition.id === "web-midi") {
			status = input.webMidiSupported ? "pass" : "fail";
			detail = input.webMidiSupported
				? "navigator.requestMIDIAccess is available."
				: "No Web MIDI in this browser. Chromium-family browsers support it; Safari does not.";
		} else if (definition.id === "secure-origin") {
			status = input.secureContext ? "pass" : "fail";
			detail = input.secureContext
				? "The page is a secure context."
				: "Not a secure context. Open the app over https:// or localhost.";
		} else if (!started) {
			status = "untested";
			detail = ready
				? "Run the check to test this."
				: "Needs Web MIDI on a secure origin.";
		} else if (definition.id === "input-port") {
			status = inputs.length > 0 ? "pass" : "fail";
			detail =
				inputs.length > 0
					? `${inputs.length} input ${plural(inputs.length, "port")} seen (${connectedInputs.length} connected).`
					: "No input port was reported.";
		} else if (definition.id === "output-port") {
			status = outputs.length > 0 ? "pass" : "warn";
			detail =
				outputs.length > 0
					? `${outputs.length} output ${plural(outputs.length, "port")} seen (${connectedOutputs.length} connected).`
					: "No output port was reported. Optional unless you route to a module.";
		} else if (definition.id === "note-on") {
			status = input.capture.noteOn > 0 ? "pass" : "fail";
			detail =
				input.capture.noteOn > 0
					? `${input.capture.noteOn} note-on ${plural(input.capture.noteOn, "message")} captured.`
					: "No note-on captured. Press a key or pad while the check runs.";
		} else if (definition.id === "note-off") {
			status = input.capture.noteOff > 0 ? "pass" : "fail";
			detail =
				input.capture.noteOff > 0
					? `${input.capture.noteOff} note-off ${plural(input.capture.noteOff, "message")} captured.`
					: "No note-off captured. Release the key; velocity-0 note-ons count.";
		} else if (definition.id === "sustain") {
			status = input.capture.sustain > 0 ? "pass" : "warn";
			detail =
				input.capture.sustain > 0
					? `${input.capture.sustain} CC 64 ${plural(input.capture.sustain, "message")} captured.`
					: "No CC 64 seen. Optional if the device has no sustain pedal.";
		} else if (definition.id === "pitch-bend") {
			status = input.capture.pitchBend > 0 ? "pass" : "warn";
			detail =
				input.capture.pitchBend > 0
					? `${input.capture.pitchBend} pitch-bend ${plural(input.capture.pitchBend, "message")} captured.`
					: "No pitch bend seen. Optional if the device has no wheel.";
		} else if (definition.id === "hot-plug") {
			const added = input.capture.hotPlugAdded;
			const removed = input.capture.hotPlugRemoved;
			if (added > 0 && removed > 0) {
				status = "pass";
				detail = "A port was added and removed while the check ran.";
			} else if (added > 0 || removed > 0) {
				status = "warn";
				detail =
					added > 0
						? "Only an add was observed. Unplug the device to test removal."
						: "Only a removal was observed. Plug it back in to test the add.";
			} else {
				status = "warn";
				detail =
					"No add or removal was observed. Optional, but test both directions.";
			}
		} else {
			status = "untested";
			detail = "This check has no evaluator.";
		}

		return { ...definition, status, detail };
	});
}

function cell(value: string): string {
	return value.replace(/\|/g, "\\|").replace(/\r?\n/g, " ").trim();
}

function ms(value: number | null): string {
	return value === null ? "n/a" : `${value.toFixed(1)} ms`;
}

function timingLine(
	label: string,
	min: number | null,
	medianValue: number | null,
	max: number | null,
): string {
	return `- ${label}: min ${ms(min)}, median ${ms(medianValue)}, max ${ms(max)}`;
}

function rawBytes(message: MidiMessage): string {
	return message.raw.length === 0
		? "none"
		: message.raw
				.map((byte) => byte.toString(16).padStart(2, "0").toUpperCase())
				.join(" ");
}

/**
 * Write the stable Markdown report a person can attach to a hardware result.
 *
 * Device names and raw bytes are evidence and are kept. Score, account and
 * file data are not: this function is never given any, and says so.
 */
export function buildMidiDiagnosticsReport(
	input: MidiDiagnosticsReportInput,
	sampleLimit = 20,
): string {
	const { environment, ports, checks, events, timing } = input;
	const hotPlug = input.hotPlug ?? [];
	const lines: string[] = [];

	lines.push("# WebScore MIDI hardware report");
	lines.push("");
	lines.push(`Schema: \`${MIDI_DIAGNOSTICS_SCHEMA}\``);
	lines.push(`Generated: ${cell(input.generatedAt)}`);
	lines.push(`Captured: ${cell(environment.capturedAt)}`);
	lines.push("");
	lines.push(
		"This report contains MIDI port names, device identifiers and raw",
	);
	lines.push("MIDI bytes. It contains no score, file or account data.");
	lines.push("");

	lines.push("## Environment");
	lines.push("");
	lines.push(`- Web MIDI: ${environment.webMidiSupported ? "yes" : "no"}`);
	lines.push(`- Secure origin: ${environment.secureContext ? "yes" : "no"}`);
	lines.push(`- Browser: ${cell(environment.browser) || "unknown"}`);
	lines.push(`- Platform: ${cell(environment.platform) || "unknown"}`);
	lines.push("");

	lines.push("## Ports");
	lines.push("");
	if (ports.length === 0) {
		lines.push("No ports were reported.");
	} else {
		lines.push("| Direction | Name | Manufacturer | State | Connection | ID |");
		lines.push("| --- | --- | --- | --- | --- | --- |");
		for (const port of ports) {
			lines.push(
				`| ${port.type} | ${cell(port.name)} | ${cell(port.manufacturer) || "—"} | ${port.state} | ${port.connection} | ${cell(port.id)} |`,
			);
		}
	}
	lines.push("");

	lines.push("## Checklist");
	lines.push("");
	lines.push("| Check | Requirement | Status | Detail |");
	lines.push("| --- | --- | --- | --- |");
	for (const check of checks) {
		lines.push(
			`| ${cell(check.label)} | ${check.required ? "Required" : "Optional"} | ${check.status.toUpperCase()} | ${cell(check.detail)} |`,
		);
	}
	lines.push("");

	lines.push("## Timing");
	lines.push("");
	lines.push(`- Events captured: ${timing.eventCount}`);
	lines.push(`- Note-ons: ${timing.noteOnCount}`);
	if (timing.intervalCount === 0) {
		lines.push("- Interval between note-ons: not enough note-ons to measure.");
	} else {
		lines.push(
			timingLine(
				"Interval between successive note-ons (browser timeStamp)",
				timing.intervalMinMs,
				timing.intervalMedianMs,
				timing.intervalMaxMs,
			),
		);
	}
	lines.push(
		`- Jitter (mean absolute deviation from the median interval): ${ms(timing.jitterMs)}`,
	);
	lines.push(
		timingLine(
			"Handling lag (receivedAt − timeStamp, browser scheduling only)",
			timing.deliveryLagMinMs,
			timing.deliveryLagMedianMs,
			timing.deliveryLagMaxMs,
		),
	);
	lines.push("");
	lines.push(
		"These are observed timing figures, not audio round-trip latency.",
	);
	lines.push("");

	lines.push("## Hot-plug");
	lines.push("");
	if (hotPlug.length === 0) {
		lines.push("- No state changes were observed.");
	} else {
		for (const change of hotPlug) {
			lines.push(
				`- ${change.action === "added" ? "Added" : "Removed"} ${change.portType} ${cell(change.portName)} (${cell(change.portId)}) at ${change.at.toFixed(1)} ms.`,
			);
		}
	}
	lines.push("");

	lines.push("## Captured events");
	lines.push("");
	if (events.length === 0) {
		lines.push("No MIDI messages were captured.");
	} else {
		const limit = Math.max(1, Math.floor(sampleLimit));
		const sample = events.slice(-limit);
		const offset = events.length - sample.length;
		lines.push(
			`Showing the last ${sample.length} of ${events.length} captured ${plural(events.length, "message")}, oldest first.`,
		);
		lines.push("");
		lines.push(
			"| # | Device | Kind | Channel | Detail | Browser timeStamp (ms) | Received (ms) | Bytes |",
		);
		lines.push("| --- | --- | --- | --- | --- | --- | --- | --- |");
		sample.forEach((event, index) => {
			lines.push(
				`| ${offset + index + 1} | ${cell(event.portName)} | ${event.message.kind} | ${event.message.channel ?? "—"} | ${cell(event.message.description)} | ${event.timeStamp.toFixed(1)} | ${event.receivedAt.toFixed(1)} | ${rawBytes(event.message)} |`,
			);
		});
	}
	lines.push("");

	if (input.notes && input.notes.trim().length > 0) {
		lines.push("## Notes");
		lines.push("");
		lines.push(input.notes.trim());
		lines.push("");
	}

	return `${lines.join("\n").trimEnd()}\n`;
}
