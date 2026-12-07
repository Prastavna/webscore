// Reading and writing the whole-library backup file.
//
// The format and its validation live in `core/backup.ts`; this module is the
// browser edge: read every record, turn the bundle into a download, and put a
// parsed bundle back into IndexedDB without overwriting what is already here.
import {
	buildLibraryBackup,
	parseLibraryBackup,
	serialiseLibraryBackup,
} from "@/core/backup";
import { listLocalScoreRecords, restoreLocalScores } from "@/lib/local-store";

function download(filename: string, text: string): void {
	const blob = new Blob([text], { type: "application/json" });
	const url = URL.createObjectURL(blob);
	const link = document.createElement("a");
	link.href = url;
	link.download = filename;
	link.style.display = "none";
	document.body.append(link);
	link.click();
	link.remove();
	// The click starts the download asynchronously; do not revoke under it.
	setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Download every score on this device as one restorable JSON file. */
export async function downloadLibraryBackup(): Promise<{
	count: number;
	filename: string;
}> {
	const records = await listLocalScoreRecords();
	const backup = buildLibraryBackup(records);
	const filename = `webscore-library-${backup.createdAt.slice(0, 10)}.json`;
	download(filename, serialiseLibraryBackup(backup));
	return { count: records.length, filename };
}

/**
 * Validate a backup and add the scores it holds.
 *
 * Existing ids are skipped, so the caller can report both numbers and a
 * repeated restore is harmless.
 */
export async function restoreLibraryBackup(
	text: string,
): Promise<{ added: number; skipped: number; total: number }> {
	const backup = parseLibraryBackup(text);
	const { added, skipped } = await restoreLocalScores(backup.scores);
	return { added, skipped, total: backup.scores.length };
}
