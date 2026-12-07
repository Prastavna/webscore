<script setup lang="ts">
import { AlertTriangle, Loader2, Sparkles, Wand2 } from "lucide-vue-next";
import { computed, ref } from "vue";
import { toast } from "vue-sonner";

import { INSTRUMENTS } from "@/core/instruments";
import type { Score } from "@/core/model";
import { partEvents } from "@/core/model";
import { KEY_SIGNATURES } from "@/core/pitch";
import { compose } from "@/lib/ai-compose";
import type { ScoreResult } from "@/lib/ai-score";
import { useAiKeyStore } from "@/stores/ai-key";
import { useDiagnosticsStore } from "@/stores/diagnostics";
import { useScoreStore } from "@/stores/score";

import DialogShell from "../ui/DialogShell.vue";
import AiProviderPanel from "./AiProviderPanel.vue";

const emit = defineEmits<{ close: [] }>();
const store = useScoreStore();
const keyStore = useAiKeyStore();
const diagnostics = useDiagnosticsStore();

type Stage = "prompt" | "working" | "preview";

const stage = ref<Stage>("prompt");
const errorMessage = ref("");
const result = ref<ScoreResult | null>(null);
const controller = ref<AbortController | null>(null);

const prompt = ref("");
const selectedInstruments = ref<string[]>([]);
const bars = ref(16);

const BAR_COUNTS = [4, 8, 16, 24, 32];

const IDEAS = [
	"A slow 12-bar blues in A for guitar, bass and drums",
	"A bright piano waltz in 3/4 with a singing right-hand melody",
	"A driving rock riff for guitar and drums in E minor",
	"A gentle flute and piano duet, sparse and open",
];

const canCompose = computed(
	() => keyStore.isConfigured && prompt.value.trim().length > 2,
);

const previewParts = computed(() =>
	(result.value?.score.parts ?? []).map((part) => ({
		name: part.name,
		noteCount: partEvents(part).filter((e) => !e.rest).length,
	})),
);

const previewKey = computed(
	() =>
		KEY_SIGNATURES.find((k) => k.fifths === result.value?.score.keyFifths)
			?.name ?? "C major",
);

function toggleInstrument(id: string) {
	const index = selectedInstruments.value.indexOf(id);
	if (index >= 0) selectedInstruments.value.splice(index, 1);
	else selectedInstruments.value.push(id);
}

