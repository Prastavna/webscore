<script setup lang="ts">
import { Copy, FolderOpen, Loader2, Pencil, Trash2 } from "lucide-vue-next";
import { computed, nextTick, onMounted, ref, watch } from "vue";
import { toast } from "vue-sonner";

import {
	cancelPendingAutosave,
	saveStoreToLocal,
} from "@/composables/useAutosave";
import {
	LAST_SCORE_KEY,
	type LocalScoreMeta,
	deleteLocalScore,
	duplicateLocalScore,
	getLocalScore,
	listLocalScores,
	renameLocalScore,
} from "@/lib/local-store";
import {
	type CloudScoreMeta,
	deleteCloudScore,
	fetchCloudScore,
	listCloudScores,
} from "@/lib/scores";
import { isCloudConfigured } from "@/lib/supabase";
import { useAuthStore } from "@/stores/auth";
import { useScoreStore } from "@/stores/score";
import { useUiStore } from "@/stores/ui";

import GoogleSignIn from "../auth/GoogleSignIn.vue";
import DialogShell from "../ui/DialogShell.vue";

const emit = defineEmits<{ close: [] }>();

const store = useScoreStore();
const auth = useAuthStore();
const ui = useUiStore();

type LibraryTab = "device" | "cloud";

const tab = ref<LibraryTab>("device");
const localScores = ref<LocalScoreMeta[]>([]);
const localLoading = ref(true);
const localError = ref<string | null>(null);
const openingLocalId = ref<string | null>(null);

// The cloud half is optional: an unconfigured build still has a full library
// on this device, so a missing backend is an explanation rather than an error.
const cloudConfigured = isCloudConfigured;
const cloudScores = ref<CloudScoreMeta[]>([]);
const cloudLoading = ref(false);
const cloudError = ref<string | null>(null);
const openingCloudId = ref<string | null>(null);

const cloudSignedIn = computed(() => auth.user !== null);

/**
 * The last-score pointer lives beside the records, not inside them, so the
 * library is the one place that has to keep it in step when it removes one.
 */
function setLastScore(id: string) {
	if (typeof localStorage === "undefined") return;
	try {
		localStorage.setItem(LAST_SCORE_KEY, id);
	} catch {
		// A private-mode refusal only costs the next session's restore hint.
	}
}

function readLastScore(): string | null {
	if (typeof localStorage === "undefined") return null;
	try {
		return localStorage.getItem(LAST_SCORE_KEY);
	} catch {
		return null;
	}
}

function clearLastScore() {
	if (typeof localStorage === "undefined") return;
	try {
		localStorage.removeItem(LAST_SCORE_KEY);
	} catch {
		// See setLastScore.
	}
}

function formatDate(iso: string): string {
	return new Date(iso).toLocaleString(undefined, {
		dateStyle: "medium",
		timeStyle: "short",
	});
}

/** Same question the File menu asks before new, example, or imported scores. */
function confirmReplace(title: string): boolean {
	if (!store.hasUnsavedChanges) return true;
	return confirm(
		`You have changes that are not saved yet. Replace this score with "${title}"?`,
	);
}

async function refreshLocal() {
	localLoading.value = true;
	localError.value = null;
	try {
		localScores.value = await listLocalScores();
	} catch (err) {
		localError.value =
			err instanceof Error
				? err.message
				: "Could not read the scores saved on this device";
	} finally {
		localLoading.value = false;
	}
}

async function refreshCloud() {
	if (!cloudConfigured || !auth.user) return;
	cloudLoading.value = true;
	cloudError.value = null;
	try {
		cloudScores.value = await listCloudScores();
	} catch (err) {
		cloudError.value =
			err instanceof Error ? err.message : "Could not load cloud scores";
	} finally {
		cloudLoading.value = false;
	}
}

function selectTab(next: LibraryTab) {
	if (tab.value === next) return;
	tab.value = next;
	if (next === "cloud" && cloudSignedIn.value) void refreshCloud();
}

