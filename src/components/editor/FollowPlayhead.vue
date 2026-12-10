<script setup lang="ts">
// Playback normally keeps the playhead in view. A deliberate scroll turns that
// off, and this is the way back: one visible control, not a buried setting.
import { LocateFixed } from "lucide-vue-next";

import { useUiStore } from "@/stores/ui";

const ui = useUiStore();
</script>

<template>
	<button
		type="button"
		class="btn pointer-events-auto border-rule-2 bg-paper/95 shadow-md backdrop-blur"
		title="Scroll the score back to the playhead and follow it again"
		@click="ui.resumeFollowPlayhead()"
	>
		<LocateFixed class="h-3.5 w-3.5 text-saffron-2" />
		Follow playhead
	</button>
</template>