async function run() {
	errorMessage.value = "";
	stage.value = "working";
	controller.value = new AbortController();

	try {
		result.value = await compose({
			prompt: prompt.value,
			instrumentIds: selectedInstruments.value,
			bars: bars.value,
			config: keyStore.config,
			signal: controller.value.signal,
		});
		stage.value = "preview";
	} catch (err) {
		// Cancelling is a user action, not a failure to report back to them.
		if (!controller.value?.signal.aborted) {
			errorMessage.value =
				err instanceof Error ? err.message : "Something went wrong.";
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

function accept() {
	const score = result.value?.score as Score | undefined;
	if (!score) return;
	// loadScore snapshots first, so this stays undoable.
	store.loadScore(score);
	diagnostics.record("ai_used", {
		task: "compose",
		parts: score.parts.length,
	});
	toast.success(`Loaded "${score.title}"`);
	emit("close");
}
</script>

<template>
	<DialogShell
		title="Write a score with AI"
		subtitle="Describe the music. The model returns notation; WebScore does the note maths."
		@close="emit('close')"
	>
		<p v-if="errorMessage" class="note-hint mb-3 px-3 py-2">
			{{ errorMessage }}
		</p>

		<!-- 1. Prompt -->
		<div v-if="stage === 'prompt'" class="space-y-4">
			<AiProviderPanel />

			<div>
				<label class="field-label" for="compose-prompt">
					What should the model write?
				</label>
				<textarea
					id="compose-prompt"
					v-model="prompt"
					data-autofocus
					rows="3"
					placeholder="A slow 12-bar blues in A for guitar, bass and drums"
					class="field w-full resize-y"
				/>
				<div class="mt-1.5 flex flex-wrap gap-1.5">
					<button
						v-for="idea in IDEAS"
						:key="idea"
						class="chip text-[11.5px]"
						@click="prompt = idea"
					>
						{{ idea }}
					</button>
				</div>
			</div>

			<div>
				<p class="field-label">Instruments</p>
				<div class="flex flex-wrap gap-1.5">
					<button
						v-for="instrument in INSTRUMENTS"
						:key="instrument.id"
						class="chip"
						:aria-pressed="selectedInstruments.includes(instrument.id)"
						@click="toggleInstrument(instrument.id)"
					>
						{{ instrument.name }}
					</button>
				</div>
				<p class="mt-1.5 text-[11.5px] text-ink-3">
					Pick none and the model chooses a line-up to suit the request.
				</p>
			</div>

			<label class="block">
				<span class="field-label">Length</span>
				<select v-model.number="bars" class="field">
					<option v-for="n in BAR_COUNTS" :key="n" :value="n">
						{{ n }} bars
					</option>
				</select>
			</label>
		</div>

		<!-- 2. Working -->
		<div v-else-if="stage === 'working'" class="py-12 text-center">
			<Loader2 class="mx-auto h-6 w-6 animate-spin text-ink-3" />
			<p class="mt-3 font-medium">Composing…</p>
			<p class="mt-1 text-[11.5px] text-ink-3">
				Writing {{ bars }} bars usually takes under a minute.
			</p>
		</div>

		<!-- 3. Preview -->
		<div v-else-if="stage === 'preview' && result" class="space-y-4">
			<label class="block">
				<span class="field-label">Title</span>
				<input
					v-model="result.score.title"
					data-autofocus
					class="field w-full"
				/>
			</label>

			<dl class="grid grid-cols-3 gap-2">
				<div class="panel p-2">
					<dt class="stamp">Tempo</dt>
					<dd class="numeral mt-0.5 font-medium">
						{{ result.score.tempo }} BPM
					</dd>
				</div>
				<div class="panel p-2">
					<dt class="stamp">Time</dt>
					<dd class="numeral mt-0.5 font-medium">
						{{ result.score.timeSig.beats }}/{{
							result.score.timeSig.beatValue
						}}
					</dd>
				</div>
				<div class="panel p-2">
					<dt class="stamp">Key</dt>
					<dd class="mt-0.5 font-medium">{{ previewKey }}</dd>
				</div>
			</dl>

			<ul class="panel divide-y divide-rule">
				<li
					v-for="part in previewParts"
					:key="part.name"
					class="flex items-center justify-between px-3 py-1.5"
				>
					<span class="font-medium">{{ part.name }}</span>
					<span class="numeral text-ink-3">{{ part.noteCount }} notes</span>
				</li>
			</ul>

			<p v-if="result.notes" class="note-hint flex gap-2 p-3 text-[11.5px]">
				<Sparkles class="mt-0.5 h-3.5 w-3.5 shrink-0" />
				<span>{{ result.notes }}</span>
			</p>

			<div v-if="result.warnings.length" class="note-warn p-3 text-[11.5px]">
				<p class="flex items-center gap-1.5 font-medium">
					<AlertTriangle class="h-3.5 w-3.5" /> Corrected while reading the
					notation
				</p>
				<ul class="mt-1.5 list-disc space-y-0.5 pl-4">
					<li v-for="warning in result.warnings" :key="warning">
						{{ warning }}
					</li>
				</ul>
			</div>

			<p class="text-[11.5px] text-ink-3">
				Using this score replaces the one in the editor. Ctrl+Z brings it back.
			</p>
		</div>

		<template #footer>
			<button v-if="stage === 'working'" class="btn btn-lg" @click="cancel">
				Cancel
			</button>
			<template v-else-if="stage === 'preview'">
				<button class="btn btn-lg" @click="stage = 'prompt'">
					Adjust request
				</button>
				<button class="btn btn-lg btn-ink" @click="accept">
					Use this score
				</button>
			</template>
			<button
				v-else
				class="btn btn-lg btn-ink"
				:disabled="!canCompose"
				@click="run"
			>
				<Wand2 class="h-4 w-4" /> Compose
			</button>
		</template>
	</DialogShell>
</template>
