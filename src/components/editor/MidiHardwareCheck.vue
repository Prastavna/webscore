<script setup lang="ts">
// A guided check for real MIDI hardware.
//
// This component asks for Web MIDI itself rather than borrowing the store's
// connection: a diagnostic must not change what the editor is listening to.
// It also uses `addEventListener` instead of `onmidimessage`, so a check never
// overwrites the handler the playing path installed on the same port.

import { computed, onBeforeUnmount, ref } from "vue";
import { toast } from "vue-sonner";

import {
	MIDI_CHECK_DEFINITIONS,
	type MidiCapturedEvent,
	type MidiCaptureSummary,
	type MidiCheckResult,
	type MidiCheckStatus,
	type MidiEnvironmentSnapshot,
	type MidiHotPlugEvent,
	type MidiMessage,
	type MidiPortSnapshot,
	type MidiPortType,
	buildMidiDiagnosticsReport,
	evaluateMidiChecklist,
	parseMidiMessage,
	summarizeMidiTiming,
} from "@/core/midi-diagnostics";

/** Enough evidence for a report without letting a stuck clock grow forever. */
const MAX_CAPTURED_EVENTS = 5000;

interface BoundInput {
	port: MIDIInput;
	handler: (event: MIDIMessageEvent) => void;
}

const running = ref(false);
const busy = ref(false);
const hasRun = ref(false);
const truncated = ref(false);
const error = ref("");
const status = ref("");
const environment = ref<MidiEnvironmentSnapshot | null>(null);
const ports = ref<MidiPortSnapshot[]>([]);
const events = ref<MidiCapturedEvent[]>([]);
const hotPlug = ref<MidiHotPlugEvent[]>([]);
const lastEvent = ref<MidiCapturedEvent | null>(null);
const counts = ref({
	total: 0,
	noteOn: 0,
	noteOff: 0,
	sustain: 0,
	pitchBend: 0,
	programChange: 0,
});

// Plain values, not reactive state: the access object is a browser handle and
// mutating a port inside a Vue proxy is asking for trouble.
let access: MIDIAccess | null = null;
let alive = true;
const boundInputs = new Map<string, BoundInput>();
const portStates = new Map<string, string>();

function midiSupported(): boolean {
	return (
		typeof navigator !== "undefined" &&
		typeof navigator.requestMIDIAccess === "function"
	);
}

function secureOrigin(): boolean {
	if (typeof window === "undefined") return false;
	return window.isSecureContext !== false;
}

function snapshotEnvironment(): MidiEnvironmentSnapshot {
	const browser =
		typeof navigator === "undefined" ? "unknown" : navigator.userAgent;
	const platform =
		typeof navigator === "undefined"
			? "unknown"
			: navigator.platform || "unknown";
	return {
		webMidiSupported: midiSupported(),
		secureContext: secureOrigin(),
		browser,
		platform,
		capturedAt: new Date().toISOString(),
	};
}

const liveEnvironment = computed<MidiEnvironmentSnapshot>(
	() =>
		environment.value ?? {
			webMidiSupported: midiSupported(),
			secureContext: secureOrigin(),
			browser: "",
			platform: "",
			capturedAt: "",
		},
);

const inputPorts = computed(() =>
	ports.value.filter((port) => port.type === "input"),
);
const outputPorts = computed(() =>
	ports.value.filter((port) => port.type === "output"),
);
const connectedInputs = computed(() =>
	inputPorts.value.filter((port) => port.state === "connected"),
);

const capture = computed<MidiCaptureSummary>(() => ({
	...counts.value,
	hotPlugAdded: hotPlug.value.filter((change) => change.action === "added")
		.length,
	hotPlugRemoved: hotPlug.value.filter((change) => change.action === "removed")
		.length,
}));

const timing = computed(() => summarizeMidiTiming(events.value));

