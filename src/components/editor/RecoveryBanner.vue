<script setup lang="ts">
// The one prompt after a crash.
//
// It is a banner rather than a modal on purpose: the editor behind it stays
// usable and the keyboard layer keeps working, so someone who does not want
// the old draft can simply start writing. Until it is answered, the record on
// this device is left untouched.
import { History } from "lucide-vue-next";

defineProps<{ title: string }>();

const emit = defineEmits<{ restore: []; discard: [] }>();
</script>

<template>
	<div
		role="alert"
		class="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-rule bg-paper px-3 py-2 text-[12.5px] text-ink-2 print:hidden"
	>
		<span class="h-5 w-1 shrink-0 rounded-full bg-rubric" aria-hidden="true" />
		<History class="h-4 w-4 shrink-0 text-ink-3" aria-hidden="true" />
		<p class="min-w-0 flex-1">
			WebScore closed unexpectedly. Restore
			<span class="font-medium text-ink">{{ title || "Untitled Score" }}</span
			>?
		</p>
		<div class="flex shrink-0 items-center gap-2">
			<button class="btn btn-ink h-7" @click="emit('restore')">Restore</button>
			<button class="btn btn-quiet h-7" @click="emit('discard')">
				Discard
			</button>
		</div>
	</div>
</template>
