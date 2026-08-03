<script setup lang="ts">
import { INSTRUMENTS } from "@/core/instruments";
import type { Score } from "@/core/model";
import { KEY_SIGNATURES } from "@/core/pitch";
import { compose } from "@/lib/ai-compose";
import type { ScoreResult } from "@/lib/ai-score";
import { useAiKeyStore } from "@/stores/ai-key";
import { useScoreStore } from "@/stores/score";
import { AlertTriangle, Loader2, Sparkles, Wand2, X } from "lucide-vue-next";
import { computed, ref } from "vue";
import { toast } from "vue-sonner";
import AiKeyPanel from "./AiKeyPanel.vue";

const emit = defineEmits<{ close: [] }>();
const store = useScoreStore();
const keyStore = useAiKeyStore();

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
	() => keyStore.hasKey && prompt.value.trim().length > 2,
);

const previewParts = computed(() =>
	(result.value?.score.parts ?? []).map((part) => ({
		name: part.name,
		noteCount: part.events.filter((e) => !e.rest).length,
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
			apiKey: keyStore.apiKey,
			baseUrl: keyStore.baseUrl,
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
	toast.success(`Loaded "${score.title}"`);
	emit("close");
}
</script>

<template>
  <div
    class="fixed inset-0 z-50 flex items-start justify-center bg-black/30 p-4 pt-16 print:hidden"
    @click.self="emit('close')"
  >
    <div class="flex max-h-[85vh] w-full max-w-xl flex-col rounded-lg border bg-white shadow-xl">
      <div class="flex items-center justify-between border-b px-4 py-3">
        <h2 class="flex items-center gap-2 font-semibold">
          <Wand2 class="h-4 w-4" /> Compose with AI
        </h2>
        <button @click="emit('close')" class="text-gray-400 hover:text-gray-700">
          <X class="h-4 w-4" />
        </button>
      </div>

      <div class="min-h-0 flex-1 overflow-y-auto p-4">
        <p
          v-if="errorMessage"
          class="mb-3 rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
        >
          {{ errorMessage }}
        </p>

        <!-- 1. Prompt -->
        <div v-if="stage === 'prompt'" class="space-y-4">
          <AiKeyPanel />

          <!-- The request -->
          <div>
            <label class="mb-1 block text-sm font-medium">What should Claude write?</label>
            <textarea
              v-model="prompt"
              rows="3"
              placeholder="A slow 12-bar blues in A for guitar, bass and drums"
              class="w-full resize-y rounded border px-3 py-2 text-sm"
            />
            <div class="mt-1.5 flex flex-wrap gap-1.5">
              <button
                v-for="idea in IDEAS"
                :key="idea"
                @click="prompt = idea"
                class="rounded-full border border-gray-300 px-2.5 py-1 text-xs text-gray-600 hover:bg-gray-50"
              >
                {{ idea }}
              </button>
            </div>
          </div>

          <div>
            <p class="mb-1.5 text-sm font-medium">Instruments</p>
            <div class="flex flex-wrap gap-2">
              <button
                v-for="instrument in INSTRUMENTS"
                :key="instrument.id"
                @click="toggleInstrument(instrument.id)"
                class="rounded-full border px-3 py-1 text-sm transition-colors"
                :class="selectedInstruments.includes(instrument.id)
                  ? 'border-blue-500 bg-blue-50 text-blue-700'
                  : 'border-gray-300 hover:bg-gray-50'"
              >
                {{ instrument.name }}
              </button>
            </div>
            <p class="mt-1.5 text-xs text-gray-500">
              Pick none and Claude chooses a line-up to suit the request.
            </p>
          </div>

          <label class="block">
            <span class="mb-1 block text-sm font-medium">Length</span>
            <select v-model.number="bars" class="rounded border px-2 py-1.5 text-sm">
              <option v-for="n in BAR_COUNTS" :key="n" :value="n">{{ n }} bars</option>
            </select>
          </label>
        </div>

        <!-- 2. Working -->
        <div v-else-if="stage === 'working'" class="py-10 text-center">
          <Loader2 class="mx-auto h-6 w-6 animate-spin text-gray-400" />
          <p class="mt-3 text-sm font-medium">Composing…</p>
          <p class="mt-1 text-xs text-gray-500">
            Writing {{ bars }} bars usually takes under a minute.
          </p>
        </div>

        <!-- 3. Preview -->
        <div v-else-if="stage === 'preview' && result" class="space-y-4">
          <div>
            <label class="mb-1 block text-sm font-medium">Title</label>
            <input v-model="result.score.title" class="w-full rounded border px-2 py-1.5 text-sm" />
          </div>

          <dl class="grid grid-cols-3 gap-2 text-sm">
            <div class="rounded border p-2">
              <dt class="text-xs text-gray-500">Tempo</dt>
              <dd class="font-medium">{{ result.score.tempo }} BPM</dd>
            </div>
            <div class="rounded border p-2">
              <dt class="text-xs text-gray-500">Time</dt>
              <dd class="font-medium">
                {{ result.score.timeSig.beats }}/{{ result.score.timeSig.beatValue }}
              </dd>
            </div>
            <div class="rounded border p-2">
              <dt class="text-xs text-gray-500">Key</dt>
              <dd class="font-medium">{{ previewKey }}</dd>
            </div>
          </dl>

          <ul class="divide-y rounded border">
            <li
              v-for="part in previewParts"
              :key="part.name"
              class="flex items-center justify-between px-3 py-2 text-sm"
            >
              <span class="font-medium">{{ part.name }}</span>
              <span class="text-gray-500">{{ part.noteCount }} notes</span>
            </li>
          </ul>

          <p
            v-if="result.notes"
            class="flex gap-2 rounded border bg-blue-50 p-3 text-xs text-blue-900"
          >
            <Sparkles class="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{{ result.notes }}</span>
          </p>

          <div
            v-if="result.warnings.length"
            class="rounded border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900"
          >
            <p class="flex items-center gap-1.5 font-medium">
              <AlertTriangle class="h-3.5 w-3.5" /> Corrected while reading the notation
            </p>
            <ul class="mt-1.5 list-disc space-y-0.5 pl-4">
              <li v-for="warning in result.warnings" :key="warning">{{ warning }}</li>
            </ul>
          </div>

          <p class="text-xs text-gray-500">
            Accepting replaces the score in the editor — you can undo with Ctrl+Z.
          </p>
        </div>
      </div>

      <div class="flex justify-end gap-2 border-t px-4 py-3">
        <button
          v-if="stage === 'working'"
          @click="cancel"
          class="rounded border px-3 py-1.5 text-sm hover:bg-gray-50"
        >
          Cancel
        </button>
        <template v-else-if="stage === 'preview'">
          <button
            @click="stage = 'prompt'"
            class="rounded border px-3 py-1.5 text-sm hover:bg-gray-50"
          >
            Adjust request
          </button>
          <button
            @click="accept"
            class="rounded bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700"
          >
            Use this score
          </button>
        </template>
        <button
          v-else
          @click="run"
          :disabled="!canCompose"
          class="flex items-center gap-1.5 rounded bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
        >
          <Wand2 class="h-4 w-4" /> Compose
        </button>
      </div>
    </div>
  </div>
</template>
