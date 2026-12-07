import type { SupabaseClient } from "@supabase/supabase-js";

import {
	type AccountScore,
	type CloudScoreMeta,
	CloudConflictError,
	buildAccountBundle,
} from "@/core/cloud-sync";
import type { Score } from "@/core/model";
import { supabase } from "@/lib/supabase";

export type { CloudScoreMeta } from "@/core/cloud-sync";

/** A cloud row and the score inside it, with the version the save must name. */
export interface CloudScoreRecord {
	id: string;
	title: string;
	updatedAt: string;
	version: number;
	syncEnabled: boolean;
	score: Score;
}

export interface CloudVersionMeta {
	id: string;
	version: number;
	title: string;
	createdAt: string;
}

const NOT_CONFIGURED =
	"Cloud sync is not configured in this build. Scores are saved on this device.";

/** The same ceiling the database check enforces, applied before the request. */
export const MAX_CLOUD_SCORE_BYTES = 2 * 1024 * 1024;

function assertScoreSize(score: Score): void {
	const bytes = new TextEncoder().encode(JSON.stringify(score)).length;
	if (bytes > MAX_CLOUD_SCORE_BYTES) {
		throw new Error(
			`This score is ${(bytes / 1024 / 1024).toFixed(1)} MB — the cloud limit is ${MAX_CLOUD_SCORE_BYTES / 1024 / 1024} MB.`,
		);
	}
}

/**
 * Cloud calls are only reachable when the build has a backend. Throwing a
 * readable error here keeps every caller's existing try/catch useful without
 * ever dereferencing a null client.
 */
function requireClient(): SupabaseClient {
	if (!supabase) throw new Error(NOT_CONFIGURED);
	return supabase;
}

interface ScoreRow {
	id: string;
	title: string;
	updated_at: string;
	version: number;
	sync_enabled: boolean;
}

function metaFromRow(row: ScoreRow): CloudScoreMeta {
	return {
		id: row.id,
		title: row.title,
		updatedAt: row.updated_at,
		version: row.version,
		syncEnabled: row.sync_enabled,
	};
}

export async function listCloudScores(): Promise<CloudScoreMeta[]> {
	const { data, error } = await requireClient()
		.from("scores")
		.select("id, title, updated_at, version, sync_enabled")
		.order("updated_at", { ascending: false });
	if (error) throw new Error(error.message);
	return ((data ?? []) as ScoreRow[]).map(metaFromRow);
}

export async function getCloudScoreMeta(
	id: string,
): Promise<CloudScoreMeta | null> {
	const { data, error } = await requireClient()
		.from("scores")
		.select("id, title, updated_at, version, sync_enabled")
		.eq("id", id)
		.maybeSingle();
	if (error) throw new Error(error.message);
	return data ? metaFromRow(data as ScoreRow) : null;
}

export async function fetchCloudScore(id: string): Promise<CloudScoreRecord> {
	const { data, error } = await requireClient()
		.from("scores")
		.select("id, title, updated_at, version, sync_enabled, data")
		.eq("id", id)
		.single();
	if (error) throw new Error(error.message);
	const row = data as ScoreRow & { data: Score };
	return {
		id: row.id,
		title: row.title,
		updatedAt: row.updated_at,
		version: row.version,
		syncEnabled: row.sync_enabled,
		score: row.data,
	};
}

/** Insert a new row (user_id defaults to auth.uid() server-side). */
export async function createCloudScore(
	score: Score,
): Promise<{ id: string; version: number; updatedAt: string }> {
	assertScoreSize(score);
	const { data, error } = await requireClient()
		.from("scores")
		.insert({
			title: score.title || "Untitled Score",
			data: score,
			sync_enabled: true,
		})
		.select("id, version, updated_at")
		.single();
	if (error) throw new Error(error.message);
	const row = data as { id: string; version: number; updated_at: string };
	return { id: row.id, version: row.version, updatedAt: row.updated_at };
}

/**
 * Save over a row only if it still has the version this device last saw.
 *
 * The `.eq("version", expected)` is the whole conflict check: a simultaneous
 * save from another tab or device updates the row first, the version no longer
 * matches, and this update touches no row. The caller turns that into a
 * conflict choice rather than a silent overwrite.
 */
