<script setup lang="ts">
// The rail holds the things you set and leave set: which part you are editing,
// what the score is in, and what the next note will be. Everything transient
// or occasional lives on the keyboard and in the command palette instead, which
// is what keeps this to three short sections.
import { Plus, Trash2, X } from "lucide-vue-next";
import { computed, ref } from "vue";

import { DURATION_NAMES, TIME_SIGS } from "@/composables/useCommands";
import { useScoreActions } from "@/composables/useScoreActions";
import { INSTRUMENTS, getInstrument } from "@/core/instruments";
import type { Duration } from "@/core/model";
import { KEY_SIGNATURES } from "@/core/pitch";
import { useScoreStore } from "@/stores/score";
import { useUiStore } from "@/stores/ui";

const store = useScoreStore();
const ui = useUiStore();
const actions = useScoreActions();

const addInstrumentId = ref("guitar");

const timeSigLabel = computed(
	() => `${store.score.timeSig.beats}/${store.score.timeSig.beatValue}`,
);

/** On a fretted part the plain digits are frets, so durations move to Shift. */
const onTab = computed(() =>
	store.currentPart
		? !!getInstrument(store.currentPart.instrumentId).strings
		: false,
);

function selectPart(index: number) {
	const part = store.score.parts[index];
	if (!part) return;
	store.setCursor(index, Math.min(store.cursor.eventIndex, part.events.length));
	ui.announce(`${part.name} selected.`);
}

/** Up and down walk the part list, the way they walk any vertical list. */
function onPartKeys(e: KeyboardEvent, index: number) {
	const count = store.score.parts.length;
	let next: number | null = null;
	if (e.key === "ArrowDown") next = (index + 1) % count;
	else if (e.key === "ArrowUp") next = (index - 1 + count) % count;
	else if (e.key === "Home") next = 0;
	else if (e.key === "End") next = count - 1;
	if (next === null) return;
	e.preventDefault();
	selectPart(next);
	partButtons.value[next]?.focus();
}

const partButtons = ref<HTMLButtonElement[]>([]);
const durationButtons = ref<HTMLButtonElement[]>([]);

function onDurationKeys(e: KeyboardEvent, index: number) {
	const count = DURATION_NAMES.length;
	let next: number | null = null;
	if (e.key === "ArrowRight" || e.key === "ArrowDown")
		next = (index + 1) % count;
	else if (e.key === "ArrowLeft" || e.key === "ArrowUp")
		next = (index - 1 + count) % count;
	if (next === null) return;
	e.preventDefault();
	store.setDuration(DURATION_NAMES[next].value as Duration);
	durationButtons.value[next]?.focus();
}

function onTimeSigChange(e: Event) {
	const ts = TIME_SIGS.find(
		(t) => t.label === (e.target as HTMLSelectElement).value,
	);
	if (ts) store.setTimeSig(ts.beats, ts.beatValue);
}
</script>

