// Local-first storage for scores.
//
// The network is optional in WebScore, so the work has to live somewhere that
// does not need an account or a connection. IndexedDB is the only browser
// store that holds a whole score without a small quota and survives a reload,
// which makes it the floor under autosave and crash recovery.
//
// Everything here is lazy: importing this module never touches the browser, so
// the same file can be pulled into a Node test. A runtime without IndexedDB
// gets empty answers from reads and a rejected write, never an import crash.

import type { BackupScoreEntry } from "@/core/backup";
import { barCount } from "@/core/bars";
import { getInstrument } from "@/core/instruments";
import type { Score } from "@/core/model";

export const DB_NAME = "webscore";
export const DB_VERSION = 2;

const STORE = "scores";
const UPDATED_INDEX = "updatedAt";
/** Ids deleted on this device, so a queued write in another tab cannot revive them. */
const DELETED = "deleted";

/** The record this browser was last working on. */
export const LAST_SCORE_KEY = "webscore.lastScoreId";
/**
 * The per-tab token that wrote `LAST_SCORE_KEY`. A clean close records the same
 * token under `CLEAN_CLOSE_KEY`; the two matching means no tab was left with
 * unfinished work. Tokens live in sessionStorage, so one tab's exit cannot
 * answer another tab's recovery question.
 */
export const LAST_SCORE_SESSION_KEY = "webscore.lastScoreSession";
export const SESSION_TOKEN_KEY = "webscore.sessionToken";
/**
 * "1" was the old origin-wide flag. Both keys are kept as names because old
 * installs may still hold them; the value is now a session token.
 */
export const CLEAN_CLOSE_KEY = "webscore.cleanClose";

