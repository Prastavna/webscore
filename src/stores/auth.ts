import type { Session, User } from "@supabase/supabase-js";
import { defineStore } from "pinia";
import { ref } from "vue";

import {
	getCurrentUser,
	getSession,
	signInWithGoogle,
	supabase,
	signOut as supabaseSignOut,
} from "@/lib/supabase";

export const useAuthStore = defineStore("auth", () => {
	const user = ref<User | null>(null);
	const session = ref<Session | null>(null);
	const loading = ref(false);
	const error = ref<string | null>(null);

	const initAuth = async () => {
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

	supabase.auth.onAuthStateChange((event, newSession) => {
		session.value = newSession;

		if (event === "SIGNED_IN" || event === "TOKEN_REFRESHED") {
			getCurrentUser().then(({ user: currentUser }) => {
				user.value = currentUser;
			});
		} else if (event === "SIGNED_OUT") {
			user.value = null;
		}
	});

	return {
		user,
		session,
		loading,
		error,
		initAuth,
		loginWithGoogle,
		logout,
	};
});
