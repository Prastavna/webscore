<script setup lang="ts">
import { Keyboard, Search, Settings } from "lucide-vue-next";

import { MOD } from "@/composables/useCommands";
import { useScoreStore } from "@/stores/score";
import { useUiStore } from "@/stores/ui";

import UserProfile from "../auth/UserProfile.vue";
import SegnoMark from "../ui/SegnoMark.vue";

const store = useScoreStore();
const ui = useUiStore();
</script>

<template>
	<header
		class="on-shell flex h-12 shrink-0 items-center gap-3 border-b border-shell-2 bg-shell px-3 print:hidden"
	>
		<!-- The mark and the wordmark read as one lockup. -->
		<span class="flex shrink-0 items-center gap-2 text-paper">
			<SegnoMark class="h-[22px] w-4" />
			<span class="wordmark text-[19px] leading-none">WebScore</span>
		</span>
		<span class="hidden h-5 w-px shrink-0 bg-shell-3 sm:block" />

		<!-- The score's identity, editable where it is displayed. -->
		<div class="flex min-w-0 flex-1 items-baseline gap-2">
			<input
				v-model="store.score.title"
				aria-label="Score title"
				placeholder="Untitled score"
				class="w-full min-w-0 shrink border-0 bg-transparent text-[15px] font-medium text-paper outline-none placeholder:text-shell-ink/50 sm:w-48"
			/>
			<span class="hidden shrink-0 text-shell-ink/40 md:block">/</span>
			<input
				v-model="store.score.composer"
				aria-label="Composer"
				placeholder="Composer"
				class="hidden w-40 shrink-0 border-0 bg-transparent text-[12px] text-shell-ink outline-none placeholder:text-shell-ink/50 md:block"
			/>
			<span class="hidden flex-1 md:block" />
		</div>

		<button
			class="btn btn-quiet h-7 gap-2 px-2"
			aria-label="Run a command"
			@click="ui.openOverlay('palette')"
		>
			<Search class="h-3.5 w-3.5" />
			<span class="hidden sm:inline">Commands</span>
			<kbd class="keycap">{{ MOD }}</kbd
			><kbd class="keycap">K</kbd>
		</button>

		<button
			class="btn btn-quiet h-7 gap-2 px-2"
			aria-label="Show the keyboard map"
			:aria-pressed="ui.keyMapOpen"
			@click="ui.toggleKeyMap()"
		>
			<Keyboard class="h-3.5 w-3.5" />
			<span class="hidden sm:inline">Keys</span>
			<kbd class="keycap">?</kbd>
		</button>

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
