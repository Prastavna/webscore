<script setup lang="ts">
import {
	ArrowUpDown,
	Cloud,
	Copy,
	Download,
	Folder,
	FolderOpen,
	HardDrive,
	History,
	Loader2,
	Pencil,
	Search,
	Tag,
	Trash2,
	Upload,
	User,
} from "lucide-vue-next";
import { computed, onMounted, ref, watch } from "vue";
import { toast } from "vue-sonner";

import {
	cancelPendingAutosave,
	saveStoreToLocal,
} from "@/composables/useAutosave";
import { useScoreActions } from "@/composables/useScoreActions";
import {
	type LocalScoreMeta,
	clearLastScore as clearStoredLastScore,
	deleteLocalScore,
	duplicateLocalScore,
	lastScoreId,
	listLocalScores,
	renameLocalScore,
	setLocalScoreMeta,
	updateLocalScoreCloud,
} from "@/lib/local-store";
import {
	type CloudScoreMeta,
	deleteCloudScore,
	fetchCloudScore,
	listCloudScores,
} from "@/lib/scores";
import { isCloudConfigured } from "@/lib/supabase";
import { useAuthStore } from "@/stores/auth";
import { useDiagnosticsStore } from "@/stores/diagnostics";
import { useLibraryStore } from "@/stores/library";
import { useScoreStore } from "@/stores/score";
import { useUiStore } from "@/stores/ui";

import AccountPanel from "../auth/AccountPanel.vue";
import GoogleSignIn from "../auth/GoogleSignIn.vue";
import DialogShell from "../ui/DialogShell.vue";

const emit = defineEmits<{ close: [] }>();

const store = useScoreStore();
const auth = useAuthStore();
const diagnostics = useDiagnosticsStore();
const library = useLibraryStore();
const ui = useUiStore();
const actions = useScoreActions();

type LibrarySection = "scores" | "cloud" | "backups" | "account";

const section = ref<LibrarySection>("scores");
const localScores = ref<LocalScoreMeta[]>([]);
const localLoading = ref(true);
const localError = ref<string | null>(null);
const openingLocalId = ref<string | null>(null);

/** Library filters; all of it is in-memory because a browser list is small. */
type SortBy = "recent" | "updated" | "title" | "created";
const search = ref("");
const sortBy = ref<SortBy>("recent");
const folderFilter = ref<"all" | "__unfiled__" | string>("all");

const KEY_NAMES: Record<number, string> = {
	[-7]: "C♭ major",
	[-6]: "G♭ major",
	[-5]: "D♭ major",
	[-4]: "A♭ major",
	[-3]: "E♭ major",
	[-2]: "B♭ major",
	[-1]: "F major",
	0: "C major",
	1: "G major",
	2: "D major",
	3: "A major",
	4: "E major",
	5: "B major",
	6: "F♯ major",
	7: "C♯ major",
};

const folders = computed(() =>
	[
		...new Set(
			localScores.value
				.map((meta) => meta.folder)
				.filter((folder): folder is string => !!folder),
		),
	].sort((a, b) => a.localeCompare(b)),
);
const hasUnfiled = computed(() =>
	localScores.value.some((meta) => !meta.folder),
);

const filteredLocal = computed(() => {
	const query = search.value.trim().toLocaleLowerCase();
	const list = localScores.value.filter((meta) => {
		if (folderFilter.value === "__unfiled__" && meta.folder) return false;
		if (
			folderFilter.value !== "all" &&
			folderFilter.value !== "__unfiled__" &&
			meta.folder !== folderFilter.value
		) {
			return false;
		}
		if (!query) return true;
		const haystack = [
			meta.title,
			meta.folder ?? "",
			...(meta.tags ?? []),
			...(meta.instruments ?? []),
			meta.tempo ? `${meta.tempo} bpm` : "",
			meta.keyFifths !== undefined ? (KEY_NAMES[meta.keyFifths] ?? "") : "",
		]
			.join(" ")
			.toLocaleLowerCase();
		return haystack.includes(query);
	});
	return [...list].sort((a, b) => {
		switch (sortBy.value) {
			case "title":
				return a.title.localeCompare(b.title);
			case "created":
				return b.createdAt.localeCompare(a.createdAt);
			case "updated":
				return b.updatedAt.localeCompare(a.updatedAt);
			default:
				return (b.openedAt ?? b.updatedAt).localeCompare(
					a.openedAt ?? a.updatedAt,
				);
		}
	});
});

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
function readLastScore(): string | null {
	return lastScoreId();
}

function clearLastScore() {
	clearStoredLastScore();
}

