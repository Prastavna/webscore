<script setup lang="ts">
// Edit one selected passage with the user's own key.
//
// The dialog owns the task, the preview and the accept/reject decision. The
// deterministic side lives in `core/ai-selection.ts` and `lib/ai-selection.ts`;
// this component never parses notation or writes a tick.

import {
	AlertTriangle,
	ArrowRight,
	Check,
	Loader2,
	Sparkles,
	Wand2,
} from "lucide-vue-next";
import { computed, ref } from "vue";
import { toast } from "vue-sonner";

import {
	type SelectionTask,
	type SelectionTaskId,
	estimateSelectionCost,
	eventsToNotation,
	tasksFor,
} from "@/core/ai-selection";
import { getInstrument } from "@/core/instruments";
import {
	type SelectionEditResult,
	editSelection,
	selectionPrompts,
} from "@/lib/ai-selection";
import { useAiKeyStore } from "@/stores/ai-key";
import { useDiagnosticsStore } from "@/stores/diagnostics";
import { useScoreStore } from "@/stores/score";

import DialogShell from "../ui/DialogShell.vue";
import AiKeyPanel from "./AiKeyPanel.vue";

const emit = defineEmits<{ close: [] }>();
const store = useScoreStore();
const keyStore = useAiKeyStore();
const diagnostics = useDiagnosticsStore();

type Stage = "prompt" | "working" | "preview";

const stage = ref<Stage>("prompt");
const errorMessage = ref("");
const result = ref<SelectionEditResult | null>(null);
const controller = ref<AbortController | null>(null);
const instruction = ref("");
const taskId = ref<SelectionTaskId>("simplify");

const range = computed(() => store.selection);
const part = computed(() =>
	range.value ? (store.score.parts[range.value.partIndex] ?? null) : null,
);
const selected = computed(() => store.selectionEvents);
const instrument = computed(() =>
	part.value ? getInstrument(part.value.instrumentId) : null,
);
const hasLyrics = computed(() =>
	selected.value.some((event) => (event.lyrics?.length ?? 0) > 0),
);

const taskList = computed<SelectionTask[]>(() =>
	part.value
		? tasksFor(part.value.instrumentId, hasLyrics.value)
		: tasksFor("piano", false),
);
const task = computed<SelectionTask>(
	() =>
		taskList.value.find((candidate) => candidate.id === taskId.value) ??
		taskList.value[0],
);
const bars = computed(() => {
	const selectedRange = range.value;
	if (!selectedRange) return [];
	return eventsToNotation(
		selected.value,
		store.score.timeSig,
		selectedRange.start === 0 ? store.score.pickup : undefined,
	);
});
const scope = computed(() => store.selectionLabel || "No passage selected");

const request = computed(() => {
	const selectedRange = range.value;
	if (!selectedRange || !task.value) return null;
	return {
		score: store.score,
		partIndex: selectedRange.partIndex,
		staffIndex: selectedRange.staffIndex,
		voiceIndex: selectedRange.voiceIndex,
		start: selectedRange.start,
		end: selectedRange.end,
		task: task.value,
		instruction: instruction.value,
		apiKey: keyStore.apiKey,
		baseUrl: keyStore.baseUrl,
	};
});

const cost = computed(() => {
	const current = request.value;
	if (!current) return null;
	const prompts = selectionPrompts(current);
	return estimateSelectionCost(prompts.system, prompts.user, 2000);
});

const canRun = computed(() => !!range.value && !!task.value && keyStore.hasKey);

const previewRows = computed(() => {
	const current = result.value;
	if (!current) return [];
	const harmonic = current.task === "reharmonize" || current.task === "chords";
	return current.bars.map((bar, index) => ({
		index,
		before: harmonic ? (current.beforeChords?.[index] ?? "") : bar,
		after: harmonic
			? (current.chords?.[index] ?? "")
			: (current.after[index] ?? ""),
		changed: current.changed.includes(index),
	}));
});

function chooseTask(id: SelectionTaskId) {
	taskId.value = id;
	errorMessage.value = "";
}

