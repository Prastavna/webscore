import { describe, expect, it } from "vite-plus/test";

import {
	MIDI_CHECK_DEFINITIONS,
	MIDI_DIAGNOSTICS_SCHEMA,
	type MidiCapturedEvent,
	type MidiCaptureSummary,
	type MidiEnvironmentSnapshot,
	type MidiHotPlugEvent,
	type MidiPortSnapshot,
	buildMidiDiagnosticsReport,
	evaluateMidiChecklist,
	parseMidiMessage,
	summarizeMidiCapture,
	summarizeMidiTiming,
} from "./midi-diagnostics";

function captured(
	bytes: number[],
	timeStamp: number,
	receivedAt = timeStamp + 2,
	portName = "Test Keys",
): MidiCapturedEvent {
	return {
		receivedAt,
		timeStamp,
		portId: "input-1",
		portName,
		message: parseMidiMessage(bytes),
	};
}

function emptyCapture(): MidiCaptureSummary {
	return {
		total: 0,
		noteOn: 0,
		noteOff: 0,
		sustain: 0,
		pitchBend: 0,
		programChange: 0,
		hotPlugAdded: 0,
		hotPlugRemoved: 0,
	};
}

const INPUT: MidiPortSnapshot = {
	id: "input-1",
	name: "Keystation 49",
	manufacturer: "M-Audio",
	type: "input",
	state: "connected",
	connection: "open",
};

const OUTPUT: MidiPortSnapshot = {
	id: "output-1",
	name: "Roland JV-1080",
	manufacturer: "Roland",
	type: "output",
	state: "connected",
	connection: "open",
};

const ENVIRONMENT: MidiEnvironmentSnapshot = {
	webMidiSupported: true,
	secureContext: true,
	browser: "Chromium 131",
	platform: "Linux",
	capturedAt: "2026-12-07T10:00:00.000Z",
};

describe("MIDI message parsing", () => {
	it("parses a note-on with its channel, note name and velocity", () => {
		const message = parseMidiMessage([0x90, 60, 100]);
		expect(message.kind).toBe("note-on");
		expect(message.channel).toBe(1);
		expect(message.note).toBe(60);
		expect(message.noteName).toBe("C4");
		expect(message.velocity).toBe(100);
		expect(message.description).toContain("C4 on");
	});

	it("treats note-on with velocity zero as a note-off", () => {
		const message = parseMidiMessage([0x92, 64, 0]);
		expect(message.kind).toBe("note-off");
		expect(message.channel).toBe(3);
		expect(message.note).toBe(64);
		expect(message.noteName).toBe("E4");
		expect(message.velocity).toBe(0);
		expect(message.description).toContain("velocity 0");
	});

	it("parses a real note-off", () => {
		const message = parseMidiMessage([0x80, 61, 0]);
		expect(message.kind).toBe("note-off");
		expect(message.noteName).toBe("C#4");
	});

	it("names the sustain pedal and keeps the raw controller value", () => {
		const message = parseMidiMessage([0xb0, 64, 127]);
		expect(message.kind).toBe("control-change");
		expect(message.controller).toBe(64);
		expect(message.controllerName).toBe("Sustain pedal");
		expect(message.value).toBe(127);
		expect(message.channel).toBe(1);
	});

	it("names modulation, volume and pan", () => {
		expect(parseMidiMessage([0xb0, 1, 64]).controllerName).toBe(
			"Modulation wheel",
		);
		expect(parseMidiMessage([0xb0, 7, 64]).controllerName).toBe("Volume");
		expect(parseMidiMessage([0xb0, 10, 64]).controllerName).toBe("Pan");
	});

	it("decodes pitch bend as both 14-bit and signed values", () => {
		const centre = parseMidiMessage([0xe0, 0x00, 0x40]);
		expect(centre.kind).toBe("pitch-bend");
		expect(centre.pitchBend).toBe(8192);
		expect(centre.pitchBendSigned).toBe(0);

		const low = parseMidiMessage([0xe0, 0x00, 0x00]);
		expect(low.pitchBend).toBe(0);
		expect(low.pitchBendSigned).toBe(-8192);

		const high = parseMidiMessage([0xe0, 0x7f, 0x7f]);
		expect(high.pitchBend).toBe(16383);
		expect(high.pitchBendSigned).toBe(8191);
	});

	it("parses program change and both kinds of aftertouch", () => {
		const program = parseMidiMessage([0xc2, 5]);
		expect(program.kind).toBe("program-change");
		expect(program.channel).toBe(3);
		expect(program.program).toBe(5);

		const channel = parseMidiMessage([0xd4, 80]);
		expect(channel.kind).toBe("aftertouch");
		expect(channel.pressure).toBe(80);

		const poly = parseMidiMessage([0xa1, 60, 90]);
		expect(poly.kind).toBe("poly-aftertouch");
		expect(poly.noteName).toBe("C4");
		expect(poly.pressure).toBe(90);
	});

	it("parses clock, transport and sysex", () => {
		const clock = parseMidiMessage([0xf8]);
		expect(clock.kind).toBe("clock");
		expect(clock.action).toBe("clock");

		const start = parseMidiMessage([0xfa]);
		expect(start.kind).toBe("transport");
		expect(start.action).toBe("start");

		const sysex = parseMidiMessage([0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7]);
		expect(sysex.kind).toBe("sysex");
		expect(sysex.action).toBe("complete");
		expect(sysex.sysex).toEqual([0x7e, 0x7f, 0x06, 0x01]);
	});

	it("marks short and malformed messages instead of throwing", () => {
		const empty = parseMidiMessage([]);
		expect(empty.kind).toBe("unknown");
		expect(empty.description).toContain("Empty");

		const short = parseMidiMessage([0x90, 60]);
		expect(short.kind).toBe("unknown");
		expect(short.short).toBe(true);
		expect(short.description).toContain("expected 3 bytes, got 2");

		const dataFirst = parseMidiMessage([0x40]);
		expect(dataFirst.kind).toBe("unknown");
		expect(dataFirst.description).toContain("without a status byte");

		const malformed = parseMidiMessage([0x90, 60, 0xff]);
		expect(malformed.kind).toBe("unknown");
		expect(malformed.description).toContain("malformed");
	});
});

