<script setup lang="ts">
// One short hint at a time, chosen from what the editor can see.
//
// The tip is not a modal and does not steal focus. Closing one remembers that
// choice in this browser; Settings → Help can bring them back.

import { Lightbulb, X } from "lucide-vue-next";
import { computed } from "vue";

import { useScoreStore } from "@/stores/score";
import { useSettingsStore } from "@/stores/settings";

const store = useScoreStore();
const settings = useSettingsStore();

interface Tip {
	id: string;
	text: string;
}

const candidates = computed<Tip[]>(() => {
	const tips: Tip[] = [];
	if (store.hasSelection) {
		tips.push({
			id: "selection",
			text: "Ctrl/Cmd+C copies the selection, V pastes at the caret, and Ctrl/Cmd+Shift+A asks AI to edit it.",
		});
	}
	if (store.hasNotes) {
		tips.push({
			id: "practice",
			text: "Space plays, Shift+Space starts at the caret, L loops the bar and M turns on the click.",
		});
		tips.push({
			id: "save",
			text: "Autosave keeps this score on the device. Export .webscore to back it up or hand it to a bandmate.",
		});
	}
	if (store.score.parts.length > 1) {
		tips.push({
			id: "parts",
			text: "Click a part’s row in the rail to write in it. Shift-click notes to select a range before copying.",
		});
	}
	return tips;
});

const tip = computed(
	() =>
		candidates.value.find(
			(candidate) => !settings.dismissedTips.includes(candidate.id),
		) ?? null,
);
</script>

<template>
	<div
		v-if="tip"
		class="flex items-center gap-2 border-b border-rule bg-plate px-3 py-1 text-[11.5px] text-ink-2 print:hidden"
		role="status"
	>
		<Lightbulb class="h-3.5 w-3.5 shrink-0 text-saffron-2" />
		<span class="min-w-0 flex-1 truncate">{{ tip.text }}</span>
		<button
			class="btn btn-quiet btn-icon h-6 w-6 shrink-0"
			aria-label="Dismiss this tip"
			@click="settings.dismissTip(tip.id)"
		>
			<X class="h-3.5 w-3.5" />
		</button>
	</div>
</template>
