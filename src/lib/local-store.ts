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

import type { Score } from "@/core/model";

export const DB_NAME = "webscore";
export const DB_VERSION = 1;

const STORE = "scores";
const UPDATED_INDEX = "updatedAt";

/** The record this browser was last working on. */
export const LAST_SCORE_KEY = "webscore.lastScoreId";
/**
 * "1" when the previous session closed with no unsaved work. Anything else —
 * including a missing value, which is what a first run and a crash both look
 * like — means the last record deserves a recovery offer.
 */
export const CLEAN_CLOSE_KEY = "webscore.cleanClose";

/** The cheap part of a record, for listing without reading every score. */
export interface LocalScoreMeta {
	id: string;
	title: string;
	createdAt: string;
	updatedAt: string;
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
			if (db.objectStoreNames.contains(STORE)) return;
			const store = db.createObjectStore(STORE, { keyPath: "id" });
			store.createIndex(UPDATED_INDEX, "updatedAt");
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

/** Newest first, which is the order a "recent scores" list wants. */
export async function listLocalScores(): Promise<LocalScoreMeta[]> {
	if (!hasIndexedDb()) return [];
	const db = await openDb();
	const tx = db.transaction(STORE, "readonly");
	const records = await request(
		tx.objectStore(STORE).index(UPDATED_INDEX).getAll(),
	);
	// The index sorts ascending; a list is read from the most recent down.
	return (records as LocalScoreRecord[])
		.reverse()
		.map(({ id, title, createdAt, updatedAt }) => ({
			id,
			title,
			createdAt,
			updatedAt,
		}));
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
	return record ?? null;
}

/**
 * Write a score under `id`, creating the record or refreshing it.
 *
 * `createdAt` belongs to the first write and survives every later one. The
 * title is mirrored from the score so a renamed piece lists under its new name
 * without a second write.
 */
export async function putLocalScore(
	id: string,
	score: Score,
): Promise<LocalScoreRecord> {
	const db = await openDb();
	const now = new Date().toISOString();
	const plain = plainScore(score);
	const record = await new Promise<LocalScoreRecord>((resolve, reject) => {
		const tx = db.transaction(STORE, "readwrite");
		const store = tx.objectStore(STORE);
		let saved: LocalScoreRecord | null = null;
		const read = store.get(id);
		read.onsuccess = () => {
			const existing = read.result as LocalScoreRecord | undefined;
			saved = {
				id,
				title: plain.title.trim() || "Untitled Score",
				createdAt: existing?.createdAt ?? now,
				updatedAt: now,
				score: plain,
			};
			store.put(saved);
		};
		tx.oncomplete = () => {
			if (saved) resolve(saved);
			else reject(new Error("The local score was not written."));
		};
		tx.onerror = () =>
			reject(tx.error ?? new Error("Could not save the score locally."));
		tx.onabort = () =>
			reject(tx.error ?? new Error("The local save was aborted."));
	});
	return record;
}

export async function deleteLocalScore(id: string): Promise<void> {
	if (!hasIndexedDb()) return;
	const db = await openDb();
	const tx = db.transaction(STORE, "readwrite");
	tx.objectStore(STORE).delete(id);
	await committed(tx);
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
			meta = {
				id: next.id,
				title: next.title,
				createdAt: next.createdAt,
				updatedAt: next.updatedAt,
			};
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
	await putLocalScore(copyId, {
		...source.score,
		title: `${source.title} (copy)`,
	});
	return copyId;
}