async function run() {
	const current = request.value;
	if (!current) return;
	stage.value = "working";
	errorMessage.value = "";
	controller.value = new AbortController();
	try {
		result.value = await editSelection({
			...current,
			signal: controller.value.signal,
		});
		stage.value = "preview";
	} catch (error) {
		if (!controller.value.signal.aborted) {
			errorMessage.value =
				error instanceof Error ? error.message : "Something went wrong.";
		}
		stage.value = "prompt";
	} finally {
		controller.value = null;
	}
}

function cancel() {
	controller.value?.abort();
	stage.value = "prompt";
}

function apply() {
	const current = result.value;
	if (!current) return;
	if (current.task === "reharmonize" || current.task === "chords") {
		if (!store.applyChordsToSelection(current.chords ?? [])) {
			toast.error("The selection moved. Select the passage again.");
			return;
		}
		toast.success("Chord symbols written. Undo restores the old ones.");
	} else if (current.events && current.events.length > 0) {
		if (!store.replaceSelection(current.events, "Edit the selection with AI")) {
			toast.error("The selection moved. Select the passage again.");
			return;
		}
		toast.success("Passage replaced. Undo restores the original.");
	} else {
		toast.info("Nothing to apply — the suggestions are for reading.");
	}
	diagnostics.record("ai_used", {
		task: current.task,
		bars: current.barCount,
	});
	emit("close");
}

async function copySuggestions() {
	const text = (result.value?.suggestions ?? []).join("\n");
	if (!text) return;
	try {
		await navigator.clipboard.writeText(text);
		toast.success("Suggestions copied");
	} catch {
		toast.error("Could not copy — select the text instead");
	}
}
</script>

