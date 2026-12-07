// A whole-library backup file.
//
// A `.webscore` file is one score. This bundle is every score in the local
// library plus the library-only facts (tags, folder, timestamps), so clearing
// site data or changing computers does not mean losing the collection. It is
// deliberately not a sync format: cloud identity is left behind, and restoring
// skips an id that already exists instead of overwriting it.
import type { Score } from "./model";
import { importWebscore } from "./webscore";

export const LIBRARY_BACKUP_SCHEMA_VERSION = 1;

/** The record shape a backup carries; the local store's record fits it. */
export interface BackupScoreEntry {
	id: string;
	title: string;
	createdAt: string;
	updatedAt: string;
	openedAt?: string;
	tags?: string[];
	folder?: string | null;
	score: Score;
}

export interface LibraryBackupFile {
	app: "webscore";
	kind: "library-backup";
	schemaVersion: number;
	createdAt: string;
	scores: BackupScoreEntry[];
}

function invalid(message: string): never {
	throw new Error(message);
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readDate(value: unknown, path: string): string {
	if (typeof value !== "string" || Number.isNaN(Date.parse(value))) {
		invalid(`${path} must be a date.`);
	}
	return value;
}

function readOptionalTags(value: unknown, path: string): string[] | undefined {
	if (value === undefined) return undefined;
	if (!Array.isArray(value)) invalid(`${path} must be an array of tags.`);
	return value.filter((tag): tag is string => typeof tag === "string");
}

function readOptionalFolder(
	value: unknown,
	path: string,
): string | null | undefined {
	if (value === undefined) return undefined;
	if (value === null) return null;
	if (typeof value !== "string") invalid(`${path} must be text or null.`);
	return value;
}

function readEntry(value: unknown, path: string): BackupScoreEntry {
	if (!isRecord(value)) invalid(`${path} must be an object.`);
	if (typeof value.id !== "string" || !value.id.trim()) {
		invalid(`${path}.id must be text.`);
	}
	if (typeof value.title !== "string") {
		invalid(`${path}.title must be text.`);
	}
	if (!("score" in value)) invalid(`${path} does not contain a score.`);

	// Reuse the native-file reader so a backup cannot carry a score the editor
	// would refuse to open: pitches, durations, instruments and staves are
	// validated by the same code as a `.webscore` import.
	let score: Score;
	try {
		score = importWebscore(JSON.stringify(value.score));
	} catch (err) {
		const detail = err instanceof Error ? ` ${err.message}` : "";
		invalid(`${path}.score is not a valid WebScore score.${detail}`);
	}

	const createdAt = readDate(value.createdAt, `${path}.createdAt`);
	const updatedAt = readDate(value.updatedAt, `${path}.updatedAt`);
	const openedAt =
		value.openedAt === undefined
			? updatedAt
			: readDate(value.openedAt, `${path}.openedAt`);

	return {
		id: value.id,
		title: value.title.trim() || score.title || "Untitled Score",
		createdAt,
		updatedAt,
		openedAt,
		tags: readOptionalTags(value.tags, `${path}.tags`),
		folder: readOptionalFolder(value.folder, `${path}.folder`),
		score,
	};
}

/** Build the object that will be written as one backup file. */
export function buildLibraryBackup(
	records: readonly BackupScoreEntry[],
	createdAt = new Date().toISOString(),
): LibraryBackupFile {
	return {
		app: "webscore",
		kind: "library-backup",
		schemaVersion: LIBRARY_BACKUP_SCHEMA_VERSION,
		createdAt,
		scores: records.map((record) => ({
			id: record.id,
			title: record.title,
			createdAt: record.createdAt,
			updatedAt: record.updatedAt,
			openedAt: record.openedAt,
			tags: record.tags ? [...record.tags] : undefined,
			folder: record.folder ?? undefined,
			// A JSON copy unwraps a Vue proxy and keeps the backup independent of
			// anything still on screen.
			score: JSON.parse(JSON.stringify(record.score)) as Score,
		})),
	};
}

export function serialiseLibraryBackup(backup: LibraryBackupFile): string {
	return JSON.stringify(backup, null, 2);
}

/** Parse and validate a backup file before anything is written to the store. */
export function parseLibraryBackup(text: string): LibraryBackupFile {
	let raw: unknown;
	try {
		raw = JSON.parse(text);
	} catch {
		invalid("This backup is not valid JSON.");
	}
	if (!isRecord(raw)) invalid("This file is not a WebScore library backup.");
	if (raw.app !== "webscore" || raw.kind !== "library-backup") {
		invalid("This file is not a WebScore library backup.");
	}
	if (
		typeof raw.schemaVersion !== "number" ||
		!Number.isFinite(raw.schemaVersion)
	) {
		invalid("The backup's schemaVersion must be a number.");
	}
	if (raw.schemaVersion > LIBRARY_BACKUP_SCHEMA_VERSION) {
		invalid("This backup was written by a newer version of WebScore.");
	}
	if (!Array.isArray(raw.scores)) {
		invalid("The backup must contain a list of scores.");
	}

	const entries = raw.scores.map((entry, i) =>
		readEntry(entry, `scores[${i}]`),
	);
	const seen = new Set<string>();
	for (const entry of entries) {
		if (seen.has(entry.id)) {
			invalid(`The backup lists the score id "${entry.id}" more than once.`);
		}
		seen.add(entry.id);
	}

	return {
		app: "webscore",
		kind: "library-backup",
		schemaVersion: raw.schemaVersion,
		createdAt: readDate(raw.createdAt, "createdAt"),
		scores: entries,
	};
}
