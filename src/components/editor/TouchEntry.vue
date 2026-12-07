<script setup lang="ts">
// The on-screen instrument: a keybed, a fretboard or a kit, chosen by the part
// being written. It is additive — the keyboard still does everything — but a
// phone has no letter keys, and tapping a note is a shorter path than learning
// the shortcuts first.
import { Minus, Plus, X } from "lucide-vue-next";
import { computed, ref, watch } from "vue";

import { DURATION_NAMES } from "@/composables/useCommands";
import { DRUMS, getInstrument, tuningFor } from "@/core/instruments";
import { voiceFor } from "@/core/kits";
import type { DrumKey } from "@/core/model";
import { midiOctave, midiToName } from "@/core/pitch";
import { player } from "@/core/playback";
import { fretboardMidi, pianoKeyboard, pianoRangeLabel } from "@/core/touch";
import { useScoreStore } from "@/stores/score";
import { useSettingsStore } from "@/stores/settings";

const store = useScoreStore();
const settings = useSettingsStore();

const FRETS = Array.from({ length: 13 }, (_, fret) => fret);

const part = computed(() => store.currentPart);
const instrument = computed(() =>
	part.value ? getInstrument(part.value.instrumentId) : null,
);
const isDrums = computed(() => instrument.value?.playback === "drums");
const tuning = computed(() =>
	part.value && !isDrums.value ? tuningFor(part.value) : null,
);
const isTab = computed(
	() => instrument.value?.entryModel === "tab" && !!tuning.value,
);
const isPitched = computed(
	() => !!instrument.value && !isDrums.value && !isTab.value,
);

/** The keybed starts on a C, two octaves at a time. */
const octave = ref(4);
watch(
	() => part.value?.id,
	() => {
		if (!instrument.value) return;
		octave.value = Math.min(
			7,
			Math.max(0, midiOctave(instrument.value.defaultMidi)),
		);
	},
	{ immediate: true },
);

const startMidi = computed(() => (octave.value + 1) * 12);
const keys = computed(() => pianoKeyboard(startMidi.value, 2));
const whiteKeys = computed(() => keys.value.filter((key) => !key.black));
const blackKeys = computed(() => keys.value.filter((key) => key.black));
const rangeLabel = computed(() => pianoRangeLabel(startMidi.value, 2));

const durationName = computed(
	() =>
		DURATION_NAMES.find((d) => d.value === store.selectedDuration)?.name ??
		"Quarter note",
);
const durationLabel = computed(
	() => `${store.dotted ? "Dotted " : ""}${durationName.value.toLowerCase()}`,
);

function shiftOctave(delta: 1 | -1) {
	octave.value = Math.min(7, Math.max(0, octave.value + delta));
}

/** Sound the pitch and write it at the caret, the way a MIDI key would. */
function play(midi: number) {
	const current = part.value;
	if (!current) return;
	player.preview(voiceFor(current.instrumentId, current.kitId), midi, 100);
	store.inputMidiNote(midi);
}

function playFret(stringIndex: number, fret: number) {
	const current = part.value;
	const strings = tuning.value;
	if (!current || !strings) return;
	const midi = fretboardMidi(strings, stringIndex + 1, fret, current.capo ?? 0);
	if (midi === null) return;
	play(midi);
}

function playDrum(key: DrumKey, midi: number) {
	const current = part.value;
	if (!current) return;
	player.preview(voiceFor(current.instrumentId, current.kitId), midi, 100);
	store.inputDrum(key);
}
</script>

