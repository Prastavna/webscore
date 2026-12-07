<script setup lang="ts">
// Type what you want to do. Everything WebScore can do is reachable from here,
// which is what makes the rest of the interface safe to keep quiet.
import { Search } from "lucide-vue-next";
import { computed, nextTick, onMounted, ref, useId, watch } from "vue";

import { type Command, useCommands } from "@/composables/useCommands";
import { useScoreActions } from "@/composables/useScoreActions";
import { type LocalScoreMeta, listLocalScores } from "@/lib/local-store";
import { useUiStore } from "@/stores/ui";

import DialogShell from "../ui/DialogShell.vue";
import KeyHint from "../ui/KeyHint.vue";

const emit = defineEmits<{ close: [] }>();

const ui = useUiStore();
const commands = useCommands();
const actions = useScoreActions();

const query = ref("");
const active = ref(0);
const listId = useId();
const listEl = ref<HTMLElement>();
const recent = ref<LocalScoreMeta[]>([]);

onMounted(async () => {
	try {
		const metas = await listLocalScores();
		recent.value = [...metas]
			.sort((a, b) =>
				(b.openedAt ?? b.updatedAt).localeCompare(a.openedAt ?? a.updatedAt),
			)
			.slice(0, 5);
	} catch {
		// Storage can refuse; the commands still work without a recent list.
	}
});

/**
 * The last few scores this device holds, so the palette doubles as a score
 * switcher. They sit above the commands only while the query is empty; typing
 * is for finding an action, not for searching files.
 */
const recentCommands = computed<Command[]>(() =>
	recent.value.map((meta) => ({
		id: `recent-${meta.id}`,
		title: meta.title || "Untitled score",
		hint: "Open — saved on this device",
		section: "Recent scores",
		keywords: "recent open saved score device library",
		run: () => void actions.openLocalScore(meta),
	})),
);

/**
 * Substring on the title wins, then the hint, then the keyword bag. Loose
 * enough that "xml" finds both import and export, strict enough that the order
 * is never surprising.
 */
function score(command: Command, needle: string): number {
	const title = command.title.toLowerCase();
	if (title.startsWith(needle)) return 0;
	const at = title.indexOf(needle);
	if (at >= 0) return 1 + at / 100;
	if (command.hint?.toLowerCase().includes(needle)) return 3;
	if (command.section.toLowerCase().includes(needle)) return 4;
	if (command.keywords?.includes(needle)) return 5;
	return Number.POSITIVE_INFINITY;
}

const matches = computed<Command[]>(() => {
	const needle = query.value.trim().toLowerCase();
	if (!needle) {
		return [
			...recentCommands.value,
			...commands.value.filter((c) => c.primary),
		];
	}
	return commands.value
		.map((command) => ({ command, rank: score(command, needle) }))
		.filter((entry) => Number.isFinite(entry.rank))
		.sort((a, b) => a.rank - b.rank)
		.map((entry) => entry.command);
});

/** Section headers, computed once so the template stays declarative. */
const rows = computed(() => {
	let section = "";
	return matches.value.map((command, index) => {
		const heading = command.section === section ? null : command.section;
		section = command.section;
		return { command, index, heading };
	});
});

watch(matches, () => {
	active.value = 0;
});

function move(delta: number) {
	const count = matches.value.length;
	if (count === 0) return;
	active.value = (active.value + delta + count) % count;
	void nextTick(() => {
		listEl.value
			?.querySelector(`[data-index="${active.value}"]`)
			?.scrollIntoView({ block: "nearest" });
	});
}

function runActive() {
	const command = matches.value[active.value];
	if (!command || command.disabled) return;
	run(command);
}

function run(command: Command) {
	// Close first: a command that opens another dialog must not fight this one
	// for the overlay slot.
	emit("close");
	void nextTick(() => {
		command.run();
		ui.announce(command.title);
	});
}

function onKeyDown(e: KeyboardEvent) {
	switch (e.key) {
		case "ArrowDown":
			e.preventDefault();
			move(1);
			break;
		case "ArrowUp":
			e.preventDefault();
			move(-1);
			break;
		case "Home":
			e.preventDefault();
			active.value = 0;
			break;
		case "End":
			e.preventDefault();
			active.value = matches.value.length - 1;
			break;
		case "Enter":
			e.preventDefault();
			runActive();
			break;
	}
}
</script>

<template>
	<DialogShell
		title="Run a command"
		subtitle="Every action in WebScore, searchable. Arrow keys to choose, Enter to run."
		width="max-w-2xl"
		dense
		@close="emit('close')"
	>
		<template #toolbar>
			<div class="flex items-center gap-2">
				<Search class="h-4 w-4 shrink-0 text-ink-3" />
				<input
					v-model="query"
					data-autofocus
					type="text"
					role="combobox"
					aria-expanded="true"
					:aria-controls="listId"
					:aria-activedescendant="`${listId}-${active}`"
					aria-label="Search commands"
					placeholder="Search — try “transcribe”, “key”, “export”"
					autocomplete="off"
					spellcheck="false"
					class="w-full border-0 bg-transparent py-1 text-[14px] outline-none placeholder:text-ink-3"
					@keydown="onKeyDown"
				/>
				<span class="shrink-0 text-[11px] text-ink-3">
					<span class="numeral">{{ matches.length }}</span>
					{{ matches.length === 1 ? "match" : "matches" }}
				</span>
			</div>
		</template>

		<div :id="listId" ref="listEl" role="listbox" aria-label="Commands">
			<p v-if="matches.length === 0" class="px-4 py-8 text-center text-ink-3">
				No command matches “{{ query }}”. Try a shorter word.
			</p>

			<template v-for="row in rows" :key="row.command.id">
				<p v-if="row.heading" class="stamp px-4 pb-1 pt-3" role="presentation">
					{{ row.heading }}
				</p>
				<button
					:id="`${listId}-${row.index}`"
					role="option"
					:aria-selected="row.index === active"
					:data-index="row.index"
					:disabled="row.command.disabled"
					class="flex w-full items-center gap-3 px-4 py-1.5 text-left disabled:opacity-40"
					:class="
						row.index === active
							? 'bg-rubric-soft text-rubric-2'
							: 'hover:bg-plate'
					"
					@click="run(row.command)"
					@mousemove="active = row.index"
				>
					<span
						class="w-[3px] shrink-0 self-stretch rounded-full"
						:class="row.index === active ? 'bg-rubric' : 'bg-transparent'"
					/>
					<span class="min-w-0 flex-1">
						<span class="block truncate text-[13.5px] font-medium">
							{{ row.command.title }}
						</span>
						<span
							v-if="row.command.hint"
							class="block truncate text-[11.5px]"
							:class="row.index === active ? 'text-rubric-2/75' : 'text-ink-3'"
						>
							{{ row.command.hint }}
						</span>
					</span>
					<KeyHint :keys="row.command.keys" />
				</button>
			</template>
		</div>

		<template #footer>
			<div
				class="flex w-full items-center justify-between text-[11.5px] text-ink-3"
			>
				<span v-if="!query">
					{{
						recent.length
							? "Your recent scores, then the common commands."
							: "Showing the common ones."
					}}
					Type to search all {{ commands.length }} commands.
				</span>
				<span v-else>Searching all {{ commands.length }} commands.</span>
				<span class="flex items-center gap-2">
					<kbd class="keycap">↑↓</kbd> choose <kbd class="keycap">↵</kbd> run
				</span>
			</div>
		</template>
	</DialogShell>
</template>