/** A fresh token for this tab. Survives reloads, disappears when it closes. */
export function sessionToken(): string {
	try {
		if (typeof sessionStorage === "undefined") return "tab";
		let token = sessionStorage.getItem(SESSION_TOKEN_KEY);
		if (!token) {
			token =
				typeof crypto !== "undefined" && "randomUUID" in crypto
					? crypto.randomUUID()
					: `t${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
			sessionStorage.setItem(SESSION_TOKEN_KEY, token);
		}
		return token;
	} catch {
		return "tab";
	}
}

/** Point the next boot at `id`, tagged with the tab that wrote it. */
export function markLastScore(id: string): void {
	if (typeof localStorage === "undefined") return;
	try {
		localStorage.setItem(LAST_SCORE_KEY, id);
		localStorage.setItem(LAST_SCORE_SESSION_KEY, sessionToken());
	} catch {
		// A private-mode refusal only costs the next session's restore hint.
	}
}

/** Drop the restore hint, and the session tag that goes with it. */
export function clearLastScore(): void {
	if (typeof localStorage === "undefined") return;
	try {
		localStorage.removeItem(LAST_SCORE_KEY);
		localStorage.removeItem(LAST_SCORE_SESSION_KEY);
	} catch {
		// See markLastScore.
	}
}

/** The record a reload should start with, if any. */
export function lastScoreId(): string | null {
	if (typeof localStorage === "undefined") return null;
	try {
		return localStorage.getItem(LAST_SCORE_KEY);
	} catch {
		return null;
	}
}

/**
 * The cheap part of a record, for listing without reading every score.
 *
 * The musical fields are copied from the score when it is written so the
 * library can search and sort without opening every record. They are derived
 * rather than edited: changing the tempo in the editor updates them on the next
 * autosave, and a record written before M4 fills them in when it is read.
 */
export interface LocalScoreMeta {
	id: string;
	title: string;
	createdAt: string;
	updatedAt: string;
	/** Last time the score was opened; `updatedAt` when it has never been. */
	openedAt?: string;
	/** Free-form labels, normalised on write. */
	tags?: string[];
	/** A single folder name, or null/absent when unfiled. */
	folder?: string | null;
	/** Instrument names in score order, for a quick "what is this?" line. */
	instruments?: string[];
	tempo?: number;
	keyFifths?: number;
	/** Written bars in the longest part. */
	bars?: number;
	/** Supabase row behind this score, when it has an explicit cloud copy. */
	cloudId?: string | null;
	/** The row version this device last saw, for conflict detection. */
	cloudVersion?: number | null;
	/** The account the cloud row belongs to, so a switch drops it. */
	cloudOwnerId?: string | null;
}

/** What a caller may set when creating or updating a record. */
export interface LocalScoreMetaInput {
	tags?: string[];
	folder?: string | null;
	openedAt?: string;
	cloudId?: string | null;
	cloudVersion?: number | null;
	cloudOwnerId?: string | null;
}

/** A score and the bookkeeping that lets it be found again. */
export interface LocalScoreRecord extends LocalScoreMeta {
	score: Score;
}

function hasIndexedDb(): boolean {
	return typeof indexedDB !== "undefined";
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
	if (!hasIndexedDb()) {
		return Promise.reject(
			new Error("IndexedDB is not available in this browser."),
		);
	}
	if (dbPromise) return dbPromise;
	dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
		const request = indexedDB.open(DB_NAME, DB_VERSION);
		request.onupgradeneeded = () => {
			const db = request.result;
			if (!db.objectStoreNames.contains(STORE)) {
				const store = db.createObjectStore(STORE, { keyPath: "id" });
				store.createIndex(UPDATED_INDEX, "updatedAt");
			}
			if (!db.objectStoreNames.contains(DELETED)) {
				db.createObjectStore(DELETED, { keyPath: "id" });
			}
		};
		request.onsuccess = () => {
			const db = request.result;
			// Step aside when another tab upgrades the schema, rather than
			// blocking that tab with an open old connection.
			db.onversionchange = () => {
				db.close();
				dbPromise = null;
			};
			resolve(db);
		};
		request.onerror = () => {
			dbPromise = null;
			reject(
				request.error ?? new Error("Could not open the local score store."),
			);
		};
		request.onblocked = () => {
			dbPromise = null;
			reject(new Error("The local score store is blocked by another tab."));
		};
	});
	return dbPromise;
}

/** Promisify one request, the way every IndexedDB call prefers to be read. */
function request<T>(req: IDBRequest<T>): Promise<T> {
	return new Promise<T>((resolve, reject) => {
		req.onsuccess = () => resolve(req.result);
		req.onerror = () =>
			reject(req.error ?? new Error("Local store request failed."));
	});
}

/** Resolve once the whole transaction has committed, not just its requests. */
function committed(tx: IDBTransaction): Promise<void> {
	return new Promise<void>((resolve, reject) => {
		tx.oncomplete = () => resolve();
		tx.onerror = () =>
			reject(tx.error ?? new Error("Local store transaction failed."));
		tx.onabort = () =>
			reject(tx.error ?? new Error("Local store transaction was aborted."));
	});
}

/**
 * A plain, structured-clone-safe copy of a score.
 *
 * The store hands us a Vue proxy, which IndexedDB refuses to clone. A JSON
 * round-trip unwraps it in one step, and the score model is JSON by design.
 */
function plainScore(score: Score): Score {
	return JSON.parse(JSON.stringify(score)) as Score;
}

/** A fresh record id. `randomUUID` is absent on insecure origins. */
export function newLocalScoreId(): string {
	if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
		return crypto.randomUUID();
	}
	return `s${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
}

/** Trim, de-duplicate and cap tags so a list stays readable. */
export function normalizeTags(tags: readonly string[] | undefined): string[] {
	if (!tags) return [];
	const seen = new Set<string>();
	const out: string[] = [];
	for (const raw of tags) {
		const tag = raw.trim().slice(0, 24);
		if (!tag) continue;
		const key = tag.toLocaleLowerCase();
		if (seen.has(key)) continue;
		seen.add(key);
		out.push(tag);
		if (out.length >= 12) break;
	}
	return out;
}

/** A folder name, or null for unfiled. */
export function normalizeFolder(
	folder: string | null | undefined,
): string | null {
	if (folder === null || folder === undefined) return null;
	const clean = folder.trim().slice(0, 40);
	return clean ? clean : null;
}

/**
 * The musical facts the library shows, derived from the score.
 *
 * Kept in one exported function so a test can prove a saved tempo, key and bar
 * count are what the row will display, and so an old record and a new write
 * cannot disagree about where those numbers come from.
 */
export function describeScore(score: Score): {
	instruments: string[];
	tempo: number;
	keyFifths: number;
	bars: number;
} {
	const instruments = [
		...new Set(
			score.parts.map((part) => getInstrument(part.instrumentId).name),
		),
	];
	return {
		instruments,
		tempo: score.tempo,
		keyFifths: score.keyFifths,
		bars: barCount(score),
	};
}

/** Fill in the metadata an older record did not carry. */
export function metaFromRecord(record: LocalScoreRecord): LocalScoreMeta {
	const facts = describeScore(record.score);
	return {
		id: record.id,
		title: record.title,
		createdAt: record.createdAt,
		updatedAt: record.updatedAt,
		openedAt: record.openedAt ?? record.updatedAt,
		tags: normalizeTags(record.tags),
		folder: normalizeFolder(record.folder),
		instruments: record.instruments ?? facts.instruments,
		tempo: record.tempo ?? facts.tempo,
		keyFifths: record.keyFifths ?? facts.keyFifths,
		bars: record.bars ?? facts.bars,
		cloudId: record.cloudId ?? null,
		cloudVersion: record.cloudVersion ?? null,
		cloudOwnerId: record.cloudOwnerId ?? null,
	};
}

/** Newest first, which is the order a "recent scores" list wants. */
export async function listLocalScoreRecords(): Promise<LocalScoreRecord[]> {
	if (!hasIndexedDb()) return [];
	const db = await openDb();
	const tx = db.transaction(STORE, "readonly");
	const records = await request(
		tx.objectStore(STORE).index(UPDATED_INDEX).getAll(),
	);
	// The index sorts ascending; a list is read from the most recent down.
	return (records as LocalScoreRecord[]).reverse();
}

export async function listLocalScores(): Promise<LocalScoreMeta[]> {
	return (await listLocalScoreRecords()).map(metaFromRecord);
}

export async function getLocalScore(
	id: string,
): Promise<LocalScoreRecord | null> {
	if (!hasIndexedDb()) return null;
	const db = await openDb();
	const tx = db.transaction(STORE, "readonly");
	const record = await request<LocalScoreRecord | undefined>(
		tx.objectStore(STORE).get(id),
	);
	if (!record) return null;
	return { ...record, ...metaFromRecord(record) };
}

/** A write refused because the record was deleted (possibly in another tab). */
export class LocalScoreDeletedError extends Error {
	readonly id: string;

	constructor(id: string) {
		super("This score was deleted.");
		this.name = "LocalScoreDeletedError";
		this.id = id;
	}
}

/**
 * Write a score under `id`, creating the record or refreshing it.
 *
 * `createdAt` belongs to the first write and survives every later one. The
 * title is mirrored from the score so a renamed piece lists under its new name
 * without a second write.
 *
 * A tombstone is read in the same transaction. IndexedDB serialises write
 * transactions on a store, so either this put commits before a delete (which
 * then removes it) or it starts after one and refuses; a debounce timer in a
 * second tab cannot recreate a deleted record.
 */
export async function putLocalScore(
	id: string,
	score: Score,
	meta: LocalScoreMetaInput = {},
): Promise<LocalScoreRecord> {
	const db = await openDb();
	const now = new Date().toISOString();
	const plain = plainScore(score);
	const record = await new Promise<LocalScoreRecord>((resolve, reject) => {
		const tx = db.transaction([STORE, DELETED], "readwrite");
		const store = tx.objectStore(STORE);
		let saved: LocalScoreRecord | null = null;
		let refused = false;
		const tombstone = tx.objectStore(DELETED).get(id);
		tombstone.onsuccess = () => {
			if (tombstone.result) {
				refused = true;
				reject(new LocalScoreDeletedError(id));
				tx.abort();
				return;
			}
			const read = store.get(id);
			read.onsuccess = () => {
				const existing = read.result as LocalScoreRecord | undefined;
				saved = {
					id,
					title: plain.title.trim() || "Untitled Score",
					createdAt: existing?.createdAt ?? now,
					updatedAt: now,
					openedAt: meta.openedAt ?? existing?.openedAt ?? now,
					tags:
						meta.tags !== undefined
							? normalizeTags(meta.tags)
							: normalizeTags(existing?.tags),
					folder:
						meta.folder !== undefined
							? normalizeFolder(meta.folder)
							: normalizeFolder(existing?.folder),
					cloudId:
						meta.cloudId !== undefined
							? meta.cloudId
							: (existing?.cloudId ?? null),
					cloudVersion:
						meta.cloudVersion !== undefined
							? meta.cloudVersion
							: (existing?.cloudVersion ?? null),
					cloudOwnerId:
						meta.cloudOwnerId !== undefined
							? meta.cloudOwnerId
							: (existing?.cloudOwnerId ?? null),
					...describeScore(plain),
					score: plain,
				};
				store.put(saved);
			};
		};
		tx.oncomplete = () => {
			if (saved) resolve(saved);
			else reject(new Error("The local score was not written."));
		};
		tx.onerror = () =>
			reject(tx.error ?? new Error("Could not save the score locally."));
		tx.onabort = () => {
			if (!refused) {
				reject(tx.error ?? new Error("The local save was aborted."));
			}
		};
	});
	return record;
}

export async function deleteLocalScore(id: string): Promise<void> {
	if (!hasIndexedDb()) return;
	const db = await openDb();
	const tx = db.transaction([STORE, DELETED], "readwrite");
	tx.objectStore(STORE).delete(id);
	tx.objectStore(DELETED).put({ id, deletedAt: new Date().toISOString() });
	await committed(tx);
}

/**
 * Add the scores from a library backup, keeping the ids and timestamps.
 *
 * A restore is additive on purpose. An id that is already on this device is
 * skipped, not overwritten: restoring yesterday's backup must not undo work
 * written since. Clearing site data first leaves no ids to collide with, which
 * is the usual reason to restore at all.
 */
export async function restoreLocalScores(
	entries: readonly BackupScoreEntry[],
): Promise<{ added: number; skipped: number }> {
	if (!hasIndexedDb()) {
		throw new Error("This browser cannot store scores locally.");
	}
	const db = await openDb();
	const keys = await request(
		db.transaction(STORE, "readonly").objectStore(STORE).getAllKeys(),
	);
	const seen = new Set(keys.map(String));
	const tx = db.transaction([STORE, DELETED], "readwrite");
	const store = tx.objectStore(STORE);
	const tombstones = tx.objectStore(DELETED);
	let added = 0;
	let skipped = 0;
	for (const entry of entries) {
		if (seen.has(entry.id)) {
			skipped++;
			continue;
		}
		seen.add(entry.id);
		// An explicit restore is allowed to bring back a deleted id.
		tombstones.delete(entry.id);
		const score = entry.score;
		const record: LocalScoreRecord = {
			id: entry.id,
			title: entry.title.trim() || score.title.trim() || "Untitled Score",
			createdAt: entry.createdAt,
			updatedAt: entry.updatedAt,
			openedAt: entry.openedAt ?? entry.updatedAt,
			tags: normalizeTags(entry.tags),
			folder: normalizeFolder(entry.folder),
			cloudId: null,
			cloudVersion: null,
			cloudOwnerId: null,
			...describeScore(score),
			score,
		};
		store.put(record);
		added++;
	}
	await committed(tx);
	return { added, skipped };
}

/**
 * Rename a record, keeping the copy of the score inside it in step.
 *
 * The library lists records by their own title, while the masthead edits the
 * score's title; a rename that changed only one would let the two disagree.
 */
export async function renameLocalScore(
	id: string,
	title: string,
): Promise<LocalScoreMeta | null> {
	if (!hasIndexedDb()) return null;
	const db = await openDb();
	const clean = title.trim() || "Untitled Score";
	return new Promise<LocalScoreMeta | null>((resolve, reject) => {
		const tx = db.transaction(STORE, "readwrite");
		const store = tx.objectStore(STORE);
		let meta: LocalScoreMeta | null = null;
		const read = store.get(id);
		read.onsuccess = () => {
			const existing = read.result as LocalScoreRecord | undefined;
			if (!existing) return;
			const next: LocalScoreRecord = {
				...existing,
				title: clean,
				updatedAt: new Date().toISOString(),
				score: { ...existing.score, title: clean },
			};
			meta = metaFromRecord(next);
			store.put(next);
		};
		tx.oncomplete = () => resolve(meta);
		tx.onerror = () =>
			reject(tx.error ?? new Error("Could not rename the score."));
		tx.onabort = () => reject(tx.error ?? new Error("The rename was aborted."));
	});
}

/** Copy a record under a new id, returning that id (or null if it is gone). */
export async function duplicateLocalScore(id: string): Promise<string | null> {
	const source = await getLocalScore(id);
	if (!source) return null;
	const copyId = newLocalScoreId();
	await putLocalScore(
		copyId,
		{
			...source.score,
			title: `${source.title} (copy)`,
		},
		{ tags: source.tags, folder: source.folder },
	);
	return copyId;
}

/**
 * Mark a record as opened, without pretending it was edited.
 *
 * "Recent" means most recently opened, which is not the same as most recently
 * saved: reading a score should not reorder the list by its old write time.
 */
export async function touchLocalScore(
	id: string,
): Promise<LocalScoreMeta | null> {
	if (!hasIndexedDb()) return null;
	const db = await openDb();
	return new Promise<LocalScoreMeta | null>((resolve, reject) => {
		const tx = db.transaction(STORE, "readwrite");
		const store = tx.objectStore(STORE);
		let meta: LocalScoreMeta | null = null;
		const read = store.get(id);
		read.onsuccess = () => {
			const existing = read.result as LocalScoreRecord | undefined;
			if (!existing) return;
			const next: LocalScoreRecord = {
				...existing,
				openedAt: new Date().toISOString(),
			};
			meta = metaFromRecord(next);
			store.put(next);
		};
		tx.oncomplete = () => resolve(meta);
		tx.onerror = () =>
			reject(tx.error ?? new Error("Could not update the score."));
		tx.onabort = () => reject(tx.error ?? new Error("The update was aborted."));
	});
}

/**
 * Change the library-only facts on a record: tags, folder and cloud identity.
 *
 * These are not part of the score and do not make it dirty; the notes are the
 * same before and after. The score's own title stays in step through rename.
 */
export async function setLocalScoreMeta(
	id: string,
	patch: {
		tags?: string[];
		folder?: string | null;
		cloudId?: string | null;
		cloudVersion?: number | null;
		cloudOwnerId?: string | null;
	},
): Promise<LocalScoreMeta | null> {
	if (!hasIndexedDb()) return null;
	const db = await openDb();
	return new Promise<LocalScoreMeta | null>((resolve, reject) => {
		const tx = db.transaction(STORE, "readwrite");
		const store = tx.objectStore(STORE);
		let meta: LocalScoreMeta | null = null;
		const read = store.get(id);
		read.onsuccess = () => {
			const existing = read.result as LocalScoreRecord | undefined;
			if (!existing) return;
			const next: LocalScoreRecord = {
				...existing,
				tags:
					patch.tags !== undefined
						? normalizeTags(patch.tags)
						: normalizeTags(existing.tags),
				folder:
					patch.folder !== undefined
						? normalizeFolder(patch.folder)
						: normalizeFolder(existing.folder),
				cloudId:
					patch.cloudId !== undefined
						? patch.cloudId
						: (existing.cloudId ?? null),
				cloudVersion:
					patch.cloudVersion !== undefined
						? patch.cloudVersion
						: (existing.cloudVersion ?? null),
				cloudOwnerId:
					patch.cloudOwnerId !== undefined
						? patch.cloudOwnerId
						: (existing.cloudOwnerId ?? null),
			};
			meta = metaFromRecord(next);
			store.put(next);
		};
		tx.oncomplete = () => resolve(meta);
		tx.onerror = () =>
			reject(tx.error ?? new Error("Could not update the score."));
		tx.onabort = () => reject(tx.error ?? new Error("The update was aborted."));
	});
}

/** Remember which cloud row a local record belongs to, after a save. */
export async function updateLocalScoreCloud(
	id: string,
	cloudId: string | null,
	cloudVersion: number | null,
	cloudOwnerId: string | null = null,
): Promise<LocalScoreMeta | null> {
	return setLocalScoreMeta(id, { cloudId, cloudVersion, cloudOwnerId });
}
