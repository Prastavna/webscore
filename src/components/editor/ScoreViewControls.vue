<script setup lang="ts">
// The view controls over the score: a page-spread switch on wide screens and
// one scale for the notation. The follow control sits underneath because it
// only appears when playback is running and the reader has scrolled away.
import { Columns2, ZoomIn, ZoomOut } from "lucide-vue-next";
import { computed } from "vue";

import { useScoreStore } from "@/stores/score";
import { useSettingsStore } from "@/stores/settings";
import { useUiStore } from "@/stores/ui";

import FollowPlayhead from "./FollowPlayhead.vue";

const score = useScoreStore();
const settings = useSettingsStore();
const ui = useUiStore();

const zoomPercent = computed(() => Math.round(settings.scoreZoom * 100));

function onZoom(event: Event) {
	const value = Number((event.target as HTMLInputElement).value);
	if (Number.isFinite(value)) settings.setScoreZoom(value / 100);
}
</script>

<template>
	<div class="flex flex-col items-end gap-2">
		<div
			class="flex items-center gap-1 rounded-[3px] border border-rule-2 bg-paper/95 p-1 shadow-md backdrop-blur print:hidden"
		>
			<div class="hidden items-center gap-1 xl:flex">
				<button
					type="button"
					class="btn btn-quiet h-7 w-7 p-0"
					:aria-pressed="settings.scorePages"
					:title="
						settings.scorePages
							? 'Show one continuous score'
							: 'Show two pages side by side'
					"
					:aria-label="settings.scorePages ? 'Show one page' : 'Show two pages'"
					@click="settings.toggleScorePages()"
				>
					<Columns2 class="h-3.5 w-3.5" />
				</button>
				<span class="h-4 w-px shrink-0 bg-rule" />
			</div>

			<button
				type="button"
				class="btn btn-quiet h-7 w-7 p-0"
				title="Zoom the score out"
				aria-label="Zoom out"
				@click="settings.nudgeScoreZoom(-0.1)"
			>
				<ZoomOut class="h-3.5 w-3.5" />
			</button>
			<input
				type="range"
				class="score-zoom w-20 sm:w-24"
				min="50"
				max="200"
				step="5"
				:value="zoomPercent"
				:title="`Score zoom: ${zoomPercent}%`"
				aria-label="Score zoom"
				@input="onZoom"
			/>
			<button
				type="button"
				class="btn btn-quiet h-7 w-7 p-0"
				title="Zoom the score in"
				aria-label="Zoom in"
				@click="settings.nudgeScoreZoom(0.1)"
			>
				<ZoomIn class="h-3.5 w-3.5" />
			</button>
			<output
				class="w-9 text-right text-[11px] tabular-nums text-ink-2"
				aria-live="polite"
			>
				{{ zoomPercent }}%
			</output>
		</div>

		<FollowPlayhead v-if="score.isPlaying && !ui.followPlayhead" />
	</div>
</template>
