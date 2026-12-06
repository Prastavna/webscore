<script setup lang="ts">
// A shelf of starting points rather than a blank page.
//
// Every card builds a real Score through core/templates.ts, so choosing one is
// the same as opening a file: the parts, marks, lyrics and page setup all land
// in the editor and can be undone.
import { buildTemplate, TEMPLATES } from "@/core/templates";
import { useScoreStore } from "@/stores/score";
import { useSettingsStore } from "@/stores/settings";
import { useUiStore } from "@/stores/ui";

import DialogShell from "../ui/DialogShell.vue";

const emit = defineEmits<{ close: [] }>();

const store = useScoreStore();
const settings = useSettingsStore();
const ui = useUiStore();

function choose(id: string) {
	const template = TEMPLATES.find((candidate) => candidate.id === id);
	if (!template) return;
	if (
		store.hasUnsavedChanges &&
		!confirm(
			`You have changes that are not saved yet. Replace this score with "${template.name}"?`,
		)
	) {
		return;
	}
	if (
		store.hasNotes &&
		!confirm(
			`Replace the current score with "${template.name}"? (Undo restores it.)`,
		)
	) {
		return;
	}
	const score = buildTemplate(id, settings.defaultInstrumentId);
	if (!score) return;
	store.loadScore(score);
	ui.announce(`Started from "${template.name}".`);
	emit("close");
}
</script>

<template>
	<DialogShell
		title="Start from a template"
		subtitle="A few bars in your instrument's own notation. Everything is editable, and Undo brings the old score back."
		width="max-w-3xl"
		@close="emit('close')"
	>
		<div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
			<button
				v-for="(template, index) in TEMPLATES"
				:key="template.id"
				type="button"
				class="flex flex-col items-start rounded-[3px] border border-rule-2 bg-paper p-3 text-left transition-colors hover:border-ink-3 hover:bg-plate"
				:data-autofocus="index === 0 ? true : undefined"
				@click="choose(template.id)"
			>
				<span class="font-medium">{{ template.name }}</span>
				<span class="mt-0.5 text-[11.5px] leading-snug text-ink-2">
					{{ template.description }}
				</span>
			</button>
		</div>
		<p class="mt-3 text-[11.5px] leading-snug text-ink-3">
			Templates are ordinary scores: change the instrument, key, form or notes
			and save the result as a file. The blank card uses the instrument chosen
			in Settings.
		</p>
	</DialogShell>
</template>