async function onOpenLocal(meta: LocalScoreMeta) {
	if (openingLocalId.value) return;
	if (!confirmReplace(meta.title)) return;
	openingLocalId.value = meta.id;
	try {
		const record = await getLocalScore(meta.id);
		if (!record) {
			toast.error("That score is no longer on this device");
			await refreshLocal();
			return;
		}
		// Point autosave at this record before the editor shows it, so the edits
		// that follow update the record instead of starting a second copy.
		store.loadScore(record.score);
		store.setLocalId(record.id);
		// Replacing the score looks like an edit to autosave's watcher. It is
		// not: the record already holds exactly this score, so drop the write it
		// queued and leave the record's updated time alone.
		await nextTick();
		cancelPendingAutosave();
		store.markSaved();
		setLastScore(record.id);
		ui.announce(`Opened ${record.title}.`);
		toast.success(`Opened "${record.title}"`);
		emit("close");
	} catch (err) {
		toast.error(
			err instanceof Error ? err.message : "Could not open that score",
		);
	} finally {
		openingLocalId.value = null;
	}
}

async function onRename(meta: LocalScoreMeta) {
	const answer = prompt(`Rename "${meta.title}"`, meta.title);
	if (answer === null) return;
	const title = answer.trim();
	if (!title) {
		toast.error("Type a name for the score");
		return;
	}
	try {
		const renamed = await renameLocalScore(meta.id, title);
		if (!renamed) {
			toast.error("That score is no longer on this device");
			await refreshLocal();
			return;
		}
		// The record and the score inside it were renamed together; keep the
		// masthead in agreement when this is the score on screen.
		if (store.localId === meta.id) store.score.title = renamed.title;
		await refreshLocal();
		ui.announce(`Renamed to ${renamed.title}.`);
		toast.success(`Renamed to "${renamed.title}"`);
	} catch (err) {
		toast.error(
			err instanceof Error ? err.message : "Could not rename that score",
		);
	}
}

async function onDuplicate(meta: LocalScoreMeta) {
	try {
		const copyId = await duplicateLocalScore(meta.id);
		if (!copyId) {
			toast.error("That score is no longer on this device");
			await refreshLocal();
			return;
		}
		await refreshLocal();
		ui.announce(`Duplicated ${meta.title}.`);
		toast.success(`Duplicated "${meta.title}" — the copy is in the list`);
	} catch (err) {
		toast.error(
			err instanceof Error ? err.message : "Could not duplicate that score",
		);
	}
}

async function onDelete(meta: LocalScoreMeta) {
	if (
		!confirm(`Delete "${meta.title}" from this device? This cannot be undone.`)
	) {
		return;
	}
	const wasOpen = store.localId === meta.id;
	// A write queued for the open record would land after the delete and
	// quietly put it back. Edits from here on should create a new one instead.
	if (wasOpen) cancelPendingAutosave();
	try {
		await deleteLocalScore(meta.id);
		if (wasOpen) {
			store.setLocalId(null);
			clearLastScore();
			// The notes stay on screen, but they are no longer backed by a record.
			// Autosave waits for the next edit before writing them again.
			store.markUnsaved();
		} else if (readLastScore() === meta.id) {
			clearLastScore();
		}
		await refreshLocal();
		ui.announce(`Deleted ${meta.title} from this device.`);
		toast.success(
			wasOpen
				? `Deleted "${meta.title}" from this device. The score is still open.`
				: `Deleted "${meta.title}" from this device`,
		);
	} catch (err) {
		// The delete did not happen, so put the suspended autosave back on disk;
		// losing the timer must not also lose the edits it was waiting to write.
		if (wasOpen) void saveStoreToLocal(store);
		toast.error(
			err instanceof Error ? err.message : "Could not delete that score",
		);
	}
}

async function onOpenCloud(meta: CloudScoreMeta) {
	if (openingCloudId.value) return;
	if (!confirmReplace(meta.title)) return;
	openingCloudId.value = meta.id;
	try {
		const score = await fetchCloudScore(meta.id);
		store.loadScore(score, meta.id);
		ui.announce(`Opened ${meta.title}.`);
		toast.success(`Opened "${meta.title}"`);
		emit("close");
	} catch (err) {
		toast.error(err instanceof Error ? err.message : "Could not open score");
	} finally {
		openingCloudId.value = null;
	}
}

