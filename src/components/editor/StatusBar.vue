<script setup lang="ts">
// Where you are and what the next keystroke will do, in one sentence.
//
// A keyboard-driven editor lives or dies on this: with no pointer to follow,
// the caret is the only thing telling you where your typing lands, and the
// staff alone does not say which note length is armed. The same sentence feeds
// the live region, so a screen reader hears exactly what the bar shows.
import { Pause, Play } from "lucide-vue-next";
import { computed, watch } from "vue";

import { DURATION_NAMES, MOD } from "@/composables/useCommands";
import { getDrum, getInstrument } from "@/core/instruments";
import { PPQ, eventStartTicks, measureTicks } from "@/core/model";
import { midiToName } from "@/core/pitch";
import { useScoreStore } from "@/stores/score";
import { useUiStore } from "@/stores/ui";

const store = useScoreStore();
const ui = useUiStore();

const instrument = computed(() =>
	store.currentPart ? getInstrument(store.currentPart.instrumentId) : null,
);

/** Bar and beat the cursor sits on, both counted from 1 the way players do. */
const position = computed(() => {
	const staff = store.currentStaff;
	if (!staff) return { bar: 1, beat: 1 };
	const starts = eventStartTicks(staff.events);
	const tick =
		starts[Math.min(store.cursor.eventIndex, starts.length - 1)] ?? 0;
	const perBar = measureTicks(store.score.timeSig);
	const perBeat = (PPQ * 4) / store.score.timeSig.beatValue;
	return {
		bar: Math.floor(tick / perBar) + 1,
		beat: Math.floor((tick % perBar) / perBeat) + 1,
	};
});

/** What is selected: a note, a rest, or the empty space after the last note. */
const selection = computed(() => {
	const event = store.currentEvent;
	if (!event) return "at the end — ready to write";
	if (event.rest) return "rest";
	if (instrument.value?.playback === "drums") {
		return event.notes.map((n) => getDrum(n.drum ?? "snare").name).join(" + ");
	}
	return event.notes
		.map((n) =>
			n.fret !== undefined
				? `${midiToName(n.midi)} (string ${n.string}, fret ${n.fret})`
				: midiToName(n.midi),
		)
		.join(" + ");
});

const armed = computed(() => {
	const name =
		DURATION_NAMES.find((d) => d.value === store.selectedDuration)?.name ??
		"Quarter note";
	return store.dotted ? `Dotted ${name.toLowerCase()}` : name;
});

const readout = computed(
	() =>
		`${store.currentPart?.name ?? "No part"} · bar ${position.value.bar}, beat ${
			position.value.beat
		} · ${selection.value}`,
);

// Every cursor move is spoken, which is how a non-sighted user follows the
// caret at all.
watch(readout, (value) => ui.announce(value));
</script>

<template>
	<footer
		class="on-shell flex items-center gap-4 border-t border-shell-2 bg-shell px-3 py-1.5 text-[11.5px] text-shell-ink print:hidden"
	>
		<button
			class="btn btn-quiet h-7 gap-1.5 px-2"
			:aria-pressed="store.isPlaying"
			@click="store.togglePlay()"
		>
			<component
				:is="store.isPlaying ? Pause : Play"
				class="h-3.5 w-3.5"
				:class="store.isPlaying ? 'text-saffron' : ''"
			/>
			{{ store.isPlaying ? "Stop" : "Play" }}
			<kbd class="keycap ml-0.5">Space</kbd>
		</button>

		<span class="h-4 w-px shrink-0 bg-shell-3" />

		<p class="flex min-w-0 items-center gap-2.5">
			<span class="truncate font-medium text-paper">
				{{ store.currentPart?.name ?? "No part" }}
			</span>
			<span class="numeral shrink-0">
				bar {{ position.bar }} · beat {{ position.beat }}
			</span>
			<span class="hidden truncate sm:inline">{{ selection }}</span>
		</p>

		<p class="ml-auto flex shrink-0 items-center gap-2">
			<span class="hidden sm:inline">Writing</span>
			<span class="font-medium text-paper">{{ armed }}</span>
		</p>

		<span class="h-4 w-px shrink-0 bg-shell-3" />

		<span class="hidden shrink-0 items-center gap-1.5 md:flex">
			<kbd class="keycap">?</kbd> keyboard map
		</span>
		<span class="hidden shrink-0 items-center gap-1.5 md:flex">
			<kbd class="keycap">{{ MOD }}</kbd
			><kbd class="keycap">K</kbd> commands
		</span>

		<p class="sr-only" role="status" aria-live="polite">
			{{ ui.announcement }}
		</p>
	</footer>
</template>
