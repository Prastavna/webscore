<script setup lang="ts">
// The keyboard, drawn as a keyboard.
//
// Every key carries what it does *right now* — which is not fixed, because a
// digit is a fret on guitar and a note length on piano, and A–G write pitches
// on a violin but nothing on a drum kit. Relabelling the board per part is the
// whole point: you read the answer off the picture instead of memorising a
// table of exceptions. Keys light up as you press them, so the map doubles as
// confirmation that the app heard you.
import { X } from "lucide-vue-next";
import { computed } from "vue";

import { MOD } from "@/composables/useCommands";
import { DRUMS, getInstrument, tuningFor } from "@/core/instruments";
import { useScoreStore } from "@/stores/score";
import { useUiStore } from "@/stores/ui";

const store = useScoreStore();
const ui = useUiStore();

type Role = "write" | "length" | "move" | "sound" | "off";

interface Key {
	/** What is printed on the physical key. */
	cap: string;
	/** What it does in this context. Empty means nothing. */
	does: string;
	role: Role;
	/** Multiples of one key width. */
	span?: number;
}

const DURATIONS_BY_DIGIT: Record<string, string> = {
	"2": "1/32",
	"3": "1/16",
	"4": "1/8",
	"5": "1/4",
	"6": "1/2",
	"7": "whole",
};

const ROWS = [
	["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"],
	["Q", "W", "E", "R", "T", "Y", "U", "I", "O", "P", "[", "]"],
	["A", "S", "D", "F", "G", "H", "J", "K", "L"],
	["Z", "X", "C", "V", "B", "N", "M", ",", ".", "/"],
];

const instrument = computed(() =>
	store.currentPart ? getInstrument(store.currentPart.instrumentId) : null,
);
const onDrums = computed(() => instrument.value?.playback === "drums");
const onTab = computed(() =>
	store.currentPart ? tuningFor(store.currentPart) !== null : false,
);
const staves = computed(() => store.currentPart?.staves.length ?? 0);

// A keycap is one key wide, so the kit voices go by their short names. The
// registry is the only list; a new drum voice appears here on its own.
const drumByShortcut = computed(() =>
	Object.fromEntries(DRUMS.map((d) => [d.shortcut.toUpperCase(), d.shortName])),
);

function describe(cap: string): Key {
	// Digits: frets where there is a fretboard, note lengths everywhere else.
	if (/^\d$/.test(cap)) {
		if (onTab.value) return { cap, does: "fret", role: "write" };
		const length = DURATIONS_BY_DIGIT[cap];
		return length
			? { cap, does: length, role: "length" }
			: { cap, does: "", role: "off" };
	}

	if (cap === "[") return { cap, does: "part ↑", role: "move" };
	if (cap === "]") return { cap, does: "part ↓", role: "move" };
	if (cap === ".") return { cap, does: "dot", role: "length" };
	if (cap === "R") return { cap, does: "rest", role: "length" };

	if (onDrums.value) {
		const drum = drumByShortcut.value[cap];
		return drum
			? { cap, does: drum, role: "write" }
			: { cap, does: "", role: "off" };
	}

	if (/^[A-G]$/.test(cap)) return { cap, does: "note", role: "write" };
	return { cap, does: "", role: "off" };
}

const rows = computed(() => ROWS.map((row) => row.map(describe)));

const transport = computed<Key[]>(() => [
	{
		cap: "Space",
		does: store.isPlaying ? "stop" : "play",
		role: "sound",
		span: 4,
	},
	{ cap: "←", does: "back", role: "move" },
	{ cap: "→", does: "on", role: "move" },
	// The cap already shows the direction, so the label only has to name the
	// unit it moves by.
	{
		cap: "↑",
		does: onDrums.value ? "voice" : "semitone",
		role: "move",
		span: 1.5,
	},
	{
		cap: "↓",
		does: onDrums.value ? "voice" : "semitone",
		role: "move",
		span: 1.5,
	},
	{ cap: "Del", does: "delete", role: "move", span: 1.5 },
	{ cap: "Home", does: "start", role: "move", span: 1.5 },
	{ cap: "End", does: "end", role: "move", span: 1.5 },
	{ cap: "Pg↑", does: "bar back", role: "move", span: 1.5 },
	{ cap: "Pg↓", does: "bar on", role: "move", span: 1.5 },
]);

const CHORDS = [
	{ keys: [MOD, "K"], does: "Run a command" },
	{ keys: [MOD, "S"], does: "Save" },
	{ keys: [MOD, "Z"], does: "Undo" },
	{ keys: [MOD, "Y"], does: "Redo" },
	{ keys: [MOD, "P"], does: "Print" },
	{ keys: ["Shift", "A–G"], does: "Add to the chord" },
];

/** The hand keys only mean something on a two-staff part. */
const chords = computed(() =>
	staves.value > 1
		? [...CHORDS, { keys: ["Alt", "Shift", "↑↓"], does: "Switch hand" }]
		: CHORDS,
);