describe("MIDI capture summary", () => {
	it("counts notes, pedal, bend and hot-plug events", () => {
		const events = [
			captured([0x90, 60, 100], 0),
			captured([0x80, 60, 0], 10),
			captured([0xb0, 64, 127], 20),
			captured([0xe0, 0, 64], 30),
			captured([0xc0, 3], 40),
			captured([0xf8], 50),
		];
		const hotPlug: MidiHotPlugEvent[] = [
			{
				action: "added",
				portId: "input-1",
				portName: "Test Keys",
				portType: "input",
				at: 60,
			},
			{
				action: "removed",
				portId: "input-1",
				portName: "Test Keys",
				portType: "input",
				at: 70,
			},
		];

		const summary = summarizeMidiCapture(events, hotPlug);
		expect(summary.total).toBe(6);
		expect(summary.noteOn).toBe(1);
		expect(summary.noteOff).toBe(1);
		expect(summary.sustain).toBe(1);
		expect(summary.pitchBend).toBe(1);
		expect(summary.programChange).toBe(1);
		expect(summary.hotPlugAdded).toBe(1);
		expect(summary.hotPlugRemoved).toBe(1);
	});
});

describe("MIDI checklist", () => {
	it("leaves device checks untested before the check is run", () => {
		const checks = evaluateMidiChecklist({
			started: false,
			webMidiSupported: true,
			secureContext: true,
			ports: [INPUT],
			capture: emptyCapture(),
		});
		expect(checks.find((check) => check.id === "web-midi")?.status).toBe(
			"pass",
		);
		expect(checks.find((check) => check.id === "secure-origin")?.status).toBe(
			"pass",
		);
		expect(checks.find((check) => check.id === "note-on")?.status).toBe(
			"untested",
		);
	});

	it("passes required checks and warns only about absent optional ones", () => {
		const capture = emptyCapture();
		capture.noteOn = 2;
		capture.noteOff = 2;
		const checks = evaluateMidiChecklist({
			started: true,
			webMidiSupported: true,
			secureContext: true,
			ports: [INPUT, OUTPUT],
			capture,
		});
		const byId = new Map(checks.map((check) => [check.id, check]));
		expect(byId.get("input-port")?.status).toBe("pass");
		expect(byId.get("output-port")?.status).toBe("pass");
		expect(byId.get("note-on")?.status).toBe("pass");
		expect(byId.get("note-off")?.status).toBe("pass");
		expect(byId.get("sustain")?.status).toBe("warn");
		expect(byId.get("pitch-bend")?.status).toBe("warn");
		expect(byId.get("hot-plug")?.status).toBe("warn");
	});

	it("fails a missing required check", () => {
		const capture = emptyCapture();
		capture.noteOn = 1;
		const checks = evaluateMidiChecklist({
			started: true,
			webMidiSupported: true,
			secureContext: true,
			ports: [],
			capture,
		});
		const byId = new Map(checks.map((check) => [check.id, check]));
		expect(byId.get("input-port")?.status).toBe("fail");
		expect(byId.get("note-off")?.status).toBe("fail");
	});

	it("fails Web MIDI and leaves device checks untested when unsupported", () => {
		const checks = evaluateMidiChecklist({
			started: true,
			webMidiSupported: false,
			secureContext: true,
			ports: [],
			capture: emptyCapture(),
		});
		const byId = new Map(checks.map((check) => [check.id, check]));
		expect(byId.get("web-midi")?.status).toBe("fail");
		expect(byId.get("secure-origin")?.status).toBe("pass");
		expect(byId.get("input-port")?.status).toBe("untested");
	});

	it("fails the secure origin check on a plain http page", () => {
		const checks = evaluateMidiChecklist({
			started: true,
			webMidiSupported: true,
			secureContext: false,
			ports: [INPUT],
			capture: emptyCapture(),
		});
		expect(checks.find((check) => check.id === "secure-origin")?.status).toBe(
			"fail",
		);
		expect(checks.find((check) => check.id === "input-port")?.status).toBe(
			"untested",
		);
	});

	it("marks which checks are required and which are optional", () => {
		expect(MIDI_CHECK_DEFINITIONS.map((check) => check.id)).toEqual([
			"web-midi",
			"secure-origin",
			"input-port",
			"note-on",
			"note-off",
			"sustain",
			"pitch-bend",
			"hot-plug",
			"output-port",
		]);
		expect(
			MIDI_CHECK_DEFINITIONS.filter((check) => check.required).map(
				(check) => check.id,
			),
		).toEqual([
			"web-midi",
			"secure-origin",
			"input-port",
			"note-on",
			"note-off",
		]);
	});

	it("passes hot-plug only after both an add and a remove", () => {
		const capture = emptyCapture();
		capture.noteOn = 1;
		capture.noteOff = 1;
		capture.hotPlugAdded = 1;
		const onlyAdd = evaluateMidiChecklist({
			started: true,
			webMidiSupported: true,
			secureContext: true,
			ports: [INPUT],
			capture,
		});
		expect(onlyAdd.find((check) => check.id === "hot-plug")?.status).toBe(
			"warn",
		);

		capture.hotPlugRemoved = 1;
		const both = evaluateMidiChecklist({
			started: true,
			webMidiSupported: true,
			secureContext: true,
			ports: [INPUT],
			capture,
		});
		expect(both.find((check) => check.id === "hot-plug")?.status).toBe("pass");
	});
});