async function onDeleteCloud(meta: CloudScoreMeta) {
	if (!confirm(`Delete "${meta.title}" from the cloud? This cannot be undone.`))
		return;
	try {
		await deleteCloudScore(meta.id);
		cloudScores.value = cloudScores.value.filter((s) => s.id !== meta.id);
		if (store.cloudId === meta.id) store.cloudId = null;
		ui.announce(`Deleted ${meta.title} from the cloud.`);
		toast.success(`Deleted "${meta.title}"`);
	} catch (err) {
		toast.error(err instanceof Error ? err.message : "Delete failed");
	}
}

onMounted(() => {
	void refreshLocal();
});

// Auth can finish after the dialog opens. Fill the cloud list as soon as both
// the account and the Cloud tab are ready, without loading it before then.
watch(
	() => auth.user,
	(user) => {
		if (user && tab.value === "cloud") void refreshCloud();
	},
);
</script>

<template>
	<DialogShell
		title="Your saved scores"
		subtitle="Opening a score replaces the one in the editor. Ctrl+Z brings it back."
		width="max-w-lg"
		@close="emit('close')"
	>
		<div
			class="mb-3 flex items-center gap-1.5"
			role="tablist"
			aria-label="Where the scores are saved"
		>
			<button
				id="library-device-tab"
				role="tab"
				class="chip"
				:class="{ 'chip-on': tab === 'device' }"
				:aria-selected="tab === 'device'"
				aria-controls="library-device-panel"
				data-autofocus
				@click="selectTab('device')"
			>
				This device
			</button>
			<button
				v-if="cloudConfigured"
				id="library-cloud-tab"
				role="tab"
				class="chip"
				:class="{ 'chip-on': tab === 'cloud' }"
				:aria-selected="tab === 'cloud'"
				aria-controls="library-cloud-panel"
				@click="selectTab('cloud')"
			>
				Cloud
			</button>
		</div>

		<div
			v-if="tab === 'device'"
			id="library-device-panel"
			role="tabpanel"
			aria-labelledby="library-device-tab"
		>
			<div
				v-if="localLoading"
				class="flex items-center justify-center gap-2 py-10 text-ink-3"
			>
				<Loader2 class="h-4 w-4 animate-spin" /> Loading…
			</div>

			<div v-else-if="localError" class="py-8 text-center">
				<p class="text-rubric">{{ localError }}</p>
				<button class="btn mt-3" @click="refreshLocal()">Try again</button>
			</div>

			<div
				v-else-if="localScores.length === 0"
				class="py-8 text-center text-ink-3"
			>
				<p>Nothing saved on this device yet.</p>
				<p class="mx-auto mt-2 max-w-sm text-[11.5px] leading-snug">
					Autosave keeps the score you are working on here as you edit.
					<strong class="font-medium text-ink-2">Save now</strong> writes it
					immediately: <kbd class="keycap">Ctrl</kbd><kbd class="keycap">S</kbd>
				</p>
			</div>

			<ul v-else class="divide-y divide-rule">
				<li
					v-for="meta in localScores"
					:key="meta.id"
					class="flex items-center gap-1 py-1"
				>
					<div class="min-w-0 flex-1 px-2 py-1.5">
						<div class="w-full truncate font-medium">
							{{ meta.title }}
							<span
								v-if="meta.id === store.localId"
								class="ml-1 text-[11px] font-normal text-rubric"
							>
								open now
							</span>
						</div>
						<div class="text-[11px] text-ink-3">
							Updated {{ formatDate(meta.updatedAt) }}
						</div>
					</div>
					<Loader2
						v-if="openingLocalId === meta.id"
						class="h-4 w-4 shrink-0 animate-spin text-ink-3"
					/>
					<button
						class="btn btn-quiet btn-icon shrink-0"
						:aria-label="`Open ${meta.title}`"
						title="Open"
						:disabled="openingLocalId !== null"
						@click="onOpenLocal(meta)"
					>
						<FolderOpen class="h-3.5 w-3.5" />
					</button>
					<button
						class="btn btn-quiet btn-icon shrink-0"
						:aria-label="`Rename ${meta.title}`"
						title="Rename"
						:disabled="openingLocalId !== null"
						@click="onRename(meta)"
					>
						<Pencil class="h-3.5 w-3.5" />
					</button>
					<button
						class="btn btn-quiet btn-icon shrink-0"
						:aria-label="`Duplicate ${meta.title}`"
						title="Duplicate"
						:disabled="openingLocalId !== null"
						@click="onDuplicate(meta)"
					>
						<Copy class="h-3.5 w-3.5" />
					</button>
					<button
						class="btn btn-quiet btn-danger btn-icon shrink-0"
						:aria-label="`Delete ${meta.title} from this device`"
						title="Delete"
						:disabled="openingLocalId !== null"
						@click="onDelete(meta)"
					>
						<Trash2 class="h-3.5 w-3.5" />
					</button>
				</li>
			</ul>

			<p
				v-if="!cloudConfigured"
				class="mt-3 border-t border-rule pt-3 text-[11.5px] leading-snug text-ink-3"
			>
				Cloud sync is not set up in this build. Everything here stays on this
				device.
			</p>
		</div>

		<div
			v-else
			id="library-cloud-panel"
			role="tabpanel"
			aria-labelledby="library-cloud-tab"
		>
			<div
				v-if="auth.loading"
				class="flex items-center justify-center gap-2 py-10 text-ink-3"
			>
				<Loader2 class="h-4 w-4 animate-spin" /> Checking your account…
			</div>

			<div v-else-if="!cloudSignedIn" class="py-8 text-center">
				<p class="text-ink-3">
					Sign in to see the scores saved to your account.
				</p>
				<div class="mt-3 flex justify-center">
					<GoogleSignIn />
				</div>
				<p class="mx-auto mt-3 max-w-sm text-[11.5px] leading-snug text-ink-3">
					Signing in is optional. The scores on this device are always here,
					with or without an account.
				</p>
				<p v-if="auth.error" class="mt-2 text-[11.5px] text-rubric">
					{{ auth.error }}
				</p>
			</div>

			<div
				v-else-if="cloudLoading"
				class="flex items-center justify-center gap-2 py-10 text-ink-3"
			>
				<Loader2 class="h-4 w-4 animate-spin" /> Loading…
			</div>

			<div v-else-if="cloudError" class="py-8 text-center">
				<p class="text-rubric">{{ cloudError }}</p>
				<button class="btn mt-3" @click="refreshCloud()">Try again</button>
			</div>

			<p
				v-else-if="cloudScores.length === 0"
				class="py-10 text-center text-ink-3"
			>
				Nothing saved to the cloud yet. Save a score to your account and it will
				appear here.
			</p>

			<ul v-else class="divide-y divide-rule">
				<li
					v-for="meta in cloudScores"
					:key="meta.id"
					class="group flex items-center gap-2 py-1"
				>
					<button
						class="flex min-w-0 flex-1 flex-col items-start rounded-[3px] px-2 py-1.5 text-left hover:bg-plate"
						:disabled="openingCloudId !== null"
						:aria-label="`Open ${meta.title}`"
						@click="onOpenCloud(meta)"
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
						v-if="openingCloudId === meta.id"
						class="h-4 w-4 animate-spin text-ink-3"
					/>
					<button
						class="btn btn-quiet btn-danger btn-icon opacity-0 group-focus-within:opacity-100 group-hover:opacity-100"
						:aria-label="`Delete ${meta.title} from the cloud`"
						@click="onDeleteCloud(meta)"
					>
						<Trash2 class="h-3.5 w-3.5" />
					</button>
				</li>
			</ul>
		</div>
	</DialogShell>
</template>
