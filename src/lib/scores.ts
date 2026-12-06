import type { SupabaseClient } from "@supabase/supabase-js";

import type { Score } from "@/core/model";
import { supabase } from "@/lib/supabase";

/** Row metadata for the score library (data column excluded). */
export interface CloudScoreMeta {
	id: string;
	title: string;
	updatedAt: string;
}

const NOT_CONFIGURED =
	"Cloud sync is not configured in this build. Scores are saved on this device.";

/**
 * Cloud calls are only reachable when the build has a backend. Throwing a
 * readable error here keeps every caller's existing try/catch useful without
 * ever dereferencing a null client.
 */
function requireClient(): SupabaseClient {
	if (!supabase) throw new Error(NOT_CONFIGURED);
	return supabase;
}

export async function listCloudScores(): Promise<CloudScoreMeta[]> {
	const { data, error } = await requireClient()
		.from("scores")
		.select("id, title, updated_at")
		.order("updated_at", { ascending: false });
	if (error) throw new Error(error.message);
	return (data ?? []).map((row) => ({
		id: row.id,
		title: row.title,
		updatedAt: row.updated_at,
	}));
}

export async function fetchCloudScore(id: string): Promise<Score> {
	const { data, error } = await requireClient()
		.from("scores")
		.select("data")
		.eq("id", id)
		.single();
	if (error) throw new Error(error.message);
	return data.data as Score;
}

/** Insert a new row (user_id defaults to auth.uid() server-side). */
export async function createCloudScore(score: Score): Promise<string> {
	const { data, error } = await requireClient()
		.from("scores")
		.insert({ title: score.title || "Untitled Score", data: score })
		.select("id")
		.single();
	if (error) throw new Error(error.message);
	return data.id;
}

export async function updateCloudScore(
	id: string,
	score: Score,
): Promise<void> {
	const { error } = await requireClient()
		.from("scores")
		.update({ title: score.title || "Untitled Score", data: score })
		.eq("id", id);
	if (error) throw new Error(error.message);
}

export async function deleteCloudScore(id: string): Promise<void> {
	const { error } = await requireClient().from("scores").delete().eq("id", id);
	if (error) throw new Error(error.message);
}
