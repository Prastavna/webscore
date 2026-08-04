<script setup lang="ts">
// A shortcut, drawn as the keys you press.
defineProps<{ keys?: string[] }>();
</script>

<template>
	<span v-if="keys?.length" class="inline-flex items-center gap-0.5">
		<kbd v-for="key in keys" :key="key" class="keycap">{{ key }}</kbd>
	</span>
</template>
