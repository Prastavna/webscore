// Bring-your-own-key settings for the AI features.
//
// The key never leaves the browser: it is read from browser storage and put
// straight on the request to the selected provider. WebScore has no server
// component in this path — nothing is proxied, logged or sent to Supabase.
// That storage is readable by any script running on this origin, which is why
// the panel says so and offers "Forget key".
//
// The provider, model, base URL and key can be kept for this tab only
// (`sessionOnly`): they go into sessionStorage, which the browser drops when
// the tab closes. That is the safer choice on a shared computer, and it is why
// `initializeStore` prefers a session value over a remembered one.

import { defineStore } from "pinia";

import {
	type AiProviderConfig,
	DEFAULT_PRESET_ID,
	getPreset,
	resolvePreset,
} from "@/lib/ai-provider";

const PRESET_STORAGE = "webscore.ai.presetId";
const MODEL_STORAGE = "webscore.ai.model";
const KEY_STORAGE = "webscore.ai.apiKey";
const BASE_URL_STORAGE = "webscore.ai.baseUrl";
const SESSION_ONLY_STORAGE = "webscore.ai.sessionOnly";

interface AiKeyState {
	presetId: string;
	/** Empty means the preset's default model. */
	model: string;
	apiKey: string;
	/** Empty means the preset's base URL. */
	baseUrl: string;
	/** Keep everything in sessionStorage so closing the tab erases it. */
	sessionOnly: boolean;
}

/**
 * Write to the chosen storage and clear the other copy, so switching the
 * session-only option cannot leave a key behind in the old place.
 */
function persist(entries: Array<[string, string]>, sessionOnly: boolean): void {
	const kept = sessionOnly ? sessionStorage : localStorage;
	const other = sessionOnly ? localStorage : sessionStorage;
	for (const [name, value] of entries) {
		if (value) kept.setItem(name, value);
		else kept.removeItem(name);
		other.removeItem(name);
	}
}

/** A session value wins over a remembered one: it is the fresher choice. */
function read(name: string, fallback = ""): string {
	return sessionStorage.getItem(name) ?? localStorage.getItem(name) ?? fallback;
}

export interface AiProviderDraft {
	presetId: string;
	model: string;
	apiKey: string;
	baseUrl: string;
	sessionOnly: boolean;
}

export const useAiKeyStore = defineStore("aiKey", {
	state: (): AiKeyState => ({
		presetId: DEFAULT_PRESET_ID,
		model: "",
		apiKey: "",
		baseUrl: "",
		sessionOnly: false,
	}),

	getters: {
		preset(state) {
			return resolvePreset(state.presetId);
		},
		/** What the request should actually use. */
		effectiveModel(state): string {
			return state.model.trim() || resolvePreset(state.presetId).defaultModel;
		},
		effectiveBaseUrl(state): string {
			const override = state.baseUrl.trim().replace(/\/+$/, "");
			return override || resolvePreset(state.presetId).baseUrl;
		},
		hasKey: (state) => state.apiKey.trim().length > 0,
		/** Ready to send a request: model and endpoint, plus a key if needed. */
		isConfigured(state): boolean {
			const preset = resolvePreset(state.presetId);
			const model = state.model.trim() || preset.defaultModel;
			const baseUrl =
				state.baseUrl.trim().replace(/\/+$/, "") || preset.baseUrl;
			return (
				model.length > 0 &&
				baseUrl.length > 0 &&
				(state.apiKey.trim().length > 0 || !preset.requiresKey)
			);
		},
		config(state): AiProviderConfig {
			const preset = resolvePreset(state.presetId);
			return {
				presetId: state.presetId,
				protocol: preset.protocol,
				baseUrl: state.baseUrl.trim().replace(/\/+$/, "") || preset.baseUrl,
				apiKey: state.apiKey,
				model: state.model.trim() || preset.defaultModel,
			};
		},
	},

	actions: {
		initializeStore() {
			const flagged = sessionStorage.getItem(SESSION_ONLY_STORAGE) === "1";
			const sessionPreset = sessionStorage.getItem(PRESET_STORAGE);
			const sessionKey = sessionStorage.getItem(KEY_STORAGE);
			const sessionUrl = sessionStorage.getItem(BASE_URL_STORAGE);
			const storedPreset =
				sessionPreset ??
				localStorage.getItem(PRESET_STORAGE) ??
				DEFAULT_PRESET_ID;
			this.presetId = getPreset(storedPreset)
				? storedPreset
				: DEFAULT_PRESET_ID;
			this.model = read(MODEL_STORAGE);
			this.apiKey = read(KEY_STORAGE);
			this.baseUrl = read(BASE_URL_STORAGE);
			// Any session value means the person chose the safer storage, even
			// if they cleared the key afterwards.
			this.sessionOnly =
				flagged ||
				sessionPreset !== null ||
				sessionKey !== null ||
				sessionUrl !== null;
		},

		/** Save the whole draft at once. */
		saveProvider(draft: AiProviderDraft) {
			this.presetId = getPreset(draft.presetId)
				? draft.presetId
				: this.presetId;
			this.model = draft.model.trim();
			this.apiKey = draft.apiKey.trim();
			this.baseUrl = draft.baseUrl.trim();
			this.sessionOnly = draft.sessionOnly;
			this.persistAll();
		},

		forget() {
			this.apiKey = "";
			this.persistAll();
		},

		persistAll() {
			persist(
				[
					[PRESET_STORAGE, this.presetId],
					[MODEL_STORAGE, this.model],
					[KEY_STORAGE, this.apiKey],
					[BASE_URL_STORAGE, this.baseUrl],
				],
				this.sessionOnly,
			);
			if (this.sessionOnly) sessionStorage.setItem(SESSION_ONLY_STORAGE, "1");
			else sessionStorage.removeItem(SESSION_ONLY_STORAGE);
		},
	},
});
