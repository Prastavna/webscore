// Autosave and crash recovery.
//
// The score belongs on this device first. Every edit marks the score unsaved,
// then a short pause writes it to IndexedDB; Ctrl+S and leaving the tab flush
// it immediately. A clean close is remembered, so the next load is silent; an
// unclean one leaves the record in place and asks before replacing anything.
//
// One composable instance owns the timers and listeners, but the write itself
// lives in `saveStoreToLocal` so Ctrl+S can run the exact same path rather than
// starting a second autosave.

import { nextTick, onBeforeUnmount, onMounted, watch } from "vue";
import { toast } from "vue-sonner";

import { normalizeScore } from "@/core/migrate";
import type { Score } from "@/core/model";
import { partEvents } from "@/core/model";
import {
	CLEAN_CLOSE_KEY,
	LAST_SCORE_KEY,
	LAST_SCORE_SESSION_KEY,
	LocalScoreDeletedError,
	type LocalScoreRecord,
	clearLastScore,
	getLocalScore,
	listLocalScores,
	markLastScore,
	newLocalScoreId,
	putLocalScore,
	sessionToken,
} from "@/lib/local-store";
import { useAuthStore } from "@/stores/auth";
import { useLibraryStore } from "@/stores/library";
import { useScoreStore } from "@/stores/score";
import { useSettingsStore } from "@/stores/settings";
import { useUiStore } from "@/stores/ui";

type ScoreStore = ReturnType<typeof useScoreStore>;

/** Long enough to swallow a run of typing, short enough to trust a reload. */
const DEBOUNCE_MS = 800;

/** One warning per failed streak; a broken store should not toast per edit. */
let failureNotified = false;

/**
 * Stop the debounced write that belongs to the live autosave instance.
 *
 * Deleting the open record is not an edit, but a timer already scheduled would
 * land after the delete and quietly create the record again. The library asks
 * for that one pending write to be dropped before it removes the record.
 */
let cancelPending: (() => void) | null = null;

export function cancelPendingAutosave() {
	cancelPending?.();
}

function readStorage(key: string): string | null {
	if (typeof localStorage === "undefined") return null;
	try {
		return localStorage.getItem(key);
	} catch {
		return null;
	}
}

function writeStorage(key: string, value: string) {
	if (typeof localStorage === "undefined") return;
	try {
		localStorage.setItem(key, value);
	} catch {
		// Private mode can refuse writes. Everything still works in memory;
		// only a later reload loses the hint.
	}
}

function removeStorage(key: string) {
	if (typeof localStorage === "undefined") return;
	try {
		localStorage.removeItem(key);
	} catch {
		// See writeStorage.
	}
}

/**
 * Whether a stored score is worth offering back.
 *
 * A blank record — which autosave can create on a fresh score — would turn the
 * banner into noise, but a name or a composer line is someone's work too.
 */
function hasContent(score: Score): boolean {
	if (score.parts.some((part) => partEvents(part).length > 0)) return true;
	if (score.composer.trim() !== "") return true;
	return score.title.trim() !== "" && score.title !== "Untitled Score";
}

/**
 * Write the score as it stands, creating its record on the first write.
 *
 * Owns the saving/saved/unsaved transitions so the debounced path and Ctrl+S
 * cannot disagree about the state. Returns true when the record was committed.
 */
export async function saveStoreToLocal(store: ScoreStore): Promise<boolean> {
	// Reserve the identity before the first await. Two writes can overlap —
	// the debounce timer and Ctrl+S — and generating an id per write would put
	// the same score in two records.
	const existingId = store.localId;
	const isNew = existingId === null;
	const id = existingId ?? newLocalScoreId();
	store.setLocalId(id);
	const snapshot = JSON.stringify(store.score);
	store.markSaving();
	try {
		await putLocalScore(id, store.score, {
			cloudId: store.cloudId,
			cloudVersion: store.cloudVersion,
			cloudOwnerId: store.cloudOwnerId,
		});
		failureNotified = false;
		// A restore can land while the write is in flight. It owns the identity
		// now, and the score no longer matches what this write committed.
		if (store.localId !== id) return true;
		markLastScore(id);
		// A new record changes the number in the masthead. Later writes do not.
		if (isNew) void useLibraryStore().refreshLocalCount();
		if (JSON.stringify(store.score) === snapshot) store.markSaved();
		return true;
	} catch (err) {
		if (err instanceof LocalScoreDeletedError) {
			// Another tab deleted this record. Do not recreate it; keep the notes
			// on screen and let the next edit start a fresh record.
			store.setLocalId(null);
			if (JSON.stringify(store.score) === snapshot) store.markUnsaved();
			toast.info(
				"This score was deleted in another tab. Your edits are still here.",
			);
			return false;
		}
		if (JSON.stringify(store.score) === snapshot) store.markUnsaved();
		if (!failureNotified) {
			failureNotified = true;
			toast.error("Could not autosave… export the score to keep it");
		}
		return false;
	}
}

