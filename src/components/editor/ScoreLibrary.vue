<script setup lang="ts">
import { Loader2, Trash2 } from "lucide-vue-next";
import { onMounted, ref } from "vue";
import { toast } from "vue-sonner";

import {
	type CloudScoreMeta,
	deleteCloudScore,
	fetchCloudScore,
	listCloudScores,
} from "@/lib/scores";
import { isCloudConfigured } from "@/lib/supabase";
import { useScoreStore } from "@/stores/score";

import DialogShell from "../ui/DialogShell.vue";

const emit = defineEmits<{ close: [] }>();

const store = useScoreStore();
const scores = ref<CloudScoreMeta[]>([]);
// A local-first library is a separate task; until then, a build without a
// backend shows an explanation instead of asking a null client for rows.
const cloudConfigured = isCloudConfigured;
const loading = ref(cloudConfigured);
const openingId = ref<string | null>(null);

async function refresh() {
	loading.value = true;
	try {
		scores.value = await listCloudScores();
	} catch (err) {
		toast.error(err instanceof Error ? err.message : "Could not load scores");
	} finally {
		loading.value = false;
	}
}

async function onOpen(meta: CloudScoreMeta) {
	if (openingId.value) return;
	openingId.value = meta.id;
	try {
		const score = await fetchCloudScore(meta.id);
		store.loadScore(score, meta.id);
		toast.success(`Opened "${meta.title}"`);
		emit("close");
	} catch (err) {
		toast.error(err instanceof Error ? err.message : "Could not open score");
	} finally {
		openingId.value = null;
	}
}

async function onDelete(meta: CloudScoreMeta) {
	if (!confirm(`Delete "${meta.title}" from the cloud? This cannot be undone.`))
		return;
	try {
		await deleteCloudScore(meta.id);
		scores.value = scores.value.filter((s) => s.id !== meta.id);
		if (store.cloudId === meta.id) store.cloudId = null;
		toast.success(`Deleted "${meta.title}"`);
	} catch (err) {
		toast.error(err instanceof Error ? err.message : "Delete failed");
	}
}

function formatDate(iso: string): string {
	return new Date(iso).toLocaleString(undefined, {
		dateStyle: "medium",
		timeStyle: "short",
	});
}

onMounted(() => {
	if (cloudConfigured) void refresh();
});
</script>

<template>
	<DialogShell
		title="Your saved scores"
		subtitle="Opening a score replaces the one in the editor. Ctrl+Z brings it back."
		width="max-w-lg"
		@close="emit('close')"
	>
		<p v-if="!cloudConfigured" class="py-10 text-center text-ink-3">
			Cloud sync is not configured in this build, so there is no cloud library
			to show. Scores are saved on this device.
		</p>

		<div
			v-else-if="loading"
			class="flex items-center justify-center gap-2 py-10 text-ink-3"
		>
			<Loader2 class="h-4 w-4 animate-spin" /> Loading…
		</div>

		<p v-else-if="scores.length === 0" class="py-10 text-center text-ink-3">
			Nothing saved yet. Press
			<kbd class="keycap">Ctrl</kbd><kbd class="keycap">S</kbd>
			to keep the current score here.
		</p>

		<ul v-else class="divide-y divide-rule">
			<li
				v-for="meta in scores"
				:key="meta.id"
				class="group flex items-center gap-2 py-1"
			>
				<button
					class="flex min-w-0 flex-1 flex-col items-start rounded-[3px] px-2 py-1.5 text-left hover:bg-plate"
					:disabled="openingId !== null"
					@click="onOpen(meta)"
				>
					<span class="w-full truncate font-medium">
						{{ meta.title }}
						<span
							v-if="meta.id === store.cloudId"
							class="ml-1 text-[11px] font-normal text-rubric"
						>
							open now
						</span>
					</span>
					<span class="text-[11px] text-ink-3">
						Updated {{ formatDate(meta.updatedAt) }}
					</span>
				</button>
				<Loader2
					v-if="openingId === meta.id"
					class="h-4 w-4 animate-spin text-ink-3"
				/>
				<button
					class="btn btn-quiet btn-danger btn-icon opacity-0 group-focus-within:opacity-100 group-hover:opacity-100"
					:aria-label="`Delete ${meta.title}`"
					@click="onDelete(meta)"
				>
					<Trash2 class="h-3.5 w-3.5" />
				</button>
			</li>
		</ul>
	</DialogShell>
</template>