describe("MIDI timing", () => {
	it("reports intervals, jitter and handling lag in ms", () => {
		const events = [
			captured([0x90, 60, 100], 0, 5),
			captured([0x90, 64, 100], 100, 105),
			captured([0x90, 67, 100], 250, 255),
		];
		const timing = summarizeMidiTiming(events);
		expect(timing.eventCount).toBe(3);
		expect(timing.noteOnCount).toBe(3);
		expect(timing.intervalCount).toBe(2);
		expect(timing.intervalMinMs).toBe(100);
		expect(timing.intervalMedianMs).toBe(125);
		expect(timing.intervalMaxMs).toBe(150);
		expect(timing.jitterMs).toBe(25);
		expect(timing.deliveryLagMinMs).toBe(5);
		expect(timing.deliveryLagMedianMs).toBe(5);
		expect(timing.deliveryLagMaxMs).toBe(5);
	});

	it("ignores note-offs and reports no intervals for a single note", () => {
		const timing = summarizeMidiTiming([
			captured([0x90, 60, 100], 0),
			captured([0x80, 60, 0], 50),
		]);
		expect(timing.noteOnCount).toBe(1);
		expect(timing.intervalCount).toBe(0);
		expect(timing.intervalMedianMs).toBeNull();
		expect(timing.jitterMs).toBeNull();
	});

	it("has no figures for an empty capture", () => {
		const timing = summarizeMidiTiming([]);
		expect(timing.eventCount).toBe(0);
		expect(timing.noteOnCount).toBe(0);
		expect(timing.intervalMinMs).toBeNull();
		expect(timing.deliveryLagMedianMs).toBeNull();
	});
});