<template>
	<aside
		class="scrollbar-thin flex max-h-[45vh] shrink-0 gap-6 overflow-auto border-b border-rule bg-plate px-3 py-3 lg:max-h-none lg:w-60 lg:flex-col lg:gap-5 lg:border-b-0 lg:border-r print:hidden"
	>
		<!-- Parts -->
		<section class="min-w-[15rem] lg:min-w-0">
			<div class="mb-1.5 flex items-baseline justify-between">
				<h2 class="stamp">Parts</h2>
				<span class="flex items-center gap-1 text-[10px] text-ink-3">
					<kbd class="keycap">[</kbd><kbd class="keycap">]</kbd>
				</span>
			</div>

			<div role="group" aria-label="Parts in this score" class="space-y-0.5">
				<div
					v-for="(part, i) in store.score.parts"
					:key="part.id"
					class="group flex items-center gap-1"
				>
					<button
						ref="partButtons"
						:tabindex="i === store.cursor.partIndex ? 0 : -1"
						:aria-current="i === store.cursor.partIndex"
						class="flex min-w-0 flex-1 items-center gap-2 rounded-[3px] border px-2 py-1 text-left"
						:class="
							i === store.cursor.partIndex
								? 'border-rubric-ring bg-rubric-soft text-rubric-2'
								: 'border-transparent hover:bg-paper'
						"
						@click="selectPart(i)"
						@keydown="onPartKeys($event, i)"
					>
						<span
							class="numeral w-3.5 shrink-0 text-[10px]"
							:class="
								i === store.cursor.partIndex ? 'text-rubric' : 'text-ink-3'
							"
						>
							{{ i + 1 }}
						</span>
						<span class="min-w-0 flex-1">
							<span class="block truncate text-[12.5px] font-medium">
								{{ part.name }}
							</span>
							<span
								class="block truncate text-[10.5px]"
								:class="
									i === store.cursor.partIndex
										? 'text-rubric-2/70'
										: 'text-ink-3'
								"
							>
								{{ part.events.length }}
								{{ part.events.length === 1 ? "event" : "events" }}
							</span>
						</span>
					</button>
					<button
						v-if="store.score.parts.length > 1"
						class="btn btn-quiet btn-danger btn-icon h-7 w-7 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100"
						:aria-label="`Remove ${part.name}`"
						@click="actions.removePart(i)"
					>
						<X class="h-3.5 w-3.5" />
					</button>
				</div>
			</div>

			<div class="mt-2 flex gap-1">
				<select
					v-model="addInstrumentId"
					aria-label="Instrument to add"
					class="field min-w-0 flex-1 text-[12px]"
				>
					<option
						v-for="instr in INSTRUMENTS"
						:key="instr.id"
						:value="instr.id"
					>
						{{ instr.name }}
					</option>
				</select>
				<button class="btn shrink-0" @click="store.addPart(addInstrumentId)">
					<Plus class="h-3.5 w-3.5" /> Add
				</button>
			</div>
		</section>

		<!-- Score settings -->
		<section class="min-w-[13rem] lg:min-w-0">
			<h2 class="stamp mb-1.5">Score</h2>
			<div class="space-y-2">
				<label class="block">
					<span class="field-label">Tempo</span>
					<span class="flex items-center gap-1.5">
						<span class="text-ink-3">♩=</span>
						<input
							type="number"
							:value="store.score.tempo"
							min="20"
							max="400"
							aria-label="Beats per minute"
							class="field numeral w-20"
							@change="
								store.setTempo(
									Number(($event.target as HTMLInputElement).value),
								)
							"
						/>
						<span class="text-[11px] text-ink-3">BPM</span>
					</span>
				</label>

				<label class="block">
					<span class="field-label">Time signature</span>
					<select
						:value="timeSigLabel"
						class="field w-full"
						@change="onTimeSigChange"
					>
						<option v-for="ts in TIME_SIGS" :key="ts.label" :value="ts.label">
							{{ ts.label }}
						</option>
					</select>
				</label>

				<label class="block">
					<span class="field-label">Key</span>
					<select
						:value="store.score.keyFifths"
						class="field w-full"
						@change="
							store.setKeyFifths(
								Number(($event.target as HTMLSelectElement).value),
							)
						"
					>
						<option
							v-for="k in KEY_SIGNATURES"
							:key="k.fifths"
							:value="k.fifths"
						>
							{{ k.name }}
						</option>
					</select>
				</label>
			</div>
		</section>

		<!-- What the next keystroke writes -->
		<section class="min-w-[13rem] lg:min-w-0">
			<h2 class="stamp mb-1.5">Next note</h2>

			<div
				role="radiogroup"
				aria-label="Note length"
				class="grid grid-cols-3 gap-1"
			>
				<button
					v-for="(d, i) in DURATION_NAMES"
					:key="d.value"
					ref="durationButtons"
					role="radio"
					:aria-checked="store.selectedDuration === d.value"
					:aria-label="d.name"
					:tabindex="store.selectedDuration === d.value ? 0 : -1"
					class="flex flex-col items-center gap-0.5 rounded-[3px] border py-1"
					:class="
						store.selectedDuration === d.value
							? 'border-ink bg-ink text-paper'
							: 'border-rule-2 bg-paper hover:border-ink-3'
					"
					@click="store.setDuration(d.value)"
					@keydown="onDurationKeys($event, i)"
				>
					<span class="numeral text-[12px] font-semibold leading-none">
						{{ d.short }}
					</span>
					<kbd
						class="keycap h-4 min-w-4 border-0 bg-transparent px-0 text-[9px]"
						:class="
							store.selectedDuration === d.value
								? 'text-paper/70'
								: 'text-ink-3'
						"
					>
						{{ onTab ? `⇧${d.key}` : d.key }}
					</kbd>
				</button>
			</div>

			<div class="mt-1.5 flex gap-1">
				<button
					class="btn flex-1"
					:aria-pressed="store.dotted"
					:class="store.dotted ? 'btn-ink' : ''"
					@click="store.toggleDot()"
				>
					Dotted <kbd class="keycap">.</kbd>
				</button>
				<button class="btn flex-1" @click="store.insertRest()">
					Rest <kbd class="keycap">R</kbd>
				</button>
				<button
					class="btn btn-danger btn-icon"
					aria-label="Delete the selected note"
					@click="store.deleteAtCursor()"
				>
					<Trash2 class="h-3.5 w-3.5" />
				</button>
			</div>
		</section>
	</aside>
</template>
