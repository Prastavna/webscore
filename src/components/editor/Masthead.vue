<script setup lang="ts">
import {
	FolderOpen,
	Github,
	Keyboard,
	Piano,
	Search,
	Settings,
} from "lucide-vue-next";
import { computed } from "vue";

import { MOD } from "@/composables/useCommands";
import { useLibraryStore } from "@/stores/library";
import { useScoreStore } from "@/stores/score";
import { useSettingsStore } from "@/stores/settings";
import { useUiStore } from "@/stores/ui";

import UserProfile from "../auth/UserProfile.vue";
import SegnoMark from "../ui/SegnoMark.vue";

const store = useScoreStore();
const ui = useUiStore();
const settings = useSettingsStore();
const library = useLibraryStore();

/** Colour carries status here: ink when safe, saffron mid-write, rubric late. */
const saveDot = computed(() => {
	if (store.saveState === "saving") return "bg-saffron";
	if (store.saveState === "unsaved") return "bg-rubric";
	return "bg-ink-3";
});

const saveHint = computed(() => {
	if (store.saveState === "saving") return "Saving to this device";
	if (store.saveState === "unsaved") return "Changes are not saved yet";
	return "Autosaved on this device";
});
</script>

<template>
	<header
		class="on-shell flex h-12 shrink-0 items-center gap-3 border-b border-shell-2 bg-shell px-3 print:hidden"
	>
		<!-- The mark and the wordmark read as one lockup. A phone keeps the mark
		     and gives the title the room. -->
		<span class="flex shrink-0 items-center gap-2 text-paper">
			<SegnoMark class="h-[22px] w-4" />
			<span class="wordmark hidden text-[19px] leading-none sm:inline">
				WebScore
			</span>
		</span>
		<span class="hidden h-5 w-px shrink-0 bg-shell-3 sm:block" />

		<!-- The score's identity, editable where it is displayed. -->
		<div class="flex min-w-0 flex-1 items-baseline gap-2">
			<input
				:value="store.score.title"
				aria-label="Score title"
				placeholder="Untitled score"
				class="w-full min-w-0 shrink border-0 bg-transparent text-[15px] font-medium text-paper outline-none placeholder:text-shell-ink/50 sm:w-48"
				@change="store.setTitle(($event.target as HTMLInputElement).value)"
			/>
			<span class="hidden shrink-0 text-shell-ink/40 md:block">/</span>
			<input
				:value="store.score.composer"
				aria-label="Composer"
				placeholder="Composer"
				class="hidden w-40 shrink-0 border-0 bg-transparent text-[12px] text-shell-ink outline-none placeholder:text-shell-ink/50 md:block"
				@change="store.setComposer(($event.target as HTMLInputElement).value)"
			/>
			<span class="hidden flex-1 md:block" />
		</div>

		<!-- Whether the work is safe. Small screens drop it before the title. -->
		<span
			class="hidden shrink-0 items-center gap-1.5 text-[11px] text-shell-ink sm:flex"
			:title="saveHint"
			aria-live="polite"
		>
			<span
				class="h-1.5 w-1.5 rounded-full"
				:class="saveDot"
				aria-hidden="true"
			/>
			{{ store.saveLabel }}
		</span>

		<button
			class="btn btn-quiet h-7 gap-2 px-2"
			aria-label="Run a command"
			@click="ui.openOverlay('palette')"
		>
			<Search class="h-3.5 w-3.5" />
			<span class="hidden sm:inline">Commands</span>
			<span class="hidden items-center gap-1 sm:flex">
				<kbd class="keycap">{{ MOD }}</kbd
				><kbd class="keycap">K</kbd>
			</span>
		</button>

		<button
			class="btn btn-quiet hidden h-7 gap-2 px-2 sm:inline-flex"
			aria-label="Show the keyboard map"
			:aria-pressed="ui.keyMapOpen"
			@click="ui.toggleKeyMap()"
		>
			<Keyboard class="h-3.5 w-3.5" />
			<span class="hidden sm:inline">Keys</span>
			<kbd class="keycap hidden sm:inline-flex">?</kbd>
		</button>

		<!-- Saved scores are a destination, not a command to remember. The
		     count is the honest answer to "did my work get saved?" -->
		<button
			class="btn btn-quiet h-7 gap-1.5 px-2"
			aria-label="Open your saved scores"
			:aria-pressed="ui.overlay === 'library'"
			@click="ui.openOverlay('library')"
		>
			<FolderOpen class="h-3.5 w-3.5" />
			<span class="hidden sm:inline">Scores</span>
			<span
				v-if="library.localCount"
				class="numeral hidden rounded-full bg-shell-2 px-1.5 text-[10px] text-paper sm:inline"
			>
				{{ library.localCount }}
			</span>
		</button>

		<!-- The on-screen instrument lives on the phone; the palette is the other
		     way to reach it, and works everywhere. -->
		<button
			class="btn btn-quiet btn-icon h-7 w-7 lg:hidden"
			:class="settings.showTouchEntry ? 'bg-shell-2 text-paper' : ''"
			aria-label="Touch entry"
			:aria-pressed="settings.showTouchEntry"
			:title="
				settings.showTouchEntry
					? 'Hide the on-screen keys'
					: 'Show the on-screen keys'
			"
			@click="settings.toggleTouchEntry()"
		>
			<Piano class="h-3.5 w-3.5" />
		</button>

		<a
			class="btn btn-quiet btn-icon hidden h-7 w-7 sm:inline-flex"
			href="https://github.com/Prastavna/webscore/issues/new?template=bug_report.yml"
			target="_blank"
			rel="noreferrer"
			aria-label="Report an issue on GitHub"
			title="Report an issue"
		>
			<Github class="h-3.5 w-3.5" />
		</a>

		<button
			class="btn btn-quiet btn-icon h-7 w-7"
			aria-label="Open settings"
			:title="`Settings — ${MOD}+,`"
			:aria-pressed="ui.overlay === 'settings'"
			@click="ui.openOverlay('settings')"
		>
			<Settings class="h-3.5 w-3.5" />
		</button>

		<span class="hidden h-5 w-px shrink-0 bg-shell-3 sm:block" />
		<UserProfile />
	</header>
</template>
