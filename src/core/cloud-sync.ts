// Cloud sync rules that do not need a network.
//
// A row carries a version. A save says which version it last saw; if the server
// has moved on, the save is a conflict rather than a silent overwrite. These
// helpers keep the decision testable and the dialog's wording consistent.

export interface CloudScoreMeta {
	id: string;
	title: string;
	updatedAt: string;
	version: number;
	/** The row exists because the person chose to keep a cloud copy. */
	syncEnabled: boolean;
}

export interface CloudConflict {
	scoreId: string;
	/** The version the local copy expected. */
	expectedVersion: number;
	/** The version the server actually holds. */
	serverVersion: number;
	serverUpdatedAt: string;
	title: string;
}

export type ConflictChoice = "overwrite" | "open" | "copy";

export class CloudConflictError extends Error {
	readonly conflict: CloudConflict;

	constructor(conflict: CloudConflict) {
		super(
			`"${conflict.title}" changed in the cloud since this device last saw it.`,
		);
		this.name = "CloudConflictError";
		this.conflict = conflict;
	}
}

/** Whether a save expected an older row than the one the server holds. */
export function isVersionConflict(
	expectedVersion: number,
	serverVersion: number,
): boolean {
	return (
		Number.isFinite(expectedVersion) &&
		Number.isFinite(serverVersion) &&
		serverVersion !== expectedVersion
	);
}

/** A version that is at least the current one, for a local fallback. */
export function nextVersion(current: number | null | undefined): number {
	return Math.max(1, Math.floor(current ?? 0) + 1);
}

export function conflictMessage(conflict: CloudConflict): string {
	return `“${conflict.title || "Untitled Score"}” changed in the cloud (version ${conflict.serverVersion}). Your copy was based on version ${conflict.expectedVersion}.`;
}

export function conflictChoiceLabel(choice: ConflictChoice): string {
	switch (choice) {
		case "overwrite":
			return "Overwrite the cloud copy";
		case "open":
			return "Open the cloud copy";
		default:
			return "Save mine as a new copy";
	}
}

export interface AccountScore {
	title: string;
	updatedAt: string;
	version: number;
	score: unknown;
}

/**
 * The file a person can keep when they leave.
 *
 * It is deliberately the same shape as a `.webscore`-flavoured archive rather
 * than a Supabase export: the point is that another copy of the music exists,
 * not that the database can be restored byte for byte.
 */
export function buildAccountBundle(
	scores: readonly AccountScore[],
	exportedAt = new Date().toISOString(),
): string {
	return JSON.stringify(
		{
			app: "webscore",
			kind: "account-export",
			exportedAt,
			count: scores.length,
			scores,
		},
		null,
		2,
	);
}
