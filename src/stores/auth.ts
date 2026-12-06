import type { Session, User } from "@supabase/supabase-js";
import { defineStore } from "pinia";
import { ref } from "vue";

import {
	getCurrentUser,
	getSession,
	isCloudConfigured,
	signInWithGoogle,
	supabase,
	signOut as supabaseSignOut,
} from "@/lib/supabase";

const NOT_CONFIGURED =
	"Cloud sync is not configured in this build. Scores are saved on this device.";

/**
 * The Supabase client is a singleton, so one auth listener is enough no matter
 * how many times the store is created. This also keeps the subscription off
 * module scope, where a build without a backend would have a null client.
 */
let subscribed = false;

export const useAuthStore = defineStore("auth", () => {
	const user = ref<User | null>(null);
	const session = ref<Session | null>(null);
	const loading = ref(false);
	const error = ref<string | null>(null);

	const cloudConfigured = isCloudConfigured;

	function subscribeToAuthChanges() {
		if (!supabase || subscribed) return;
		subscribed = true;

		supabase.auth.onAuthStateChange((event, newSession) => {
			session.value = newSession;

			if (event === "SIGNED_IN" || event === "TOKEN_REFRESHED") {
				void getCurrentUser().then(({ user: currentUser }) => {
					user.value = currentUser;
				});
			} else if (event === "SIGNED_OUT") {
				user.value = null;
			}
		});
	}

	const initAuth = async () => {
		// Nothing to restore and nobody to call: leave the app in its local state.
		if (!cloudConfigured) {
			loading.value = false;
			error.value = null;
			return;
		}

		subscribeToAuthChanges();
		loading.value = true;
		error.value = null;

		try {
			const { session: currentSession } = await getSession();
			session.value = currentSession;

			if (currentSession) {
				const { user: currentUser } = await getCurrentUser();
				user.value = currentUser;
			}
		} catch (err) {
			error.value = (err as Error).message;
		} finally {
			loading.value = false;
		}
	};

	const loginWithGoogle = async () => {
		if (!cloudConfigured) {
			error.value = NOT_CONFIGURED;
			return;
		}

		loading.value = true;
		error.value = null;

		try {
			const { error: signInError } = await signInWithGoogle();
			if (signInError) {
				error.value = signInError.message;
			}
		} catch (err) {
			error.value = (err as Error).message;
		} finally {
			loading.value = false;
		}
	};

	const logout = async () => {
		if (!cloudConfigured) {
			error.value = NOT_CONFIGURED;
			return;
		}

		loading.value = true;
		error.value = null;

		try {
			const { error: signOutError } = await supabaseSignOut();
			if (signOutError) {
				error.value = signOutError.message;
			} else {
				user.value = null;
				session.value = null;
			}
		} catch (err) {
			error.value = (err as Error).message;
		} finally {
			loading.value = false;
		}
	};

	return {
		user,
		session,
		loading,
		error,
		cloudConfigured,
		initAuth,
		loginWithGoogle,
		logout,
	};
});