const ROLE_CLASS: Record<Role, string> = {
	write: "border-rubric-ring bg-rubric-soft text-rubric-2",
	length: "border-ink bg-ink text-paper",
	move: "border-rule-2 bg-plate text-ink-2",
	sound: "border-[#e8cd8a] bg-saffron-soft text-saffron-2",
	off: "border-rule bg-paper text-ink-3/55",
};

const PRESSED_ALIAS: Record<string, string> = {
	" ": "space",
	arrowleft: "←",
	arrowright: "→",
	arrowup: "↑",
	arrowdown: "↓",
	delete: "del",
	backspace: "del",
	pageup: "pg↑",
	pagedown: "pg↓",
};

function isPressed(cap: string): boolean {
	const wanted = cap.toLowerCase();
	return ui.pressed.some((key) => (PRESSED_ALIAS[key] ?? key) === wanted);
}

const contextNote = computed(() => {
	if (!instrument.value) return "";
	if (onDrums.value) {
		return "Drum kit selected — letters write kit voices, and ↑ ↓ swap a hit for the voice next to it.";
	}
	if (onTab.value) {
		return `${instrument.value.name} has a tab stave, so digits set the fret. Hold Shift with a digit for note lengths, and ${MOD} with ↑ ↓ to move a note to another string.`;
	}
	return `${instrument.value.name} selected — A to G write notes in the nearest octave to the last one.`;
});
</script>

<template>
	<section
		aria-label="Keyboard map"
		class="scrollbar-thin max-h-[38vh] shrink-0 overflow-y-auto border-t border-rule bg-plate-2 md:max-h-[52vh] print:hidden"
	>
		<div class="flex items-start justify-between gap-4 px-4 pt-3">
			<div>
				<h2 class="stamp">Keyboard map</h2>
				<p class="mt-1 max-w-2xl text-[11.5px] text-ink-2">
					{{ contextNote }}
				</p>
			</div>
			<button
				class="btn btn-quiet btn-icon shrink-0"
				aria-label="Hide the keyboard map"
				@click="ui.toggleKeyMap()"
			>
				<X class="h-4 w-4" />
			</button>
		</div>

		<div class="scrollbar-thin overflow-x-auto px-4 pb-3 pt-2.5">
			<div class="min-w-[700px]">
				<div
					v-for="(row, r) in rows"
					:key="r"
					class="mb-1 flex gap-1"
					:style="{ paddingLeft: `${r * 0.85}rem` }"
				>
					<div
						v-for="key in row"
						:key="key.cap"
						class="flex h-9 w-[3.1rem] shrink-0 flex-col justify-between rounded-[3px] border px-1 py-0.5 transition-transform duration-75"
						:class="[
							ROLE_CLASS[key.role],
							isPressed(key.cap)
								? 'translate-y-px ring-2 ring-rubric ring-offset-1'
								: '',
						]"
					>
						<span class="font-mono text-[10px] font-semibold leading-none">
							{{ key.cap }}
						</span>
						<span class="truncate text-[9px] leading-none">{{ key.does }}</span>
					</div>
				</div>

				<div class="mt-2 flex gap-1">
					<div
						v-for="key in transport"
						:key="key.cap"
						class="flex h-9 shrink-0 flex-col justify-between rounded-[3px] border px-1 py-0.5 transition-transform duration-75"
						:class="[
							ROLE_CLASS[key.role],
							isPressed(key.cap)
								? 'translate-y-px ring-2 ring-rubric ring-offset-1'
								: '',
						]"
						:style="{ width: `${(key.span ?? 1) * 3.1}rem` }"
					>
						<span class="font-mono text-[10px] font-semibold leading-none">
							{{ key.cap }}
						</span>
						<span class="truncate text-[9px] leading-none">{{ key.does }}</span>
					</div>
				</div>
			</div>
		</div>

		<div
			class="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-rule px-4 py-2.5"
		>
			<span
				v-for="chord in chords"
				:key="chord.does"
				class="flex items-center gap-1.5 text-[11px] text-ink-2"
			>
				<kbd v-for="k in chord.keys" :key="k" class="keycap">{{ k }}</kbd>
				{{ chord.does }}
			</span>

			<span class="ml-auto flex items-center gap-3 text-[10.5px] text-ink-3">
				<span class="flex items-center gap-1.5">
					<i
						class="h-2.5 w-2.5 rounded-[2px] border border-rubric-ring bg-rubric-soft"
					/>
					writes a note
				</span>
				<span class="flex items-center gap-1.5">
					<i class="h-2.5 w-2.5 rounded-[2px] bg-ink" />
					sets the length
				</span>
				<span class="flex items-center gap-1.5">
					<i class="h-2.5 w-2.5 rounded-[2px] border border-rule-2 bg-plate" />
					moves around
				</span>
				<span class="flex items-center gap-1.5">
					<i
						class="h-2.5 w-2.5 rounded-[2px] border border-[#e8cd8a] bg-saffron-soft"
					/>
					plays
				</span>
			</span>
		</div>
	</section>
</template>
