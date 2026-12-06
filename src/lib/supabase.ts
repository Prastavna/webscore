import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

/**
 * Both values are optional. WebScore is local-first, so a build without a
 * backend is a supported way to run it rather than a misconfiguration.
 */
export const isCloudConfigured: boolean = Boolean(
	supabaseUrl && supabaseAnonKey,
);

const NOT_CONFIGURED = "Cloud sync is not configured in this build.";

export const supabase: SupabaseClient | null =
	supabaseUrl && supabaseAnonKey
		? createClient(supabaseUrl, supabaseAnonKey)
		: null;

/**
 * Where Google should return after sign-in: the app root, including the base
 * path a project site is served under (e.g. /webscore/ on GitHub Pages).
 */
function oauthRedirectUrl(): string {
	const base = import.meta.env.BASE_URL || "/";
	const path = base.replace(/^\/+/, "").replace(/\/+$/, "");
	return path
		? `${window.location.origin}/${path}/`
		: `${window.location.origin}/`;
}

// Google Authentication helpers
export const signInWithGoogle = async () => {
	if (!supabase) {
		return { data: null, error: new Error(NOT_CONFIGURED) };
	}

	const { data, error } = await supabase.auth.signInWithOAuth({
		provider: "google",
		options: {
			// No router: land back on the app root, where initAuth picks up the
			// session.
			redirectTo: oauthRedirectUrl(),
		},
	});

	return { data, error };
};

export const signOut = async () => {
	if (!supabase) {
		return { error: new Error(NOT_CONFIGURED) };
	}

	return await supabase.auth.signOut();
};

// Get current user
export const getCurrentUser = async () => {
	if (!supabase) {
		return { user: null, error: new Error(NOT_CONFIGURED) };
	}

	const { data, error } = await supabase.auth.getUser();
	if (error) {
		return { user: null, error };
	}
	return { user: data.user, error: null };
};

// Get session
export const getSession = async () => {
	if (!supabase) {
		return { session: null, error: new Error(NOT_CONFIGURED) };
	}

	const { data, error } = await supabase.auth.getSession();
	return { session: data.session, error };
};
