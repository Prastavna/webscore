<script setup lang="ts">
// Below the column breakpoint the rail is a strip across the top. This is the
// small handle that folds it away, so a phone can give the score the screen.
import { ChevronDown } from "lucide-vue-next";

import { useSettingsStore } from "@/stores/settings";

const settings = useSettingsStore();
</script>

<template>
	<button
		type="button"
		class="btn btn-quiet flex w-full shrink-0 items-center justify-between border-b border-rule bg-plate px-3 py-2 text-[11px] lg:hidden print:hidden"
		:aria-expanded="!settings.railCollapsed"
		aria-controls="rail-panels"
		@click="settings.toggleRailCollapsed()"
	>
		<span class="flex items-center gap-1.5">
			<ChevronDown
				class="h-3.5 w-3.5 transition-transform"
				:class="settings.railCollapsed ? 'rotate-180' : ''"
			/>
			{{
				settings.railCollapsed ? "Show editing panels" : "Hide editing panels"
			}}
		</span>
		<span class="text-[10px] text-ink-3">
			{{ settings.railCollapsed ? "Score first" : "Parts and settings" }}
		</span>
	</button>
</template>
