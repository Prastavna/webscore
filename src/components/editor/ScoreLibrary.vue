<script setup lang="ts">
import {
	type CloudScoreMeta,
	deleteCloudScore,
	fetchCloudScore,
	listCloudScores,
} from "@/lib/scores";
import { useScoreStore } from "@/stores/score";
import { Loader2, Trash2, X } from "lucide-vue-next";
import { onMounted, ref } from "vue";
import { toast } from "vue-sonner";

const emit = defineEmits<{ close: [] }>();

const store = useScoreStore();
const scores = ref<CloudScoreMeta[]>([]);
const loading = ref(true);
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

onMounted(refresh);
</script>

<template>
  <div
    class="fixed inset-0 z-50 flex items-start justify-center bg-black/30 p-4 pt-24 print:hidden"
    @click.self="emit('close')"
  >
    <div class="w-full max-w-lg rounded-lg border bg-white p-4 shadow-xl">
      <div class="mb-3 flex items-center justify-between">
        <h2 class="font-semibold">My scores</h2>
        <button @click="emit('close')" class="text-gray-400 hover:text-gray-700">
          <X class="h-4 w-4" />
        </button>
      </div>

      <div v-if="loading" class="flex items-center justify-center gap-2 py-8 text-sm text-gray-500">
        <Loader2 class="h-4 w-4 animate-spin" /> Loading…
      </div>

      <p v-else-if="scores.length === 0" class="py-8 text-center text-sm text-gray-500">
        No saved scores yet. Use <span class="font-medium">Save</span> to store the current score in the cloud.
      </p>

      <ul v-else class="max-h-96 divide-y overflow-y-auto">
        <li v-for="meta in scores" :key="meta.id" class="group flex items-center gap-2 py-2">
          <button
            @click="onOpen(meta)"
            class="flex min-w-0 flex-1 flex-col items-start rounded px-2 py-1 text-left hover:bg-gray-50"
            :disabled="openingId !== null"
          >
            <span class="w-full truncate text-sm font-medium">
              {{ meta.title }}
              <span v-if="meta.id === store.cloudId" class="ml-1 text-xs font-normal text-blue-600">(current)</span>
            </span>
            <span class="text-xs text-gray-500">Updated {{ formatDate(meta.updatedAt) }}</span>
          </button>
          <Loader2 v-if="openingId === meta.id" class="h-4 w-4 animate-spin text-gray-400" />
          <button
            @click="onDelete(meta)"
            class="rounded p-1.5 text-gray-400 hover:bg-red-50 hover:text-red-600"
            title="Delete score"
          >
            <Trash2 class="h-4 w-4" />
          </button>
        </li>
      </ul>
    </div>
  </div>
</template>