const checklist = computed<MidiCheckResult[]>(() =>
	evaluateMidiChecklist({
		started: hasRun.value,
		webMidiSupported: liveEnvironment.value.webMidiSupported,
		secureContext: liveEnvironment.value.secureContext,
		ports: ports.value,
		capture: capture.value,
	}),
);

function snapshotPort(port: MIDIPort, type: MidiPortType): MidiPortSnapshot {
	return {
		id: port.id,
		name: port.name || "Unnamed MIDI device",
		manufacturer: port.manufacturer || "",
		type,
		state: port.state === "disconnected" ? "disconnected" : "connected",
		connection: port.connection === "open" ? "open" : "closed",
	};
}

function collectPorts() {
	if (!access) return;
	const next: MidiPortSnapshot[] = [];
	access.inputs.forEach((port) => next.push(snapshotPort(port, "input")));
	access.outputs.forEach((port) => next.push(snapshotPort(port, "output")));
	ports.value = next;
}

function rememberPortStates() {
	portStates.clear();
	if (!access) return;
	access.inputs.forEach((port) => portStates.set(port.id, port.state));
	access.outputs.forEach((port) => portStates.set(port.id, port.state));
}

function listenToInput(port: MIDIInput) {
	const existing = boundInputs.get(port.id);
	if (existing) {
		if (existing.port === port) return;
		existing.port.removeEventListener("midimessage", existing.handler);
	}
	const handler = (event: MIDIMessageEvent) => handleMessage(port, event);
	port.addEventListener("midimessage", handler);
	boundInputs.set(port.id, { port, handler });
}

function handleMessage(port: MIDIInput, event: MIDIMessageEvent) {
	if (!running.value) return;
	const data = event.data;
	const message = parseMidiMessage(data ? Array.from(data) : []);
	countMessage(message);
	const captured: MidiCapturedEvent = {
		receivedAt: performance.now(),
		timeStamp: event.timeStamp,
		portId: port.id,
		portName: port.name || "Unnamed MIDI device",
		message,
	};
	events.value.push(captured);
	lastEvent.value = captured;
	if (events.value.length > MAX_CAPTURED_EVENTS) {
		events.value.splice(0, events.value.length - MAX_CAPTURED_EVENTS);
		truncated.value = true;
	}
}

function countMessage(message: MidiMessage) {
	counts.value.total++;
	if (message.kind === "note-on") counts.value.noteOn++;
	else if (message.kind === "note-off") counts.value.noteOff++;
	else if (message.kind === "pitch-bend") counts.value.pitchBend++;
	else if (message.kind === "program-change") counts.value.programChange++;
	else if (message.kind === "control-change" && message.controller === 64) {
		counts.value.sustain++;
	}
}

function onStateChange(event: MIDIConnectionEvent) {
	const port = event.port;
	if (!port) return;
	const previous = portStates.get(port.id);
	portStates.set(port.id, port.state);
	const type: MidiPortType = port.type === "output" ? "output" : "input";
	const name = port.name || "MIDI device";

	if (port.state === "connected" && previous !== "connected") {
		hotPlug.value.push({
			action: "added",
			portId: port.id,
			portName: name,
			portType: type,
			at: performance.now(),
		});
		status.value = `${name} connected.`;
	} else if (port.state === "disconnected" && previous === "connected") {
		hotPlug.value.push({
			action: "removed",
			portId: port.id,
			portName: name,
			portType: type,
			at: performance.now(),
		});
		status.value = `${name} disconnected.`;
	}

	collectPorts();
	if (port.type === "input" && port.state === "connected") {
		listenToInput(port as MIDIInput);
	}
}

function detach() {
	if (!access) return;
	access.removeEventListener("statechange", onStateChange);
	for (const entry of boundInputs.values()) {
		entry.port.removeEventListener("midimessage", entry.handler);
	}
	boundInputs.clear();
}

