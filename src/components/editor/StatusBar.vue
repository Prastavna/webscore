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
import { measureStartIndices } from "@/core/bars";
import { getDrum, getInstrument } from "@/core/instruments";
import { PPQ, eventStartTicks } from "@/core/model";
import { midiToName, toWrittenMidi } from "@/core/pitch";
import { formatSpeed, loopLabel } from "@/core/practice";
import { usePracticeStore } from "@/stores/practice";
import { useScoreStore } from "@/stores/score";
import { useSettingsStore } from "@/stores/settings";
import { useUiStore } from "@/stores/ui";

const store = useScoreStore();
const settings = useSettingsStore();
const practice = usePracticeStore();
const ui = useUiStore();

const instrument = computed(() =>
	store.currentPart ? getInstrument(store.currentPart.instrumentId) : null,
);

/**
 * The offset the staff is drawn with. A selected pitch is named the way it is
 * drawn, so a written D on a Bb clarinet reads as D and sounds as C.
 */
const writtenOffset = computed(() => store.displayOffsetFor(store.currentPart));

/** Whether this part transposes at all — which the view does not change. */
const transposes = computed(() => store.currentWrittenTranspose !== 0);

const viewLabel = computed(() =>
	settings.concertPitch ? "Concert pitch" : "Written pitch",
);

/** Bar and beat the cursor sits on, both counted from 1 the way players do. */
const position = computed(() => {
	const events = store.currentVoiceEvents;
	const starts = eventStartTicks(events);
	const barStarts = measureStartIndices(
		events,
		store.score.timeSig,
		store.score.pickup,
	);
	const measureCount = Math.max(1, barStarts.length - 1);
	const at = Math.min(store.cursor.eventIndex, events.length);
	let measure = 0;
	for (let m = 0; m < measureCount; m++) {
		if ((barStarts[m] ?? 0) <= at) measure = m;
	}
	const measureStart = starts[barStarts[measure] ?? 0] ?? 0;
	const tick =
		(starts[Math.min(store.cursor.eventIndex, starts.length - 1)] ?? 0) -
		measureStart;
	const perBeat = (PPQ * 4) / store.score.timeSig.beatValue;
	return {
		bar: store.score.pickup ? measure : measure + 1,
		beat: Math.floor(Math.max(0, tick) / perBeat) + 1,
	};
});

/** Which independent voice the caret is on, when the staff carries more than one. */
const voiceLabel = computed(() =>
	store.currentVoiceCount > 1 ? `voice ${store.cursor.voiceIndex + 1}` : "",
);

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
				? `${midiToName(toWrittenMidi(n.midi, writtenOffset.value))} (string ${n.string}, fret ${n.fret})`
				: midiToName(toWrittenMidi(n.midi, writtenOffset.value)),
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
		`${store.currentPart?.name ?? "No part"}${voiceLabel.value ? ` (${voiceLabel.value})` : ""} · bar ${position.value.bar}, beat ${
			position.value.beat
		} · ${selection.value}${store.selectionLabel ? ` · ${store.selectionLabel}` : ""}${transposes.value ? ` · ${viewLabel.value}` : ""}`,
);

// Every cursor move is spoken, which is how a non-sighted user follows the
// caret at all.
watch(readout, (value) => ui.announce(value));
</script>

<template>
	<footer
		class="on-shell flex items-center gap-2 border-t border-shell-2 bg-shell px-2 py-1.5 text-[11.5px] text-shell-ink sm:gap-4 sm:px-3 print:hidden"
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
			<kbd class="keycap ml-0.5 hidden sm:inline-flex">Space</kbd>
		</button>

		<span class="h-4 w-px shrink-0 bg-shell-3" />

		<p class="flex min-w-0 items-center gap-2.5">
			<span class="truncate font-medium text-paper">
				{{ store.currentPart?.name ?? "No part" }}
			</span>
			<span class="numeral shrink-0">
				bar {{ position.bar }} · beat {{ position.beat }}
			</span>
			<span v-if="voiceLabel" class="numeral shrink-0 text-shell-ink/80">
				{{ voiceLabel }}
			</span>
			<span
				v-if="store.selectionLabel"
				class="numeral shrink-0 rounded-[2px] border border-shell-3 px-1 text-[10px]"
				:title="store.selectionLabel"
			>
				{{ store.selectionLabel }}
			</span>
			<span
				v-if="practice.loop"
				class="numeral shrink-0 rounded-[2px] border border-shell-3 px-1 text-[10px]"
				:title="`Looping ${loopLabel(practice.loop)}`"
			>
				{{ loopLabel(practice.loop) }}
			</span>
			<span
				v-if="practice.speed !== 1"
				class="numeral shrink-0 text-shell-ink/80"
				title="Practice speed"
			>
				{{ formatSpeed(practice.speed) }}
			</span>
			<span
				v-if="practice.metronome"
				class="numeral shrink-0 text-shell-ink/80"
				title="Metronome on"
			>
				click
			</span>
			<button
				v-if="transposes"
				class="btn btn-quiet hidden h-6 shrink-0 px-1.5 text-[10.5px] sm:flex"
				:aria-pressed="settings.concertPitch"
				:title="`Switch between written and concert pitch (${viewLabel})`"
				@click="settings.toggleConcertPitch()"
			>
				{{ settings.concertPitch ? "Concert" : "Written" }}
			</button>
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