<template>
	<section
		role="group"
		aria-label="Touch note entry"
		class="scrollbar-thin max-h-[42vh] shrink-0 overflow-y-auto border-t border-rule bg-paper px-2 pt-1.5 pb-2 text-ink lg:max-h-none print:hidden"
	>
		<div class="mx-auto flex w-full max-w-5xl min-w-0 flex-col gap-1.5">
			<header class="flex min-w-0 items-center gap-2">
				<h2 class="stamp shrink-0">Touch entry</h2>
				<span class="min-w-0 truncate text-[11px] text-ink-2">
					{{ instrument?.name }} · {{ part?.name }}
				</span>
				<span
					class="numeral ml-auto hidden shrink-0 text-[10.5px] text-ink-3 sm:inline"
				>
					{{ durationLabel }}
				</span>
				<button
					type="button"
					class="btn btn-quiet btn-icon h-7 w-7 shrink-0"
					aria-label="Hide touch entry"
					@click="settings.setTouchEntry(false)"
				>
					<X class="h-4 w-4" />
				</button>
			</header>

			<div
				role="group"
				aria-label="Note length"
				class="flex min-w-0 flex-wrap items-center gap-1"
			>
				<span class="numeral shrink-0 text-[10.5px] text-ink-3 sm:hidden">
					{{ durationLabel }}
				</span>
				<button
					v-for="d in DURATION_NAMES"
					:key="d.value"
					type="button"
					class="chip touch-key numeral justify-center px-2 text-[11px]"
					:class="store.selectedDuration === d.value ? 'chip-on' : ''"
					:aria-label="d.name"
					:aria-pressed="store.selectedDuration === d.value"
					:title="d.name"
					@click="store.setDuration(d.value)"
				>
					{{ d.short }}
				</button>
				<button
					type="button"
					class="chip touch-key justify-center px-2 text-[11px]"
					:class="store.dotted ? 'chip-on' : ''"
					:aria-pressed="store.dotted"
					title="Add half the note's length again"
					@click="store.toggleDot()"
				>
					Dot
				</button>
				<button
					type="button"
					class="chip touch-key justify-center px-2 text-[11px]"
					aria-label="Write a rest"
					title="Write a rest at the caret"
					@click="store.insertRest()"
				>
					Rest
				</button>
			</div>

			<!-- Pitched parts: two octaves of keys, with a shift for the register. -->
			<div v-if="isPitched" class="min-w-0">
				<div class="mb-1 flex items-center gap-1.5">
					<button
						type="button"
						class="btn btn-quiet btn-icon h-7 w-7 shrink-0"
						:disabled="octave <= 0"
						aria-label="Shift the keybed down an octave"
						@click="shiftOctave(-1)"
					>
						<Minus class="h-3.5 w-3.5" />
					</button>
					<span
						class="numeral min-w-[6.5rem] text-center text-[11px] text-ink-2"
						aria-live="polite"
					>
						{{ rangeLabel }}
					</span>
					<button
						type="button"
						class="btn btn-quiet btn-icon h-7 w-7 shrink-0"
						:disabled="octave >= 7"
						aria-label="Shift the keybed up an octave"
						@click="shiftOctave(1)"
					>
						<Plus class="h-3.5 w-3.5" />
					</button>
					<span class="ml-1 hidden text-[10.5px] text-ink-3 sm:inline">
						Swipe the keys for the rest of the range.
					</span>
				</div>
				<div class="scrollbar-thin min-w-0 overflow-x-auto pb-1">
					<div
						role="group"
						aria-label="Piano keybed"
						class="piano-keybed relative h-28 select-none"
						:style="{ '--white-keys': whiteKeys.length }"
					>
						<div class="absolute inset-0 flex">
							<button
								v-for="key in whiteKeys"
								:key="key.midi"
								type="button"
								class="touch-key flex flex-1 flex-col justify-end border border-[#b4bac1] bg-white pb-1 text-[9px] text-[#474d57] active:bg-[#eaecee]"
								:aria-label="`Play ${key.label}`"
								@click="play(key.midi)"
							>
								<span aria-hidden="true">{{ key.label }}</span>
							</button>
						</div>
						<div class="pointer-events-none absolute inset-0">
							<button
								v-for="key in blackKeys"
								:key="key.midi"
								type="button"
								class="touch-key pointer-events-auto absolute top-0 h-[60%] rounded-b-[2px] border border-[#16181d] bg-[#16181d] text-white active:bg-[#2b313a]"
								:style="{
									left: `${key.leftPct}%`,
									width: `${key.widthPct}%`,
								}"
								:aria-label="`Play ${key.label}`"
								@click="play(key.midi)"
							>
								<span class="sr-only">{{ key.label }}</span>
							</button>
						</div>
					</div>
				</div>
			</div>

			<!-- Fretted parts: the same open strings the tab staff is written for. -->
			<div
				v-else-if="isTab && tuning"
				role="group"
				aria-label="Fretboard"
				class="min-w-0 space-y-1"
			>
				<div
					v-for="(open, stringIndex) in tuning"
					:key="stringIndex"
					class="flex min-w-0 items-center gap-1"
				>
					<span class="numeral w-4 shrink-0 text-right text-[10px] text-ink-3">
						{{ stringIndex + 1 }}
					</span>
					<span class="numeral w-10 shrink-0 text-[10px] text-ink-2">
						{{ midiToName(open + (part?.capo ?? 0)) }}
					</span>
					<div
						class="scrollbar-thin flex min-w-0 flex-1 gap-0.5 overflow-x-auto pb-0.5"
					>
						<button
							v-for="fret in FRETS"
							:key="fret"
							type="button"
							class="touch-key numeral h-8 w-8 shrink-0 rounded-[2px] border text-[11px]"
							:class="
								fret === 0
									? 'border-rule-2 bg-plate text-ink-2'
									: 'border-rule-2 bg-paper text-ink'
							"
							:aria-label="`String ${stringIndex + 1}, fret ${fret}`"
							@click="playFret(stringIndex, fret)"
						>
							{{ fret }}
						</button>
					</div>
				</div>
			</div>

			<!-- Percussion: one pad per written voice, named as the staff names it. -->
			<div
				v-else-if="isDrums"
				role="group"
				aria-label="Drum pads"
				class="grid min-w-0 grid-cols-4 gap-1 sm:grid-cols-8"
			>
				<button
					v-for="drum in DRUMS"
					:key="drum.key"
					type="button"
					class="flex min-h-11 min-w-0 flex-col items-center justify-center rounded-[3px] border border-rule-2 bg-paper px-1 py-0.5 text-[10.5px] text-ink-2"
					:aria-label="`Play ${drum.name}`"
					@click="playDrum(drum.key, drum.gmMidi)"
				>
					<span class="w-full truncate text-center font-medium">
						{{ drum.shortName }}
					</span>
					<kbd class="keycap h-4 min-w-4 px-0.5 text-[9px]">
						{{ drum.shortcut.toUpperCase() }}
					</kbd>
				</button>
			</div>
		</div>
	</section>
</template>

<style scoped>
.touch-key {
	touch-action: manipulation;
}

/* A narrow pointer gets compact keys; a finger gets keys wide enough to hit. */
.piano-keybed {
	min-width: calc(var(--white-keys, 14) * 2.25rem);
}

@media (pointer: coarse) {
	.touch-key {
		min-width: 2.75rem;
		min-height: 2.75rem;
	}

	.piano-keybed {
		min-width: calc(var(--white-keys, 14) * 4.5rem);
		height: 8.5rem;
	}
}
</style>