function resetCapture() {
	events.value = [];
	hotPlug.value = [];
	lastEvent.value = null;
	ports.value = [];
	counts.value = {
		total: 0,
		noteOn: 0,
		noteOff: 0,
		sustain: 0,
		pitchBend: 0,
		programChange: 0,
	};
	truncated.value = false;
}

function permissionMessage(reason: unknown): string {
	if (
		typeof DOMException !== "undefined" &&
		reason instanceof DOMException &&
		(reason.name === "SecurityError" || reason.name === "NotAllowedError")
	) {
		return "MIDI access was refused. Allow MIDI for this site in the browser's site settings, then start the check again.";
	}
	return "MIDI access could not be opened. Check the browser's MIDI permission and try again.";
}

async function start() {
	if (running.value || busy.value) return;
	error.value = "";
	status.value = "";
	hasRun.value = false;
	resetCapture();
	const snapshot = snapshotEnvironment();
	environment.value = snapshot;

	if (!snapshot.webMidiSupported) {
		error.value =
			"This browser has no Web MIDI. Use a Chromium-based browser over https:// or localhost; Safari does not implement it.";
		return;
	}
	if (!snapshot.secureContext) {
		error.value =
			"Web MIDI needs a secure origin. Open this app over https:// or localhost, then start the check again.";
		return;
	}

	busy.value = true;
	try {
		const granted = await navigator.requestMIDIAccess();
		// The dialog can close while the permission prompt is open.
		if (!alive) return;
		access = granted;
		hasRun.value = true;
		running.value = true;
		collectPorts();
		rememberPortStates();
		access.addEventListener("statechange", onStateChange);
		granted.inputs.forEach(listenToInput);
		status.value =
			"Check started. Press a key, work the pedal and wheel, then unplug and replug the device.";
	} catch (reason) {
		if (!alive) return;
		error.value = permissionMessage(reason);
	} finally {
		busy.value = false;
	}
}

function stop() {
	if (!running.value) return;
	running.value = false;
	collectPorts();
	detach();
	access = null;
	status.value = "Check stopped. The captured results are kept for the report.";
}

function statusLabel(value: MidiCheckStatus): string {
	if (value === "pass") return "Pass";
	if (value === "warn") return "Warn";
	if (value === "fail") return "Fail";
	return "Untested";
}

function statusClass(value: MidiCheckStatus): string {
	if (value === "pass") return "border-ink bg-ink text-paper";
	if (value === "warn") {
		return "border-saffron bg-saffron-soft text-saffron-2";
	}
	if (value === "fail") {
		return "border-rubric bg-rubric-soft text-rubric-2";
	}
	return "border-rule bg-plate-2 text-ink-3";
}

function rawBytes(message: MidiMessage): string {
	if (message.raw.length === 0) return "no bytes";
	return message.raw
		.map((byte) => byte.toString(16).padStart(2, "0").toUpperCase())
		.join(" ");
}

function formatMs(value: number | null): string {
	return value === null ? "n/a" : `${value.toFixed(1)} ms`;
}

function downloadReport() {
	const snapshot = environment.value ?? snapshotEnvironment();
	const report = buildMidiDiagnosticsReport({
		environment: snapshot,
		ports: ports.value,
		checks: checklist.value,
		events: events.value,
		timing: timing.value,
		hotPlug: hotPlug.value,
		generatedAt: new Date().toISOString(),
	});
	const blob = new Blob([report], { type: "text/markdown" });
	const url = URL.createObjectURL(blob);
	const link = document.createElement("a");
	link.href = url;
	link.download = `webscore-midi-${new Date().toISOString().slice(0, 10)}.md`;
	link.style.display = "none";
	document.body.append(link);
	link.click();
	link.remove();
	setTimeout(() => URL.revokeObjectURL(url), 1000);
	toast.success("MIDI report downloaded");
}

onBeforeUnmount(() => {
	alive = false;
	running.value = false;
	detach();
	access = null;
});
</script>

