<script setup lang="ts">
// A lead sheet and a chord chart read the same score two ways.
//
// The chart is generated, not stored: bars come from the written page, chords
// from `ScoreEvent.chord`, lyrics from verse 1, and the melody note names from
// the top staff of the part that carries the chords. Switching between lead
// sheet and chord chart only changes how much of that is shown.

import { computed, ref } from "vue";

import { chordForDisplay } from "@/core/chord-symbol";
import { getInstrument } from "@/core/instruments";
import { type Part, sliceMeasures } from "@/core/model";
import { midiToName, toWrittenMidi, writtenKeyFifths } from "@/core/pitch";
import { useScoreStore } from "@/stores/score";
import { useSettingsStore } from "@/stores/settings";

import DialogShell from "../ui/DialogShell.vue";

const emit = defineEmits<{ close: [] }>();

const store = useScoreStore();
const settings = useSettingsStore();

type ChartMode = "lead" | "chords";
const mode = ref<ChartMode>("lead");

const KEY_NAMES: Record<number, string> = {
	[-7]: "C♭ major",
	[-6]: "G♭ major",
	[-5]: "D♭ major",
	[-4]: "A♭ major",
	[-3]: "E♭ major",
	[-2]: "B♭ major",
	[-1]: "F major",
	0: "C major",
	1: "G major",
	2: "D major",
	3: "A major",
	4: "E major",
	5: "B major",
	6: "F♯ major",
	7: "C♯ major",
};

/**
 * The part a chart is read from: the one being edited when it has chords,
 * otherwise the first part that has any, otherwise the first part.
 */
const chartPart = computed(() => {
	const current = store.currentPart;
	if (current && hasChords(current)) return current;
	return store.score.parts.find(hasChords) ?? store.score.parts[0] ?? null;
});

function hasChords(part: Part): boolean {
	return part.staves.some(
		(staff) =>
			staff.events.some((event) => !!event.chord) ||
			(staff.voices ?? []).some((voice) =>
				voice.some((event) => !!event.chord),
			),
	);
}

const offset = computed(() => store.displayOffsetFor(chartPart.value));
const writtenKey = computed(() =>
	writtenKeyFifths(store.score.keyFifths, offset.value),
);
const keyName = computed(
	() => KEY_NAMES[writtenKey.value] ?? `key ${writtenKey.value}`,
);
const instrumentName = computed(() =>
	chartPart.value ? getInstrument(chartPart.value.instrumentId).name : "Score",
);

interface ChartBar {
	measure: number;
	chords: string[];
	lyrics: string[];
	notes: string[];
}

const bars = computed<ChartBar[]>(() => {
	const part = chartPart.value;
	if (!part) return [];
	const staff = part.staves[0];
	if (!staff) return [];
	const measures = sliceMeasures(
		staff.events,
		store.score.timeSig,
		store.score.pickup,
	);
	return measures.map((events, measure) => {
		const chords: string[] = [];
		const lyrics: string[] = [];
		const notes: string[] = [];
		for (const event of events) {
			if (event.chord && !chords.includes(event.chord)) {
				chords.push(
					chordForDisplay(event.chord, offset.value, writtenKey.value),
				);
			}
			for (const lyric of event.lyrics ?? []) {
				if (lyric.verse === 1 && lyric.text) lyrics.push(lyric.text);
			}
			for (const note of event.notes) {
				notes.push(midiToName(toWrittenMidi(note.midi, offset.value)));
			}
		}
		return { measure, chords, lyrics, notes };
	});
});

const hasAnyChord = computed(() =>
	bars.value.some((bar) => bar.chords.length > 0),
);
</script>

<template>
	<DialogShell
		title="Chart view"
		:subtitle="`${instrumentName} · ${keyName} · ${store.score.tempo} bpm`"
		width="max-w-4xl"
		@close="emit('close')"
	>
		<template #toolbar>
			<div class="flex flex-wrap items-center gap-1.5">
				<button
					class="chip"
					:class="{ 'chip-on': mode === 'lead' }"
					:aria-pressed="mode === 'lead'"
					@click="mode = 'lead'"
				>
					Lead sheet
				</button>
				<button
					class="chip"
					:class="{ 'chip-on': mode === 'chords' }"
					:aria-pressed="mode === 'chords'"
					@click="mode = 'chords'"
				>
					Chord chart
				</button>
				<span class="ml-auto text-[10.5px] text-ink-3">
					{{ settings.concertPitch ? "Concert pitch" : "Written pitch" }}
				</span>
			</div>
		</template>

		<div class="mb-3 border-b border-rule pb-2 text-center">
			<p class="display-title text-[20px]">{{ store.score.title }}</p>
			<p v-if="store.score.composer" class="text-[11.5px] text-ink-3">
				{{ store.score.composer }}
			</p>
		</div>

		<p
			v-if="!hasAnyChord"
			class="mb-3 rounded-[3px] border border-rule-2 bg-plate px-3 py-2 text-[11.5px] leading-snug text-ink-3"
		>
			No chord symbols yet. Select a note in the editor, then use
			<strong class="font-medium text-ink-2"
				>Charts → Chord at this note</strong
			>
			or <strong class="font-medium text-ink-2">Name from notes</strong>.
		</p>

		<div
			class="grid gap-1"
			:class="
				mode === 'chords'
					? 'grid-cols-2 sm:grid-cols-4'
					: 'grid-cols-1 sm:grid-cols-2'
			"
		>
			<div
				v-for="bar in bars"
				:key="bar.measure"
				class="min-w-0 rounded-[3px] border border-rule-2 bg-paper p-2"
			>
				<div class="flex items-baseline justify-between gap-2">
					<span class="numeral text-[10px] text-ink-3">
						{{ store.score.pickup ? bar.measure : bar.measure + 1 }}
					</span>
					<span v-if="bar.chords.length === 0" class="text-[10.5px] text-ink-3">
						—
					</span>
					<span
						v-else
						class="min-w-0 truncate text-right text-[14px] font-semibold text-ink"
					>
						{{ bar.chords.join("  ") }}
					</span>
				</div>
				<template v-if="mode === 'lead'">
					<p
						v-if="bar.lyrics.length"
						class="mt-1 text-[11.5px] leading-snug text-ink-2"
					>
						{{ bar.lyrics.join(" ") }}
					</p>
					<p
						v-if="bar.notes.length"
						class="numeral mt-1 truncate text-[10.5px] text-ink-3"
					>
						{{ bar.notes.join(" ") }}
					</p>
				</template>
			</div>
		</div>
	</DialogShell>
</template>