export function useAutosave() {
	const store = useScoreStore();
	let timer: number | null = null;
	/**
	 * Set while a record is being put back into the store. The watcher must not
	 * read that replacement as an edit, or it would mark recovered work dirty
	 * the instant it arrived.
	 */
	let restoring = false;

	function cancelTimer() {
		if (timer !== null) {
			window.clearTimeout(timer);
			timer = null;
		}
	}
	// The library needs this handle to drop a write queued for a record it is
	// about to delete; every other caller keeps using the composable's return.
	cancelPending = cancelTimer;

	async function restoreRecord(record: LocalScoreRecord) {
		restoring = true;
		store.restoreLocal(
			record.score,
			record.id,
			record.cloudId ?? null,
			record.cloudVersion ?? null,
			record.cloudOwnerId ?? null,
		);
		// The auth session may have resolved before this record was read; make
		// sure a link from a previous account is not adopted now.
		store.reconcileCloudOwner(useAuthStore().user?.id ?? null);
		// The deep watcher runs on the pre-render flush, which `nextTick`
		// waits past. Only then is it safe to call the restore settled.
		await nextTick();
		restoring = false;
		store.markSaved();
		markLastScore(record.id);
	}

	/**
	 * With no score to restore, a device that still holds records should show
	 * them rather than an empty page. A first run is the exception: the
	 * instrument picker owns the screen, and a dialog behind it would only
	 * fight for focus. Nothing opens over unsaved keystrokes.
	 */
	async function offerSavedScores() {
		if (store.hasUnsavedChanges) return;
		try {
			const metas = await listLocalScores();
			useLibraryStore().localCount = metas.length;
			if (metas.length > 0 && !useSettingsStore().needsInstrumentPick) {
				useUiStore().openOverlay("library");
			}
		} catch {
			// Storage refused; the editor still opens.
		}
	}

	async function boot() {
		const token = sessionToken();
		const lastId = readStorage(LAST_SCORE_KEY);
		const lastSession = readStorage(LAST_SCORE_SESSION_KEY);
		const cleanToken = readStorage(CLEAN_CLOSE_KEY);
		// Clean means the tab that last wrote this record also closed with no
		// unfinished work. A missing or different token is a crash, an old
		// install, or another tab's unsaved record — all worth asking about.
		const clean =
			lastId !== null && lastSession !== null && cleanToken === lastSession;
		// A clean mark left by this same tab is spent: from here this page
		// session is unclean until it proves otherwise on the way out.
		if (cleanToken !== null && cleanToken === token) {
			removeStorage(CLEAN_CLOSE_KEY);
		}
		if (!lastId) {
			await offerSavedScores();
			return;
		}

		let record: LocalScoreRecord | null;
		try {
			record = await getLocalScore(lastId);
		} catch {
			// A store that cannot open is already handled by autosave's toast.
			// Booting must not add an unhandled rejection on top of it.
			return;
		}
		if (!record) {
			// The hint outlived its record. Do not keep pointing at nothing.
			clearLastScore();
			await offerSavedScores();
			return;
		}
		if (!hasContent(normalizeScore(record.score))) return;

		// A keystroke can beat the database read. Never overwrite it silently.
		if (store.hasUnsavedChanges) return;

		if (clean) {
			await restoreRecord(record);
			return;
		}
		// Unclean close: hold the record until the banner is answered, so the
		// blank page is never replaced without permission.
		store.setPendingRecovery({ id: record.id, title: record.title });
	}

	async function restorePending() {
		const pending = store.pendingRecovery;
		if (!pending) return;
		let record: LocalScoreRecord | null;
		try {
			record = await getLocalScore(pending.id);
		} catch {
			toast.error("Could not open the score saved on this device");
			return;
		}
		if (!record) {
			store.setPendingRecovery(null);
			toast.error("That saved score is no longer in this browser");
			return;
		}
		cancelTimer();
		await restoreRecord(record);
	}

	function discardPending() {
		cancelTimer();
		// Clearing a banner is not an edit. Suppress the watcher for the blank
		// replacement, and drop the pointer to the record: it stays in the
		// library, but a clean close must not silently restore it later.
		restoring = true;
		store.setPendingRecovery(null);
		store.newScore();
		store.markSaved();
		clearLastScore();
		void nextTick(() => {
			restoring = false;
		});
	}

	/** Write immediately, for Ctrl+S and for a tab that is going away. */
	async function flush() {
		cancelTimer();
		if (store.saveState === "saved") return;
		await saveStoreToLocal(store);
	}

	function onVisibilityChange() {
		if (document.visibilityState === "hidden") void flush();
	}

	function onBeforeUnload(event: BeforeUnloadEvent) {
		if (store.hasUnsavedChanges) {
			// Browsers show their own wording; this is only the request.
			event.preventDefault();
			event.returnValue = "";
		}
		// An unanswered recovery is also unfinished business: leave the clean
		// mark unwritten so the next load offers the record again.
		if (store.saveState === "saved" && !store.pendingRecovery) {
			writeStorage(CLEAN_CLOSE_KEY, sessionToken());
		}
	}

	watch(
		() => store.score,
		() => {
			if (restoring) return;
			// A different piece earns its own record. Drop the old pointer
			// before the debounce writes the new one, so a reload in between
			// cannot restore the score this edit just replaced.
			if (!store.localId) clearLastScore();
			store.markUnsaved();
			cancelTimer();
			timer = window.setTimeout(() => {
				timer = null;
				void saveStoreToLocal(store);
			}, DEBOUNCE_MS);
		},
		{ deep: true },
	);

	onMounted(() => {
		document.addEventListener("visibilitychange", onVisibilityChange);
		window.addEventListener("beforeunload", onBeforeUnload);
		void boot();
	});

	onBeforeUnmount(() => {
		cancelTimer();
		if (cancelPending === cancelTimer) cancelPending = null;
		document.removeEventListener("visibilitychange", onVisibilityChange);
		window.removeEventListener("beforeunload", onBeforeUnload);
	});

	return { flush, restorePending, discardPending };
}