function formatDate(iso: string): string {
	return new Date(iso).toLocaleString(undefined, {
		dateStyle: "medium",
		timeStyle: "short",
	});
}

/** What the score is, in one line: Piano · 120 bpm · C major · 32 bars. */
function formatMeta(meta: LocalScoreMeta): string {
	const bits: string[] = [];
	if (meta.instruments && meta.instruments.length > 0) {
		bits.push(meta.instruments.join(" + "));
	}
	if (meta.tempo) bits.push(`${meta.tempo} bpm`);
	if (meta.keyFifths !== undefined) {
		bits.push(KEY_NAMES[meta.keyFifths] ?? `key ${meta.keyFifths}`);
	}
	if (meta.bars) bits.push(`${meta.bars} ${meta.bars === 1 ? "bar" : "bars"}`);
	return bits.join(" · ");
}

function tagText(meta: LocalScoreMeta): string {
	return (meta.tags ?? []).join(", ");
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
		library.localCount = localScores.value.length;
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

function selectSection(next: LibrarySection) {
	if (section.value === next) return;
	section.value = next;
	if (next === "cloud" && cloudSignedIn.value) void refreshCloud();
	if (next === "backups") void refreshStorage();
}

/** How much room this origin uses, including the offline cache. */
const storage = ref<{ usage: number; quota: number } | null>(null);
const storageError = ref<string | null>(null);

function formatBytes(bytes: number): string {
	if (bytes < 1024) return `${bytes} B`;
	const units = ["KB", "MB", "GB", "TB"];
	let value = bytes / 1024;
	let unit = 0;
	while (value >= 1024 && unit < units.length - 1) {
		value /= 1024;
		unit += 1;
	}
	return `${value.toFixed(value >= 10 ? 0 : 1)} ${units[unit]}`;
}

async function refreshStorage() {
	storageError.value = null;
	try {
		if (!navigator.storage?.estimate) {
			storage.value = null;
			return;
		}
		const estimate = await navigator.storage.estimate();
		storage.value = {
			usage: estimate.usage ?? 0,
			quota: estimate.quota ?? 0,
		};
	} catch (err) {
		storage.value = null;
		storageError.value =
			err instanceof Error ? err.message : "Could not read storage use";
	}
}

/** Start a fresh score without leaving the library open behind it. */
function startNew() {
	if (!actions.newScore()) return;
	emit("close");
}

async function onOpenLocal(meta: LocalScoreMeta) {
	if (openingLocalId.value) return;
	openingLocalId.value = meta.id;
	try {
		if (await actions.openLocalScore(meta)) emit("close");
		else await refreshLocal();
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

/** Tags are library facts, not score facts; editing them does not dirty it. */
async function onEditTags(meta: LocalScoreMeta) {
	const answer = prompt(
		`Tags for "${meta.title}" (comma separated)`,
		tagText(meta),
	);
	if (answer === null) return;
	const tags = answer
		.split(",")
		.map((tag) => tag.trim())
		.filter(Boolean);
	try {
		const updated = await setLocalScoreMeta(meta.id, { tags });
		if (!updated) {
			toast.error("That score is no longer on this device");
			await refreshLocal();
			return;
		}
		await refreshLocal();
		ui.announce(updated.tags?.length ? "Tags updated." : "Tags cleared.");
		toast.success("Tags updated");
	} catch (err) {
		toast.error(err instanceof Error ? err.message : "Could not update tags");
	}
}

/** A folder is one name, shared by every score filed in it. */
async function onEditFolder(meta: LocalScoreMeta) {
	const answer = prompt(
		`Folder for "${meta.title}" (leave empty to unfile)`,
		meta.folder ?? "",
	);
	if (answer === null) return;
	const folder = answer.trim() || null;
	try {
		const updated = await setLocalScoreMeta(meta.id, { folder });
		if (!updated) {
			toast.error("That score is no longer on this device");
			await refreshLocal();
			return;
		}
		// A filter pointing at a folder that no longer exists would hide
		// everything; fall back to the full list.
		if (folderFilter.value !== "all" && folderFilter.value !== "__unfiled__") {
			folderFilter.value = "all";
		}
		await refreshLocal();
		ui.announce(folder ? `Filed in ${folder}.` : "Removed from its folder.");
		toast.success(folder ? `Filed in "${folder}"` : "Unfiled");
	} catch (err) {
		toast.error(
			err instanceof Error ? err.message : "Could not file the score",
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
		store.forgetLocalId(meta.id);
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
		const record = await fetchCloudScore(meta.id);
		store.loadScore(
			record.score,
			record.id,
			record.version,
			auth.user?.id ?? null,
		);
		ui.announce(`Opened ${meta.title}.`);
		diagnostics.record("score_opened", { source: "cloud" });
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
		const wasCurrent = store.cloudId === meta.id;
		if (wasCurrent) store.cloudId = null;
		if (wasCurrent) {
			store.cloudVersion = null;
			store.cloudOwnerId = null;
			store.cloudConflict = null;
			if (store.localId) {
				void updateLocalScoreCloud(store.localId, null, null, null);
			}
		}
		ui.announce(`Deleted ${meta.title} from the cloud.`);
		toast.success(`Deleted "${meta.title}"`);
	} catch (err) {
		toast.error(err instanceof Error ? err.message : "Delete failed");
	}
}

onMounted(() => {
	void refreshLocal();
});

/** Restore in place: the action owns the picker, this list owns the refresh. */
function onRestoreBackup() {
	actions.restoreLibrary(async () => {
		await refreshLocal();
		// Show what arrived, rather than leaving the person on the picker.
		section.value = "scores";
	});
}

function onBackupLibrary() {
	void actions.backupLibrary();
}

// Auth can finish after the dialog opens. Fill the cloud list as soon as both
// the account and the Cloud section are ready, without loading it before then.
watch(
	() => auth.user,
	(user) => {
		if (user && section.value === "cloud") void refreshCloud();
	},
);

// A folder can disappear when its last score is deleted or refiled. A filter
// pointing at it would hide the whole library, so return to the full list.
watch(folders, (list) => {
	if (
		folderFilter.value !== "all" &&
		folderFilter.value !== "__unfiled__" &&
		!list.includes(folderFilter.value)
	) {
		folderFilter.value = "all";
	}
});
</script>

<template>
	<DialogShell
		title="Your saved scores"
		subtitle="Opening a score replaces the one in the editor. Ctrl+Z brings it back."
		width="max-w-[1200px]"
		full
		:scroll="false"
		@close="emit('close')"
	>
		<div class="flex h-full min-h-0 flex-col gap-3 sm:flex-row sm:gap-5">
			<nav
				class="flex shrink-0 flex-wrap gap-1 pb-1 sm:w-44 sm:flex-col sm:flex-nowrap sm:overflow-visible sm:pb-0"
				aria-label="Library sections"
			>
				<button
					class="flex items-center justify-between gap-2 rounded-[3px] px-2.5 py-1.5 text-left text-[12px] whitespace-nowrap"
					:class="
						section === 'scores'
							? 'bg-ink text-paper'
							: 'text-ink-2 hover:bg-plate'
					"
					:aria-current="section === 'scores' ? 'page' : undefined"
					data-autofocus
					@click="selectSection('scores')"
				>
					<span class="flex items-center gap-2">
						<FolderOpen class="h-3.5 w-3.5" />
						Scores
					</span>
					<span
						v-if="library.localCount !== null"
						class="numeral text-[10.5px] opacity-70"
					>
						{{ library.localCount }}
					</span>
				</button>
				<button
					v-if="cloudConfigured"
					class="flex items-center justify-between gap-2 rounded-[3px] px-2.5 py-1.5 text-left text-[12px] whitespace-nowrap"
					:class="
						section === 'cloud'
							? 'bg-ink text-paper'
							: 'text-ink-2 hover:bg-plate'
					"
					:aria-current="section === 'cloud' ? 'page' : undefined"
					@click="selectSection('cloud')"
				>
					<span class="flex items-center gap-2">
						<Cloud class="h-3.5 w-3.5" />
						Cloud
					</span>
				</button>
				<button
					class="flex items-center justify-between gap-2 rounded-[3px] px-2.5 py-1.5 text-left text-[12px] whitespace-nowrap"
					:class="
						section === 'backups'
							? 'bg-ink text-paper'
							: 'text-ink-2 hover:bg-plate'
					"
					:aria-current="section === 'backups' ? 'page' : undefined"
					@click="selectSection('backups')"
				>
					<span class="flex items-center gap-2">
						<HardDrive class="h-3.5 w-3.5" />
						Backups
					</span>
				</button>
				<button
					v-if="cloudConfigured"
					class="flex items-center justify-between gap-2 rounded-[3px] px-2.5 py-1.5 text-left text-[12px] whitespace-nowrap"
					:class="
						section === 'account'
							? 'bg-ink text-paper'
							: 'text-ink-2 hover:bg-plate'
					"
					:aria-current="section === 'account' ? 'page' : undefined"
					@click="selectSection('account')"
				>
					<span class="flex items-center gap-2">
						<User class="h-3.5 w-3.5" />
						Account
					</span>
				</button>
			</nav>

			<div class="scrollbar-thin min-h-0 flex-1 overflow-y-auto pr-1">
				<section
					v-if="section === 'scores'"
					id="library-device-panel"
					aria-label="Saved on this device"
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
							immediately: <kbd class="keycap">Ctrl</kbd
							><kbd class="keycap">S</kbd>
						</p>
						<div class="mt-3 flex flex-wrap justify-center gap-1.5">
							<button class="btn text-[11.5px]" @click="startNew">
								New score
							</button>
							<button
								class="btn text-[11.5px]"
								@click="ui.openOverlay('templates')"
							>
								From a template
							</button>
						</div>
					</div>

					<template v-else>
						<div class="mb-2 flex items-center gap-1.5">
							<label class="relative min-w-0 flex-1">
								<Search
									class="pointer-events-none absolute top-1/2 left-2 h-3.5 w-3.5 -translate-y-1/2 text-ink-3"
								/>
								<input
									v-model="search"
									type="search"
									class="field w-full py-1 pr-2 pl-7 text-[12px]"
									placeholder="Search titles, tags, instruments"
									aria-label="Search saved scores"
								/>
							</label>
							<label class="flex shrink-0 items-center gap-1">
								<ArrowUpDown class="h-3.5 w-3.5 text-ink-3" />
								<select
									v-model="sortBy"
									class="field py-1 text-[11px]"
									aria-label="Sort saved scores"
								>
									<option value="recent">Recent</option>
									<option value="updated">Last saved</option>
									<option value="title">Title</option>
									<option value="created">Created</option>
								</select>
							</label>
						</div>

						<div
							v-if="folders.length > 0 || hasUnfiled"
							class="mb-2 flex flex-wrap gap-1"
							role="group"
							aria-label="Folders"
						>
							<button
								class="chip py-0.5 text-[10.5px]"
								:class="{ 'chip-on': folderFilter === 'all' }"
								:aria-pressed="folderFilter === 'all'"
								@click="folderFilter = 'all'"
							>
								All
							</button>
							<button
								v-if="hasUnfiled"
								class="chip py-0.5 text-[10.5px]"
								:class="{ 'chip-on': folderFilter === '__unfiled__' }"
								:aria-pressed="folderFilter === '__unfiled__'"
								@click="folderFilter = '__unfiled__'"
							>
								Unfiled
							</button>
							<button
								v-for="folder in folders"
								:key="folder"
								class="chip py-0.5 text-[10.5px]"
								:class="{ 'chip-on': folderFilter === folder }"
								:aria-pressed="folderFilter === folder"
								@click="folderFilter = folder"
							>
								{{ folder }}
							</button>
						</div>

						<div
							v-if="filteredLocal.length === 0"
							class="py-8 text-center text-ink-3"
						>
							<p>No scores match this search or folder.</p>
							<button
								class="btn mt-3"
								@click="
									search = '';
									folderFilter = 'all';
								"
							>
								Clear the filters
							</button>
						</div>

						<ul v-else class="divide-y divide-rule">
							<li
								v-for="meta in filteredLocal"
								:key="meta.id"
								class="flex flex-col gap-1 py-2 sm:flex-row sm:items-center sm:gap-0.5 sm:py-1"
							>
								<div class="min-w-0 flex-1 px-2 py-1.5">
									<div class="flex min-w-0 flex-wrap items-baseline gap-1">
										<span class="min-w-0 truncate font-medium">{{
											meta.title
										}}</span>
										<span
											v-if="meta.id === store.localId"
											class="text-[11px] font-normal text-rubric"
										>
											open now
										</span>
										<span
											v-if="meta.folder"
											class="rounded-[2px] border border-rule-2 px-1 text-[10px] text-ink-3"
										>
											{{ meta.folder }}
										</span>
									</div>
									<div class="truncate text-[11px] text-ink-3">
										{{ formatMeta(meta) }}
									</div>
									<div
										v-if="meta.tags?.length"
										class="mt-0.5 flex flex-wrap gap-1"
									>
										<span
											v-for="tag in meta.tags"
											:key="tag"
											class="rounded-[2px] bg-plate px-1 text-[10px] text-ink-3"
										>
											#{{ tag }}
										</span>
									</div>
									<div class="text-[10.5px] text-ink-3">
										Updated {{ formatDate(meta.updatedAt) }}
									</div>
								</div>
								<div
									class="flex shrink-0 flex-wrap items-center gap-0.5 px-2 sm:px-0"
								>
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
										class="btn btn-quiet btn-icon shrink-0"
										:aria-label="`Edit tags for ${meta.title}`"
										title="Tags"
										:disabled="openingLocalId !== null"
										@click="onEditTags(meta)"
									>
										<Tag class="h-3.5 w-3.5" />
									</button>
									<button
										class="btn btn-quiet btn-icon shrink-0"
										:aria-label="`File ${meta.title} in a folder`"
										title="Folder"
										:disabled="openingLocalId !== null"
										@click="onEditFolder(meta)"
									>
										<Folder class="h-3.5 w-3.5" />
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
								</div>
							</li>
						</ul>
					</template>
				</section>

				<section
					v-else-if="section === 'backups'"
					id="library-backups-panel"
					aria-label="Backups"
				>
					<h3 class="stamp mb-1.5">Backups</h3>
					<p class="text-[11.5px] leading-snug text-ink-2">
						One JSON file holds every score and its tags and folders. Restoring
						adds what is missing and leaves the scores already here alone.
					</p>
					<div class="mt-2 flex flex-wrap gap-1.5">
						<button class="btn text-[11.5px]" @click="onBackupLibrary">
							<Download class="h-3.5 w-3.5" />
							Back up every score
						</button>
						<button class="btn text-[11.5px]" @click="onRestoreBackup">
							<Upload class="h-3.5 w-3.5" />
							Restore a backup
						</button>
					</div>

					<div class="mt-4 rounded-[3px] border border-rule bg-plate-2 p-2.5">
						<p class="text-[11.5px] font-medium">This browser's storage</p>
						<p
							v-if="storage"
							class="mt-0.5 text-[11px] leading-snug text-ink-3"
						>
							{{ formatBytes(storage.usage) }} used
							<span v-if="storage.quota"
								>of {{ formatBytes(storage.quota) }}</span
							>. That includes the offline cache, not just scores.
						</p>
						<p
							v-else-if="storageError"
							class="mt-0.5 text-[11px] leading-snug text-rubric"
						>
							{{ storageError }}
						</p>
						<p v-else class="mt-0.5 text-[11px] leading-snug text-ink-3">
							This browser does not report storage use.
						</p>
						<button class="btn mt-1.5 text-[11px]" @click="refreshStorage">
							Refresh
						</button>
					</div>

					<p class="mt-3 text-[11.5px] leading-snug text-ink-3">
						A backup is not sync. To move scores to another browser, back up
						here and restore there. A `.webscore` file is better for one score.
					</p>

					<p
						v-if="!cloudConfigured"
						class="mt-3 border-t border-rule pt-3 text-[11.5px] leading-snug text-ink-3"
					>
						Cloud sync is not set up in this build. Everything here stays on
						this device.
					</p>
				</section>

				<section
					v-else-if="section === 'account'"
					id="library-account-panel"
					aria-label="Account"
				>
					<h3 class="stamp mb-1.5">Account</h3>
					<AccountPanel compact />
					<p class="mt-3 text-[11.5px] leading-snug text-ink-3">
						No account is needed to write, save or export. The library on this
						device works on its own.
					</p>
				</section>

				<section
					v-else-if="section === 'cloud'"
					id="library-cloud-panel"
					aria-label="Cloud scores"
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
						<p
							class="mx-auto mt-3 max-w-sm text-[11.5px] leading-snug text-ink-3"
						>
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
						Nothing saved to the cloud yet. Save a score to your account and it
						will appear here.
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
								class="btn btn-quiet btn-icon"
								:aria-label="`Versions for ${meta.title}`"
								title="Versions"
								@click="
									ui.openCloudVersions({
										scoreId: meta.id,
										title: meta.title,
										currentVersion: meta.version,
									})
								"
							>
								<History class="h-3.5 w-3.5" />
							</button>
							<button
								class="btn btn-quiet btn-danger btn-icon opacity-0 group-focus-within:opacity-100 group-hover:opacity-100"
								:aria-label="`Delete ${meta.title} from the cloud`"
								@click="onDeleteCloud(meta)"
							>
								<Trash2 class="h-3.5 w-3.5" />
							</button>
						</li>
					</ul>
				</section>
			</div>
		</div>

		<template #footer>
			<button class="btn text-[11.5px]" @click="startNew">New score</button>
			<button class="btn text-[11.5px]" @click="ui.openOverlay('templates')">
				From a template
			</button>
			<span class="flex-1" />
			<button class="btn btn-ink" @click="emit('close')">Done</button>
		</template>
	</DialogShell>
</template>
