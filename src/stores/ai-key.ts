// Bring-your-own-key settings for the AI composer.
//
// The key never leaves the browser: it is read from localStorage and put
// straight on the request to Anthropic (or to whatever base URL is configured).
// WebScore has no server component in this path — nothing is proxied, logged or
// sent to Supabase. localStorage is readable by any script running on this
// origin, which is why `AiComposeDialog` says so and offers "Forget key".

import { defineStore } from "pinia";

const KEY_STORAGE = "webscore.ai.apiKey";
const BASE_URL_STORAGE = "webscore.ai.baseUrl";

export const ANTHROPIC_BASE_URL = "https://api.anthropic.com";

interface AiKeyState {
	apiKey: string;
	/** Empty means Anthropic direct. Set it to reach a local proxy instead. */
	baseUrl: string;
}

export const useAiKeyStore = defineStore("aiKey", {
	state: (): AiKeyState => ({ apiKey: "", baseUrl: "" }),

	getters: {
		hasKey: (state) => state.apiKey.trim().length > 0,
		/** What the SDK should actually be pointed at. */
		effectiveBaseUrl: (state) =>
			state.baseUrl.trim().replace(/\/+$/, "") || ANTHROPIC_BASE_URL,
		isCustomEndpoint: (state) => state.baseUrl.trim().length > 0,
	},

	actions: {
		initializeStore() {
			this.apiKey = localStorage.getItem(KEY_STORAGE) ?? "";
			this.baseUrl = localStorage.getItem(BASE_URL_STORAGE) ?? "";
		},

		setKey(key: string) {
			this.apiKey = key.trim();
			if (this.apiKey) localStorage.setItem(KEY_STORAGE, this.apiKey);
			else localStorage.removeItem(KEY_STORAGE);
		},

		setBaseUrl(url: string) {
			this.baseUrl = url.trim();
			if (this.baseUrl) localStorage.setItem(BASE_URL_STORAGE, this.baseUrl);
			else localStorage.removeItem(BASE_URL_STORAGE);
		},

		forget() {
			this.setKey("");
			this.setBaseUrl("");
		},
	},
});