<template>
	<DialogShell
		title="Edit the selection with AI"
		subtitle="Uses your own API key. The passage, never the whole file, is sent."
		width="max-w-2xl"
		@close="emit('close')"
	>
		<p v-if="errorMessage" class="note-hint mb-3 px-3 py-2">
			{{ errorMessage }}
		</p>

		<div v-if="!range" class="py-10 text-center text-ink-3">
			<p>Select a passage first.</p>
			<p class="mx-auto mt-2 max-w-sm text-[11.5px] leading-snug">
				Click a note, then shift-click another (or hold Shift and use the arrow
				keys). A range stays in one staff and voice.
			</p>
		</div>

		<div v-else-if="stage === 'prompt'" class="space-y-4">
			<div class="rounded-[3px] border border-rule bg-plate-2 px-3 py-2">
				<p class="stamp">Passage</p>
				<p class="mt-0.5 text-[12px] font-medium">
					{{ part?.name }} · {{ scope }}
				</p>
				<p class="mt-0.5 text-[11px] text-ink-3">
					{{ instrument?.name }} · {{ bars.length }}
					{{ bars.length === 1 ? "bar" : "bars" }} · concert pitch
				</p>
			</div>

			<div>
				<p class="field-label">What should Claude do?</p>
				<div class="flex flex-wrap gap-1.5">
					<button
						v-for="option in taskList"
						:key="option.id"
						class="chip"
						:class="{ 'chip-on': task.id === option.id }"
						:aria-pressed="task.id === option.id"
						:title="option.description"
						@click="chooseTask(option.id)"
					>
						{{ option.label }}
					</button>
				</div>
				<p class="mt-1.5 text-[11.5px] leading-snug text-ink-3">
					{{ task.description }}
				</p>
			</div>

			<label class="block">
				<span class="field-label">Anything else? (optional)</span>
				<textarea
					v-model="instruction"
					data-autofocus
					rows="2"
					placeholder="Keep the bass line, use more space, stay in A minor…"
					class="field w-full resize-y"
				/>
			</label>

			<div class="flex flex-wrap gap-3 text-[11.5px] text-ink-3">
				<span>
					{{ bars.length }} {{ bars.length === 1 ? "bar" : "bars" }} in the
					request
				</span>
				<span v-if="cost">
					~{{ cost.inputTokens.toLocaleString() }} input tokens, up to
					{{ cost.outputTokens.toLocaleString() }} output · about ${{
						cost.usd.toFixed(3)
					}}
				</span>
			</div>

			<AiKeyPanel />
		</div>

		<div v-else-if="stage === 'working'" class="py-12 text-center">
			<Loader2 class="mx-auto h-6 w-6 animate-spin text-ink-3" />
			<p class="mt-3 font-medium">Working on {{ bars.length }} bars…</p>
			<p v-if="cost" class="mt-1 text-[11.5px] text-ink-3">
				About ${{ cost.usd.toFixed(3) }} at the listed rates
			</p>
		</div>

		<div v-else-if="stage === 'preview' && result" class="space-y-4">
			<div class="flex flex-wrap items-baseline justify-between gap-2">
				<p class="font-medium">
					{{ task.label }} · {{ result.barCount }}
					{{ result.barCount === 1 ? "bar" : "bars" }}
				</p>
				<p class="numeral text-[11px] text-ink-3">
					{{ result.noteCount }} notes in the new passage
				</p>
			</div>

			<div v-if="result.task === 'lyrics'" class="panel divide-y divide-rule">
				<div
					v-for="(suggestion, index) in result.suggestions"
					:key="index"
					class="flex gap-2 px-3 py-2 text-[12px]"
				>
					<span class="numeral text-ink-3">{{ index + 1 }}</span>
					<span>{{ suggestion }}</span>
				</div>
			</div>

			<div v-else class="panel divide-y divide-rule">
				<div
					v-for="row in previewRows"
					:key="row.index"
					class="grid grid-cols-[3.2rem_1fr_auto_1fr] items-center gap-2 px-3 py-1.5 text-[11.5px]"
					:class="row.changed ? 'bg-rubric-soft/50' : ''"
				>
					<span class="numeral text-ink-3">Bar {{ row.index + 1 }}</span>
					<code class="truncate text-ink-2" :title="row.before">
						{{ row.before || "(empty)" }}
					</code>
					<ArrowRight class="h-3 w-3 text-ink-3" />
					<code
						class="truncate font-medium"
						:class="row.changed ? 'text-rubric-2' : 'text-ink-2'"
						:title="row.after"
					>
						{{ row.after || "—" }}
					</code>
				</div>
			</div>

			<p
				v-if="result.explanation"
				class="note-hint flex gap-2 p-3 text-[11.5px]"
			>
				<Sparkles class="mt-0.5 h-3.5 w-3.5 shrink-0" />
				<span>{{ result.explanation }}</span>
			</p>

			<div v-if="result.warnings.length" class="note-warn p-3 text-[11.5px]">
				<p class="flex items-center gap-1.5 font-medium">
					<AlertTriangle class="h-3.5 w-3.5" /> Corrected while reading the
					reply
				</p>
				<ul class="mt-1.5 list-disc space-y-0.5 pl-4">
					<li v-for="warning in result.warnings" :key="warning">
						{{ warning }}
					</li>
				</ul>
			</div>

			<p class="text-[11.5px] text-ink-3">
				Accepting replaces only the selected passage. Ctrl+Z brings the original
				back.
			</p>
		</div>

		<template #footer>
			<button v-if="stage === 'working'" class="btn btn-lg" @click="cancel">
				Cancel
			</button>
			<template v-else-if="stage === 'preview' && result">
				<button
					v-if="result.task === 'lyrics'"
					class="btn btn-lg"
					@click="copySuggestions"
				>
					Copy suggestions
				</button>
				<button class="btn btn-lg" @click="stage = 'prompt'">
					Adjust request
				</button>
				<button
					v-if="result.task !== 'lyrics'"
					class="btn btn-lg btn-ink"
					@click="apply"
				>
					<Check class="h-4 w-4" /> Apply to the selection
				</button>
				<button v-else class="btn btn-lg btn-ink" @click="emit('close')">
					Done
				</button>
			</template>
			<button
				v-else
				class="btn btn-lg btn-ink"
				:disabled="!canRun"
				@click="run"
			>
				<Wand2 class="h-4 w-4" /> Edit the selection
			</button>
		</template>
	</DialogShell>
</template>