<template>
	<section
		aria-labelledby="midi-check-title"
		class="space-y-3 rounded-[3px] border border-rule bg-plate-2 p-3"
	>
		<div class="flex flex-wrap items-start justify-between gap-2">
			<div class="min-w-0">
				<h3 id="midi-check-title" class="stamp">MIDI hardware check</h3>
				<p class="mt-0.5 text-[11px] leading-snug text-ink-3">
					Checks a connected keyboard or kit and records what it sends. The
					report stays on this device: port names, MIDI bytes and timing only.
				</p>
			</div>
			<div class="flex shrink-0 items-center gap-1.5">
				<button
					v-if="!running"
					class="btn btn-lg"
					:disabled="busy"
					@click="start"
				>
					{{ busy ? "Waiting…" : hasRun ? "Run again" : "Start check" }}
				</button>
				<button v-else class="btn btn-lg" @click="stop">Stop</button>
				<button
					class="btn btn-lg"
					:disabled="!environment"
					@click="downloadReport"
				>
					Download report
				</button>
			</div>
		</div>

		<p
			v-if="error"
			class="note-warn px-2 py-1.5 text-[11.5px] leading-snug"
			role="alert"
		>
			{{ error }}
		</p>
		<p
			v-else
			class="text-[11.5px] leading-snug text-ink-3"
			role="status"
			aria-live="polite"
		>
			{{ status }}
		</p>

		<dl class="grid grid-cols-2 gap-1.5 text-[11.5px] sm:grid-cols-4">
			<div class="panel px-2 py-1.5">
				<dt class="stamp">Web MIDI</dt>
				<dd class="mt-0.5">
					{{ liveEnvironment.webMidiSupported ? "Available" : "Unavailable" }}
				</dd>
			</div>
			<div class="panel px-2 py-1.5">
				<dt class="stamp">Secure origin</dt>
				<dd class="mt-0.5">
					{{ liveEnvironment.secureContext ? "Yes" : "No" }}
				</dd>
			</div>
			<div class="panel px-2 py-1.5">
				<dt class="stamp">Inputs</dt>
				<dd class="mt-0.5">
					{{ inputPorts.length }} seen · {{ connectedInputs.length }} connected
				</dd>
			</div>
			<div class="panel px-2 py-1.5">
				<dt class="stamp">Outputs</dt>
				<dd class="mt-0.5">{{ outputPorts.length }} seen</dd>
			</div>
		</dl>

		<div v-if="ports.length > 0">
			<h4 class="stamp mb-1">Ports</h4>
			<ul
				class="divide-y divide-rule rounded-[3px] border border-rule bg-paper"
			>
				<li
					v-for="port in ports"
					:key="`${port.type}-${port.id}`"
					class="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 px-2.5 py-1.5 text-[11.5px]"
				>
					<span class="font-medium">{{ port.name }}</span>
					<span class="text-ink-3">{{ port.type }}</span>
					<span class="text-ink-3">{{ port.state }}</span>
					<span class="text-ink-3">{{ port.connection }}</span>
					<span v-if="port.manufacturer" class="text-ink-3">
						{{ port.manufacturer }}
					</span>
				</li>
			</ul>
		</div>
		<p v-else-if="hasRun" class="text-[11.5px] text-ink-3">
			No input or output ports were reported. Plug the device in, then run the
			check again.
		</p>

		<div
			v-if="lastEvent"
			class="rounded-[3px] border border-rule bg-paper px-2.5 py-2"
		>
			<p class="stamp">Last message</p>
			<p class="mt-0.5 font-mono text-[11.5px] text-ink-2">
				{{ lastEvent.message.description }}
			</p>
			<p class="mt-0.5 text-[10.5px] leading-snug text-ink-3">
				{{ lastEvent.message.kind }} · {{ lastEvent.portName }} ·
				{{ lastEvent.timeStamp.toFixed(1) }} ms ·
				{{ rawBytes(lastEvent.message) }}
			</p>
		</div>

		<dl class="grid grid-cols-3 gap-1.5 text-center sm:grid-cols-6">
			<div class="panel p-1.5">
				<dt class="stamp">Messages</dt>
				<dd class="numeral mt-0.5 text-[13px]">{{ capture.total }}</dd>
			</div>
			<div class="panel p-1.5">
				<dt class="stamp">Note on</dt>
				<dd class="numeral mt-0.5 text-[13px]">{{ capture.noteOn }}</dd>
			</div>
			<div class="panel p-1.5">
				<dt class="stamp">Note off</dt>
				<dd class="numeral mt-0.5 text-[13px]">{{ capture.noteOff }}</dd>
			</div>
			<div class="panel p-1.5">
				<dt class="stamp">Sustain</dt>
				<dd class="numeral mt-0.5 text-[13px]">{{ capture.sustain }}</dd>
			</div>
			<div class="panel p-1.5">
				<dt class="stamp">Pitch bend</dt>
				<dd class="numeral mt-0.5 text-[13px]">{{ capture.pitchBend }}</dd>
			</div>
			<div class="panel p-1.5">
				<dt class="stamp">Hot-plug</dt>
				<dd class="numeral mt-0.5 text-[11px]">
					{{ capture.hotPlugAdded }} add / {{ capture.hotPlugRemoved }} remove
				</dd>
			</div>
		</dl>

		<p v-if="timing.intervalCount > 0" class="text-[10.5px] text-ink-3">
			Note-on interval: median
			{{ formatMs(timing.intervalMedianMs) }} · jitter
			{{ formatMs(timing.jitterMs) }}. Browser timestamps, not audio round-trip
			latency.
		</p>
		<p v-if="truncated" class="text-[10.5px] text-ink-3">
			Recording the most recent {{ MAX_CAPTURED_EVENTS }} messages; the counts
			cover the whole run.
		</p>

		<ul v-if="hotPlug.length > 0" class="space-y-0.5 text-[10.5px] text-ink-3">
			<li v-for="(change, index) in hotPlug.slice(-5)" :key="index">
				{{ change.action === "added" ? "Added" : "Removed" }}
				{{ change.portType }} {{ change.portName }}
			</li>
		</ul>

		<div>
			<div class="flex flex-wrap items-baseline justify-between gap-1">
				<h4 class="stamp">Checklist</h4>
				<p class="text-[10.5px] text-ink-3">
					Required checks decide whether the device is usable; optional ones are
					reported as warnings.
				</p>
			</div>
			<ul
				class="mt-1 divide-y divide-rule rounded-[3px] border border-rule bg-paper"
			>
				<li
					v-for="item in checklist"
					:key="item.id"
					class="flex items-start gap-2 px-2.5 py-1.5 text-[11.5px]"
				>
					<span
						class="mt-0.5 inline-flex w-[4.6rem] shrink-0 items-center justify-center rounded-[2px] border px-1 py-0.5 font-mono text-[10px] tracking-wide uppercase"
						:class="statusClass(item.status)"
					>
						{{ statusLabel(item.status) }}
					</span>
					<span class="min-w-0">
						<span class="flex flex-wrap items-baseline gap-1.5">
							<span class="font-medium">{{ item.label }}</span>
							<span class="chip py-0.5 text-[10px]">
								{{ item.required ? "Required" : "Optional" }}
							</span>
						</span>
						<span class="block text-[10.5px] leading-snug text-ink-3">
							{{ item.detail }}
						</span>
						<span
							v-if="item.status === 'untested'"
							class="block text-[10.5px] leading-snug text-ink-3"
						>
							{{ item.hint }}
						</span>
					</span>
				</li>
			</ul>
			<p class="mt-1 text-[10.5px] leading-snug text-ink-3">
				{{ MIDI_CHECK_DEFINITIONS.length }} checks. A result is evidence from
				this run, not a promise about every unit of the same model.
			</p>
		</div>
	</section>
</template>
