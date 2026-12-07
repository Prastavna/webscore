<script setup lang="ts">
// Restore an earlier cloud copy. Restoring loads it into the editor and keeps
// the current server version as the save baseline, so the next save is a
// deliberate replacement rather than an accidental conflict.

import { History, Loader2, RotateCcw } from "lucide-vue-next";
import { onMounted, ref } from "vue";
import { toast } from "vue-sonner";

import {
	type CloudVersionMeta,
	fetchCloudVersion,
	listCloudVersions,
} from "@/lib/scores";
import { useAuthStore } from "@/stores/auth";
import { useScoreStore } from "@/stores/score";

import DialogShell from "../ui/DialogShell.vue";

const props = defineProps<{
	scoreId: string;
	title: string;
	currentVersion: number;
}>();
const emit = defineEmits<{ close: [] }>();

const store = useScoreStore();
const auth = useAuthStore();
const versions = ref<CloudVersionMeta[]>([]);
const loading = ref(true);
const error = ref<string | null>(null);
const restoring = ref<string | null>(null);

function formatDate(iso: string): string {
	return new Date(iso).toLocaleString(undefined, {
		dateStyle: "medium",
		timeStyle: "short",
	});
}

async function load() {
	loading.value = true;
	error.value = null;
	try {
		versions.value = await listCloudVersions(props.scoreId);
	} catch (err) {
		error.value =
			err instanceof Error ? err.message : "Could not load the versions";
	} finally {
		loading.value = false;
	}
}

async function restore(version: CloudVersionMeta) {
	if (restoring.value) return;
	if (
		!confirm(
			`Restore version ${version.version} of "${props.title}" into the editor? The current editor contents are replaced; Ctrl+Z brings them back.`,
		)
	) {
		return;
	}
	restoring.value = version.id;
	try {
		const record = await fetchCloudVersion(version.id);
		store.loadScore(
			record.score,
			props.scoreId,
			props.currentVersion,
			auth.user?.id ?? null,
		);
		toast.success(`Restored version ${version.version}`);
		emit("close");
	} catch (err) {
		toast.error(
			err instanceof Error ? err.message : "Could not restore that version",
		);
	} finally {
		restoring.value = null;
	}
}

onMounted(load);
</script>

<template>
	<DialogShell
		title="Cloud versions"
		:subtitle="`Earlier copies of “${title}”. Restoring does not save until you do.`"
		width="max-w-lg"
		@close="emit('close')"
	>
		<div
			v-if="loading"
			class="flex items-center justify-center gap-2 py-10 text-ink-3"
		>
			<Loader2 class="h-4 w-4 animate-spin" /> Loading versions…
		</div>
		<div v-else-if="error" class="py-8 text-center">
			<p class="text-rubric">{{ error }}</p>
			<button class="btn mt-3" @click="load">Try again</button>
		</div>
		<div v-else-if="versions.length === 0" class="py-10 text-center text-ink-3">
			<History class="mx-auto h-5 w-5" />
			<p class="mt-2">No earlier versions yet.</p>
			<p class="mx-auto mt-1 max-w-sm text-[11.5px] leading-snug">
				A version is archived each time a newer save replaces the cloud copy.
			</p>
		</div>
		<ul v-else class="divide-y divide-rule">
			<li
				v-for="version in versions"
				:key="version.id"
				class="flex items-center gap-2 px-2 py-2"
			>
				<div class="min-w-0 flex-1">
					<p class="font-medium">
						Version {{ version.version }}
						<span class="ml-1 text-[11px] font-normal text-ink-3">
							· current is {{ currentVersion }}
						</span>
					</p>
					<p class="text-[11px] text-ink-3">
						{{ version.title }} · {{ formatDate(version.createdAt) }}
					</p>
				</div>
				<button
					class="btn shrink-0 text-[11.5px]"
					:disabled="restoring !== null"
					@click="restore(version)"
				>
					<Loader2
						v-if="restoring === version.id"
						class="h-3.5 w-3.5 animate-spin"
					/>
					<RotateCcw v-else class="h-3.5 w-3.5" />
					Restore
				</button>
			</li>
		</ul>
	</DialogShell>
</template>
