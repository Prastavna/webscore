<script setup lang="ts">
// The score as words, for a screen reader or a quick audit of what is written.

import { Copy } from "lucide-vue-next";
import { computed, ref } from "vue";
import { toast } from "vue-sonner";

import { scoreAsText } from "@/core/score-text";
import { useScoreStore } from "@/stores/score";

import DialogShell from "../ui/DialogShell.vue";

const emit = defineEmits<{ close: [] }>();
const store = useScoreStore();
const text = computed(() => scoreAsText(store.score));
const status = ref("");

async function copy() {
	try {
		await navigator.clipboard.writeText(text.value);
		status.value = "Score text copied.";
		toast.success("Score text copied");
	} catch {
		status.value = "Could not copy — select the text instead.";
	}
}
</script>

<template>
	<DialogShell
		title="Read the score as text"
		subtitle="Parts, bars, durations, pitches, chords and words in reading order."
		width="max-w-2xl"
		@close="emit('close')"
	>
		<pre
			class="scrollbar-thin max-h-[55vh] overflow-auto rounded-[3px] border border-rule bg-paper p-3 font-mono text-[11.5px] leading-relaxed whitespace-pre-wrap text-ink-2"
			aria-label="Score text"
			data-autofocus
			tabindex="0"
			>{{ text }}</pre>
		<p v-if="status" class="mt-2 text-[11.5px] text-ink-3" role="status">
			{{ status }}
		</p>

		<template #footer>
			<button class="btn btn-lg" @click="copy">
				<Copy class="h-4 w-4" /> Copy the text
			</button>
			<button class="btn btn-ink btn-lg" @click="emit('close')">Done</button>
		</template>
	</DialogShell>
</template>
