<script setup lang="ts">
// Searchable in-app help. The long form is docs/user-guide.md; this is the
// short answer a person needs while the score is open.

import { Search } from "lucide-vue-next";
import { computed, onMounted, ref } from "vue";

import { useScoreActions } from "@/composables/useScoreActions";
import { HELP_TOPICS, searchHelp } from "@/core/help";
import { useDiagnosticsStore } from "@/stores/diagnostics";
import { useUiStore } from "@/stores/ui";

import DialogShell from "../ui/DialogShell.vue";

const emit = defineEmits<{ close: [] }>();
const ui = useUiStore();
const actions = useScoreActions();
const diagnostics = useDiagnosticsStore();

const query = ref("");
const selectedId = ref(HELP_TOPICS[0]?.id ?? "");
const results = computed(() => searchHelp(query.value));
const selected = computed(
	() =>
		results.value.find((topic) => topic.id === selectedId.value) ??
		results.value[0] ??
		null,
);

function select(id: string) {
	selectedId.value = id;
}

function openTour() {
	emit("close");
	// The shell clears its overlay after this emit; open the tour on the next
	// task so the two do not race over the same field.
	window.setTimeout(() => ui.openOverlay("tour"), 0);
}

function openSample() {
	actions.loadExample("beggin-style");
	emit("close");
}

onMounted(() => diagnostics.record("help_opened"));
</script>

<template>
	<DialogShell
		title="Help"
		subtitle="Short answers, the keys that do them, and the honest limits."
		width="max-w-2xl"
		@close="emit('close')"
	>
		<div class="mb-3 flex flex-wrap items-center gap-1.5">
			<label class="relative min-w-0 flex-1">
				<Search
					class="pointer-events-none absolute top-1/2 left-2 h-3.5 w-3.5 -translate-y-1/2 text-ink-3"
				/>
				<input
					v-model="query"
					type="search"
					data-autofocus
					class="field w-full py-1 pr-2 pl-7 text-[12px]"
					placeholder="Search help: selection, mixer, offline, cloud…"
					aria-label="Search help"
				/>
			</label>
			<button class="btn text-[11.5px]" @click="openTour">Take the tour</button>
			<button class="btn text-[11.5px]" @click="openSample">
				Open the sample
			</button>
		</div>

		<div class="grid min-h-[18rem] grid-cols-1 gap-3 sm:grid-cols-[13rem_1fr]">
			<div
				class="scrollbar-thin max-h-72 overflow-y-auto rounded-[3px] border border-rule"
				role="listbox"
				aria-label="Help topics"
			>
				<button
					v-for="topic in results"
					:key="topic.id"
					role="option"
					:aria-selected="selected?.id === topic.id"
					class="block w-full border-b border-rule px-3 py-2 text-left text-[12px] last:border-b-0"
					:class="
						selected?.id === topic.id ? 'bg-ink text-paper' : 'hover:bg-plate'
					"
					@click="select(topic.id)"
				>
					{{ topic.title }}
				</button>
				<p
					v-if="results.length === 0"
					class="px-3 py-4 text-[11.5px] text-ink-3"
				>
					No topic matches. Try a shorter word, or read the user guide in the
					repository.
				</p>
			</div>

			<article v-if="selected" class="rounded-[3px] border border-rule p-3">
				<h3 class="display-title text-[17px]">{{ selected.title }}</h3>
				<p
					class="mt-2 text-[12.5px] leading-relaxed whitespace-pre-line text-ink-2"
				>
					{{ selected.body }}
				</p>
			</article>
		</div>

		<template #footer>
			<button class="btn btn-ink btn-lg" @click="emit('close')">Done</button>
		</template>
	</DialogShell>
</template>