describe("MIDI report", () => {
	function report() {
		const events = [
			captured([0x90, 60, 100], 1000, 1003),
			captured([0x80, 60, 0], 1100, 1102),
			captured([0xb0, 64, 127], 1200, 1203),
		];
		const capture = summarizeMidiCapture(events);
		return buildMidiDiagnosticsReport({
			environment: ENVIRONMENT,
			ports: [INPUT, OUTPUT],
			checks: evaluateMidiChecklist({
				started: true,
				webMidiSupported: true,
				secureContext: true,
				ports: [INPUT, OUTPUT],
				capture,
			}),
			events,
			timing: summarizeMidiTiming(events),
			hotPlug: [
				{
					action: "added",
					portId: "input-1",
					portName: "Keystation 49",
					portType: "input",
					at: 900,
				},
			],
			generatedAt: "2026-12-07T10:05:00.000Z",
			notes: "Sustain pedal felt stiff.",
		});
	}

	it("writes a stable Markdown report with the schema and evidence", () => {
		const text = report();
		expect(text.startsWith("# WebScore MIDI hardware report")).toBe(true);
		expect(text).toContain(MIDI_DIAGNOSTICS_SCHEMA);
		expect(text).toContain("| input | Keystation 49 | M-Audio |");
		expect(text).toContain("| Note-on captured | Required | PASS |");
		expect(text).toContain("| Sustain pedal captured | Optional | PASS |");
		expect(text).toContain("90 3C 64");
		expect(text).toContain("Sustain pedal felt stiff.");
		expect(text).toContain("not audio round-trip latency");
		expect(text).not.toContain("score:");
	});

	it("shows only the requested sample but counts every event", () => {
		const events = Array.from({ length: 25 }, (_, index) =>
			captured([0x90, 60 + (index % 12), 100], index * 100),
		);
		const text = buildMidiDiagnosticsReport(
			{
				environment: ENVIRONMENT,
				ports: [],
				checks: evaluateMidiChecklist({
					started: true,
					webMidiSupported: true,
					secureContext: true,
					ports: [],
					capture: emptyCapture(),
				}),
				events,
				timing: summarizeMidiTiming(events),
				generatedAt: "2026-12-07T10:05:00.000Z",
			},
			5,
		);
		expect(text).toContain("Showing the last 5 of 25 captured messages");
		expect(text).toContain("| 21 | ");
		expect(text).not.toContain("| 20 | ");
	});

	it("reports an empty matrix honestly rather than inventing a pass", () => {
		const text = buildMidiDiagnosticsReport({
			environment: {
				...ENVIRONMENT,
				webMidiSupported: false,
			},
			ports: [],
			checks: evaluateMidiChecklist({
				started: false,
				webMidiSupported: false,
				secureContext: true,
				ports: [],
				capture: emptyCapture(),
			}),
			events: [],
			timing: summarizeMidiTiming([]),
			generatedAt: "2026-12-07T10:05:00.000Z",
		});
		expect(text).toContain("- Web MIDI: no");
		expect(text).toContain("No ports were reported.");
		expect(text).toContain("| Web MIDI available | Required | FAIL |");
		expect(text).toContain("No MIDI messages were captured.");
		expect(text).toContain("No state changes were observed.");
	});
});
