<script setup lang="ts">
// Offline WAV export: a mix or one file per part, with a progress bar and a
// cancel that stops before a blob is made.

import { Download, Loader2, Music2 } from "lucide-vue-next";
import { computed, onBeforeUnmount, ref } from "vue";
import { toast } from "vue-sonner";

import { renderScoreToWav, scoreDurationSeconds } from "@/core/audio-export";
import { partIsAudible } from "@/core/mix";
import { useDiagnosticsStore } from "@/stores/diagnostics";
import { useScoreStore } from "@/stores/score";

import DialogShell from "../ui/DialogShell.vue";

const emit = defineEmits<{ close: [] }>();

const store = useScoreStore();
const diagnostics = useDiagnosticsStore();
const mode = ref<"mix" | "stems">("mix");
const busy = ref(false);
const progress = ref(0);
const stage = ref("");
const controller = ref<AbortController | null>(null);

const duration = computed(() => scoreDurationSeconds(store.score));
const durationLabel = computed(() => {
	const seconds = Math.ceil(duration.value);
	const minutes = Math.floor(seconds / 60);
	const rest = seconds % 60;
	return minutes > 0
		? `${minutes}:${String(rest).padStart(2, "0")}`
		: `${rest}s`;
});

const audibleCount = computed(
	() =>
		store.score.parts.filter((part) => partIsAudible(part, store.score)).length,
);

function download(blob: Blob, filename: string) {
	const url = URL.createObjectURL(blob);
	const anchor = document.createElement("a");
	anchor.href = url;
	anchor.download = filename;
	anchor.click();
	window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

async function start() {
	if (busy.value) return;
	busy.value = true;
	progress.value = 0;
	stage.value = "Preparing";
	const abort = new AbortController();
	controller.value = abort;
	try {
		const files = await renderScoreToWav(
			JSON.parse(JSON.stringify(store.score)),
			{
				stems: mode.value === "stems",
				signal: abort.signal,
				onProgress: (value, label) => {
					progress.value = Math.max(0, Math.min(1, value));
					stage.value = label;
				},
			},
		);
		progress.value = 1;
		stage.value = "Downloading";
		for (const file of files) {
			download(file.blob, file.filename);
			// Browsers can drop a burst of downloads; a beat between files keeps
			// a stems export from looking like one file.
			await new Promise((resolve) => window.setTimeout(resolve, 250));
		}
		toast.success(
			files.length === 1
				? `Exported ${files[0].filename}`
				: `Exported ${files.length} stems`,
		);
		diagnostics.record("score_exported", {
			format: "wav",
			files: files.length,
			stems: mode.value === "stems",
		});
		emit("close");
	} catch (err) {
		if (err instanceof DOMException && err.name === "AbortError") {
			stage.value = "Cancelled";
			toast.info("WAV export cancelled.");
			return;
		}
		toast.error(err instanceof Error ? err.message : "WAV export failed");
		stage.value = "";
	} finally {
		busy.value = false;
		controller.value = null;
	}
}

function cancel() {
	if (busy.value) {
		controller.value?.abort();
		stage.value = "Cancelling…";
		return;
	}
	emit("close");
}

onBeforeUnmount(() => controller.value?.abort());
</script>

<template>
	<DialogShell
		title="Export a WAV file"
		subtitle="Rendered offline in this browser; nothing is uploaded"
		width="max-w-lg"
		@close="cancel()"
	>
		<div class="space-y-3">
			<div class="rounded-[3px] border border-rule-2 bg-paper p-3">
				<div class="flex items-center gap-2">
					<Music2 class="h-4 w-4 shrink-0 text-ink-3" />
					<div class="min-w-0 flex-1">
						<p class="truncate text-[13px] font-medium">
							{{ store.score.title }}
						</p>
						<p class="text-[11px] text-ink-3">
							{{ durationLabel }} · {{ audibleCount }}
							{{ audibleCount === 1 ? "part" : "parts" }} · 44.1 kHz stereo
						</p>
					</div>
				</div>
			</div>

			<fieldset class="space-y-1">
				<legend class="field-label">What to render</legend>
				<label class="flex items-start gap-2 text-[12px] text-ink-2">
					<input v-model="mode" type="radio" value="mix" :disabled="busy" />
					<span>
						<span class="font-medium text-ink">One mix</span>
						<span class="block text-[10.5px] text-ink-3">
							Every audible part, with the mixer's levels and master volume.
						</span>
					</span>
				</label>
				<label class="flex items-start gap-2 text-[12px] text-ink-2">
					<input v-model="mode" type="radio" value="stems" :disabled="busy" />
					<span>
						<span class="font-medium text-ink">One file per part</span>
						<span class="block text-[10.5px] text-ink-3">
							A stem for each audible part, named after the score and part.
						</span>
					</span>
				</label>
			</fieldset>

			<div
				v-if="busy"
				class="rounded-[3px] border border-rule-2 bg-plate px-3 py-2"
				aria-live="polite"
			>
				<div class="flex items-center gap-2 text-[11.5px] text-ink-2">
					<Loader2 class="h-3.5 w-3.5 animate-spin" />
					<span class="min-w-0 flex-1 truncate">{{ stage }}</span>
					<span class="numeral shrink-0">
						{{ Math.round(progress * 100) }}%
					</span>
				</div>
				<div class="mt-1.5 h-1 overflow-hidden rounded-full bg-rule-2">
					<div
						class="h-full bg-ink transition-[width]"
						:style="{ width: `${Math.round(progress * 100)}%` }"
					/>
				</div>
			</div>

			<p class="text-[10.5px] leading-snug text-ink-3">
				Sampled kits render from the same cache the player uses. A sample that
				cannot be fetched falls back to the built-in synth rather than failing
				the export. Bar-tempo changes are not applied, matching local playback.
			</p>
		</div>

		<template #footer>
			<button class="btn" @click="cancel()">
				{{ busy ? "Cancel render" : "Cancel" }}
			</button>
			<button class="btn btn-ink gap-1.5" :disabled="busy" @click="start()">
				<Download class="h-3.5 w-3.5" />
				{{ busy ? "Rendering…" : "Export WAV" }}
			</button>
		</template>
	</DialogShell>
</template>
