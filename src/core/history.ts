// Undo history has two ceilings: a count and an amount of text.
//
// A hundred snapshots of a small sketch cost little; a hundred snapshots of a
// six-part, ninety-six-bar score can hold most of a tab's memory. The byte
// budget keeps the second case from growing without limit while still keeping
// at least the newest step, so Ctrl+Z always has somewhere to go.

export interface SnapshotLike {
	snapshot: string;
}

export const MAX_HISTORY_ENTRIES = 100;
/** Eight million characters, roughly 16 MB of UTF-16 in a tab. */
export const MAX_HISTORY_BYTES = 8_000_000;

/** An approximate in-memory size. JSON snapshots are mostly BMP characters. */
export function historyBytes(entries: readonly SnapshotLike[]): number {
	return entries.reduce((total, entry) => total + entry.snapshot.length * 2, 0);
}

/**
 * Keep the newest entries under both ceilings.
 *
 * The newest step is never evicted, even when it alone exceeds the budget: a
 * single huge edit must still be undoable, or the guarantee would fail exactly
 * when a mistake is most expensive.
 */
export function trimHistory<T extends SnapshotLike>(
	entries: readonly T[],
	maxEntries = MAX_HISTORY_ENTRIES,
	maxBytes = MAX_HISTORY_BYTES,
): T[] {
	const kept = [...entries];
	while (kept.length > 1 && kept.length > maxEntries) kept.shift();
	while (kept.length > 1 && historyBytes(kept) > maxBytes) kept.shift();
	return kept;
}