export async function updateCloudScore(
	id: string,
	score: Score,
	expectedVersion: number,
): Promise<{ version: number; updatedAt: string }> {
	assertScoreSize(score);
	const { data, error } = await requireClient()
		.from("scores")
		.update({
			title: score.title || "Untitled Score",
			data: score,
			sync_enabled: true,
		})
		.eq("id", id)
		.eq("version", expectedVersion)
		.select("version, updated_at")
		.maybeSingle();
	if (error) throw new Error(error.message);
	if (!data) {
		const meta = await getCloudScoreMeta(id);
		if (!meta) {
			// The row is gone (deleted here or in another session). Do not invent
			// a newer version for a conflict dialog that cannot act on it.
			throw new Error("That cloud copy is no longer in your account.");
		}
		throw new CloudConflictError({
			scoreId: id,
			expectedVersion,
			serverVersion: meta.version,
			serverUpdatedAt: meta.updatedAt,
			title: meta.title,
		});
	}
	const row = data as { version: number; updated_at: string };
	return { version: row.version, updatedAt: row.updated_at };
}

/** Overwrite the server copy at its current version, after a conflict choice. */
export async function overwriteCloudScore(
	id: string,
	score: Score,
	serverVersion: number,
): Promise<{ version: number; updatedAt: string }> {
	return updateCloudScore(id, score, serverVersion);
}

export async function deleteCloudScore(id: string): Promise<void> {
	const { data, error } = await requireClient()
		.from("scores")
		.delete()
		.eq("id", id)
		.select("id");
	if (error) throw new Error(error.message);
	if (!data || data.length === 0) {
		// "deleted", "not mine" and "already gone" must not all report success.
		throw new Error("That cloud copy was not found in your account.");
	}
}

/** Turn a score's cloud copy on or off without deleting its data. */
export async function setCloudSyncEnabled(
	id: string,
	enabled: boolean,
): Promise<void> {
	const { error } = await requireClient()
		.from("scores")
		.update({ sync_enabled: enabled })
		.eq("id", id);
	if (error) throw new Error(error.message);
}

export async function listCloudVersions(
	scoreId: string,
): Promise<CloudVersionMeta[]> {
	const { data, error } = await requireClient()
		.from("score_versions")
		.select("id, version, title, created_at")
		.eq("score_id", scoreId)
		.order("version", { ascending: false })
		// The trigger prunes to the same window; the limit keeps a long-lived
		// row from returning an unbounded list in one response.
		.limit(200);
	if (error) throw new Error(error.message);
	return (data ?? []).map((row) => ({
		id: row.id as string,
		version: row.version as number,
		title: row.title as string,
		createdAt: row.created_at as string,
	}));
}

export async function fetchCloudVersion(
	versionId: string,
): Promise<{ title: string; version: number; score: Score }> {
	const { data, error } = await requireClient()
		.from("score_versions")
		.select("title, version, data")
		.eq("id", versionId)
		.single();
	if (error) throw new Error(error.message);
	return {
		title: data.title as string,
		version: data.version as number,
		score: data.data as Score,
	};
}

/** Download every cloud score as one JSON archive. */
/** One request per score builds one in-memory bundle; cap what one export does. */
export const MAX_EXPORT_SCORES = 500;

export async function exportAccountScores(): Promise<string> {
	const metas = await listCloudScores();
	if (metas.length > MAX_EXPORT_SCORES) {
		throw new Error(
			`This account has ${metas.length} cloud scores; export at most ${MAX_EXPORT_SCORES} at a time.`,
		);
	}
	const scores: AccountScore[] = [];
	for (const meta of metas) {
		const record = await fetchCloudScore(meta.id);
		scores.push({
			title: record.title,
			updatedAt: record.updatedAt,
			version: record.version,
			score: record.score,
		});
	}
	return buildAccountBundle(scores);
}

/**
 * Delete the signed-in account and everything cascading from it.
 *
 * The SQL function is `security definer` because a browser anon key cannot
 * delete from `auth.users`; it still acts as `auth.uid()`, so it can only
 * delete the caller.
 */
export async function deleteMyAccount(): Promise<void> {
	const { error } = await requireClient().rpc("delete_my_account");
	if (error) throw new Error(error.message);
}
