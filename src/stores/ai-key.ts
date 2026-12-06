// Bring-your-own-key settings for the AI features.
//
// The key never leaves the browser: it is read from browser storage and put
// straight on the request to Anthropic (or to whatever base URL is configured).
// WebScore has no server component in this path — nothing is proxied, logged or
// sent to Supabase. That storage is readable by any script running on this
// origin, which is why the panel says so and offers "Forget key".
//
// The key can be kept for this tab only (`sessionOnly`): it goes into
// sessionStorage, which the browser drops when the tab closes. That is the safer
// choice on a shared computer, and it is why `initializeStore` prefers a session
// key over a remembered one.

import { defineStore } from "pinia";

const KEY_STORAGE = "webscore.ai.apiKey";
const BASE_URL_STORAGE = "webscore.ai.baseUrl";
const SESSION_ONLY_STORAGE = "webscore.ai.sessionOnly";

export const ANTHROPIC_BASE_URL = "https://api.anthropic.com";

interface AiKeyState {
	apiKey: string;
	/** Empty means Anthropic direct. Set it to reach a local proxy instead. */
	baseUrl: string;
	/** Keep the key in sessionStorage so closing the tab erases it. */
	sessionOnly: boolean;
}

/**
 * Write to the chosen storage and clear the other copy, so switching the
 * session-only option cannot leave the key behind in the old place.
 */
function persist(name: string, value: string, sessionOnly: boolean) {
	const kept = sessionOnly ? sessionStorage : localStorage;
	const other = sessionOnly ? localStorage : sessionStorage;
	if (value) kept.setItem(name, value);
	else kept.removeItem(name);
	other.removeItem(name);
}

export const useAiKeyStore = defineStore("aiKey", {
	state: (): AiKeyState => ({ apiKey: "", baseUrl: "", sessionOnly: false }),

	getters: {
		hasKey: (state) => state.apiKey.trim().length > 0,
		/** What the SDK should actually be pointed at. */
		effectiveBaseUrl: (state) =>
			state.baseUrl.trim().replace(/\/+$/, "") || ANTHROPIC_BASE_URL,
		isCustomEndpoint: (state) => state.baseUrl.trim().length > 0,
	},

	actions: {
		initializeStore() {
			const sessionKey = sessionStorage.getItem(KEY_STORAGE);
			const sessionUrl = sessionStorage.getItem(BASE_URL_STORAGE);
			const flagged = sessionStorage.getItem(SESSION_ONLY_STORAGE) === "1";

			// A session key wins over a remembered one: it is the fresher choice,
			// and it means a reload in this tab keeps using the safer storage.
			this.apiKey = sessionKey ?? localStorage.getItem(KEY_STORAGE) ?? "";
			this.baseUrl = sessionUrl ?? localStorage.getItem(BASE_URL_STORAGE) ?? "";
			this.sessionOnly = flagged || sessionKey !== null;
		},

		setKey(key: string) {
			this.apiKey = key.trim();
			persist(KEY_STORAGE, this.apiKey, this.sessionOnly);
		},

		setBaseUrl(url: string) {
			this.baseUrl = url.trim();
			persist(BASE_URL_STORAGE, this.baseUrl, this.sessionOnly);
		},

		setSessionOnly(value: boolean) {
			this.sessionOnly = value;
			// Move whatever is already stored, so checking the box takes effect
			// now rather than only on the next save.
			persist(KEY_STORAGE, this.apiKey, value);
			persist(BASE_URL_STORAGE, this.baseUrl, value);
			if (value) sessionStorage.setItem(SESSION_ONLY_STORAGE, "1");
			else sessionStorage.removeItem(SESSION_ONLY_STORAGE);
		},

		forget() {
			this.setKey("");
			this.setBaseUrl("");
		},
	},
});
