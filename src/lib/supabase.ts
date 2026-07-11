import { createClient } from "@supabase/supabase-js";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
	throw new Error("Missing Supabase environment variables");
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey);

// Google Authentication helpers
export const signInWithGoogle = async () => {
	const { data, error } = await supabase.auth.signInWithOAuth({
		provider: "google",
		options: {
			// No router: land back on the app root, where initAuth picks up the session.
			redirectTo: window.location.origin,
		},
	});

	return { data, error };
};

export const signOut = async () => {
	return await supabase.auth.signOut();
};

// Get current user
export const getCurrentUser = async () => {
	const { data, error } = await supabase.auth.getUser();
	if (error) {
		return { user: null, error };
	}
	return { user: data.user, error: null };
};

// Get session
export const getSession = async () => {
	const { data, error } = await supabase.auth.getSession();
	return { session: data.session, error };
};
