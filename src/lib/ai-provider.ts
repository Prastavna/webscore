// Provider-agnostic access to the model that backs every AI feature.
//
// WebScore never calls a vendor SDK directly. A provider preset names a wire
// protocol, a base URL and a model; `resolveLanguageModel()` turns that into an
// AI SDK model, and the rest of the app only sees `requestJson()`.
//
// The provider SDKs are imported on first use. Most sessions never call them,
// so the editor's entry chunk stays free of provider code — the same reason the
// transcription model is loaded lazily.

import type { LanguageModel } from "ai";

export type AiProtocol =
	| "openai"
	| "anthropic"
	| "google"
	| "openai-compatible";

export interface AiProviderPreset {
	id: string;
	label: string;
	protocol: AiProtocol;
	/** Full base URL, including any version path the API expects. */
	baseUrl: string;
	/** Used when the stored model name is empty. May be empty itself. */
	defaultModel: string;
	/** Shown as suggestions under the model field. */
	suggestedModels: string[];
	apiKeyUrl?: string;
	/** Local servers accept any bearer, so the key field is optional. */
	requiresKey: boolean;
	/** Whether the provider is known to allow browser-origin requests. */
	cors: "yes" | "no" | "unknown";
	note?: string;
}

/** Everything a request needs to reach one provider and model. */
export interface AiProviderConfig {
	presetId: string;
	protocol: AiProtocol;
	/** Effective base URL: the preset default or the user's override. */
	baseUrl: string;
	apiKey: string;
	model: string;
}

export const DEFAULT_PRESET_ID = "anthropic";

/**
 * Ordered by how likely someone is to reach for them. "Custom" stays last and
 * covers any endpoint that speaks the OpenAI chat-completions shape.
 */
export const PRESETS: AiProviderPreset[] = [
	{
		id: "anthropic",
		label: "Anthropic",
		protocol: "anthropic",
		baseUrl: "https://api.anthropic.com/v1",
		defaultModel: "claude-opus-5",
		suggestedModels: ["claude-opus-5", "claude-sonnet-4-5", "claude-haiku-4-5"],
		apiKeyUrl: "https://console.anthropic.com/settings/keys",
		requiresKey: true,
		cors: "yes",
		note: "Browser calls send the anthropic-dangerous-direct-browser-access header, which Anthropic requires for direct client-side use.",
	},
	{
		id: "openai",
		label: "OpenAI",
		protocol: "openai",
		baseUrl: "https://api.openai.com/v1",
		defaultModel: "gpt-4o",
		suggestedModels: ["gpt-4o", "gpt-4o-mini", "o3-mini"],
		apiKeyUrl: "https://platform.openai.com/api-keys",
		requiresKey: true,
		cors: "yes",
	},
	{
		id: "google",
		label: "Google Gemini",
		protocol: "google",
		baseUrl: "https://generativelanguage.googleapis.com/v1beta",
		defaultModel: "gemini-2.5-pro",
		suggestedModels: ["gemini-2.5-pro", "gemini-2.5-flash"],
		apiKeyUrl: "https://aistudio.google.com/apikey",
		requiresKey: true,
		cors: "yes",
	},
	{
		id: "openrouter",
		label: "OpenRouter",
		protocol: "openai-compatible",
		baseUrl: "https://openrouter.ai/api/v1",
		defaultModel: "",
		suggestedModels: [],
		apiKeyUrl: "https://openrouter.ai/keys",
		requiresKey: true,
		cors: "yes",
		note: "One key for models from every major lab; enter any model id OpenRouter lists.",
	},
	{
		id: "groq",
		label: "Groq",
		protocol: "openai-compatible",
		baseUrl: "https://api.groq.com/openai/v1",
		defaultModel: "llama-3.3-70b-versatile",
		suggestedModels: ["llama-3.3-70b-versatile"],
		apiKeyUrl: "https://console.groq.com/keys",
		requiresKey: true,
		cors: "yes",
	},
	{
		id: "deepseek",
		label: "DeepSeek",
		protocol: "openai-compatible",
		baseUrl: "https://api.deepseek.com/v1",
		defaultModel: "deepseek-chat",
		suggestedModels: ["deepseek-chat", "deepseek-reasoner"],
		apiKeyUrl: "https://platform.deepseek.com/api_keys",
		requiresKey: true,
		cors: "unknown",
	},
	{
		id: "mistral",
		label: "Mistral",
		protocol: "openai-compatible",
		baseUrl: "https://api.mistral.ai/v1",
		defaultModel: "mistral-large-latest",
		suggestedModels: ["mistral-large-latest"],
		apiKeyUrl: "https://console.mistral.ai/api-keys",
		requiresKey: true,
		cors: "unknown",
	},
	{
		id: "xai",
		label: "xAI (Grok)",
		protocol: "openai-compatible",
		baseUrl: "https://api.x.ai/v1",
		defaultModel: "",
		suggestedModels: [],
		apiKeyUrl: "https://console.x.ai",
		requiresKey: true,
		cors: "unknown",
	},
	{
		id: "together",
		label: "Together AI",
		protocol: "openai-compatible",
		baseUrl: "https://api.together.xyz/v1",
		defaultModel: "",
		suggestedModels: [],
		apiKeyUrl: "https://api.together.ai/settings/api-keys",
		requiresKey: true,
		cors: "unknown",
	},
	{
		id: "fireworks",
		label: "Fireworks AI",
		protocol: "openai-compatible",
		baseUrl: "https://api.fireworks.ai/inference/v1",
		defaultModel: "",
		suggestedModels: [],
		apiKeyUrl: "https://fireworks.ai/account/api-keys",
		requiresKey: true,
		cors: "unknown",
	},
	{
		id: "cerebras",
		label: "Cerebras",
		protocol: "openai-compatible",
		baseUrl: "https://api.cerebras.ai/v1",
		defaultModel: "",
		suggestedModels: [],
		apiKeyUrl: "https://cloud.cerebras.ai",
		requiresKey: true,
		cors: "unknown",
	},
	{
		id: "perplexity",
		label: "Perplexity",
		protocol: "openai-compatible",
		baseUrl: "https://api.perplexity.ai",
		defaultModel: "",
		suggestedModels: [],
		apiKeyUrl: "https://www.perplexity.ai/settings/api",
		requiresKey: true,
		cors: "unknown",
	},
	{
		id: "nebius",
		label: "Nebius AI Studio",
		protocol: "openai-compatible",
		baseUrl: "https://api.studio.nebius.ai/v1",
		defaultModel: "",
		suggestedModels: [],
		apiKeyUrl: "https://studio.nebius.ai",
		requiresKey: true,
		cors: "unknown",
	},
	{
		id: "hyperbolic",
		label: "Hyperbolic",
		protocol: "openai-compatible",
		baseUrl: "https://api.hyperbolic.xyz/v1",
		defaultModel: "",
		suggestedModels: [],
		apiKeyUrl: "https://app.hyperbolic.xyz/settings",
		requiresKey: true,
		cors: "unknown",
	},
	{
		id: "novita",
		label: "Novita AI",
		protocol: "openai-compatible",
		baseUrl: "https://api.novita.ai/v3/openai",
		defaultModel: "",
		suggestedModels: [],
		apiKeyUrl: "https://novita.ai/settings/key-management",
		requiresKey: true,
		cors: "unknown",
	},
	{
		id: "ollama",
		label: "Ollama (local)",
		protocol: "openai-compatible",
		baseUrl: "http://localhost:11434/v1",
		defaultModel: "llama3.1",
		suggestedModels: ["llama3.1", "qwen2.5"],
		requiresKey: false,
		cors: "no",
		note: 'Ollama rejects browser origins by default. Start it with OLLAMA_ORIGINS="*" (or this app\'s origin) for requests to go through.',
	},
	{
		id: "lmstudio",
		label: "LM Studio (local)",
		protocol: "openai-compatible",
		baseUrl: "http://localhost:1234/v1",
		defaultModel: "",
		suggestedModels: [],
		requiresKey: false,
		cors: "yes",
		note: "Enable the local server in LM Studio's Developer tab, with CORS turned on.",
	},
	{
		id: "llamacpp",
		label: "llama.cpp server (local)",
		protocol: "openai-compatible",
		baseUrl: "http://localhost:8080/v1",
		defaultModel: "",
		suggestedModels: [],
		requiresKey: false,
		cors: "yes",
	},
	{
		id: "vllm",
		label: "vLLM (local)",
		protocol: "openai-compatible",
		baseUrl: "http://localhost:8000/v1",
		defaultModel: "",
		suggestedModels: [],
		requiresKey: false,
		cors: "unknown",
		note: "Start vLLM with --allowed-origins to permit browser requests.",
	},
	{
		id: "custom",
		label: "Custom (OpenAI-compatible)",
		protocol: "openai-compatible",
		baseUrl: "",
		defaultModel: "",
		suggestedModels: [],
		requiresKey: false,
		cors: "unknown",
		note: "Any endpoint exposing /chat/completions. Point the base URL at the path that precedes /chat/completions.",
	},
];

export function getPreset(id: string): AiProviderPreset | undefined {
	return PRESETS.find((preset) => preset.id === id);
}

/** Stored settings may outlive a preset rename; fall back to the default. */
export function resolvePreset(id: string): AiProviderPreset {
	return getPreset(id) ?? PRESETS[0];
}

/** Trailing slashes make some providers 404 on the joined path. */
function normalizeBaseUrl(url: string): string {
	return url.trim().replace(/\/+$/, "");
}

/**
 * Builds the provider client behind one preset. Provider SDKs stay out of the
 * entry chunk because each branch is a dynamic import.
 */
export async function resolveLanguageModel(
	config: AiProviderConfig,
): Promise<LanguageModel> {
	const modelId = config.model.trim();
	if (!modelId) {
		throw new Error("Choose a model in the AI settings before using AI.");
	}

	const baseURL = normalizeBaseUrl(config.baseUrl);
	if (!baseURL) {
		throw new Error("Add a base URL in the AI settings before using AI.");
	}

	const apiKey = config.apiKey.trim();
	// Anthropic refuses browser-origin requests unless this opt-in header is
	// present. Other protocols do not need it.
	const headers =
		config.protocol === "anthropic"
			? { "anthropic-dangerous-direct-browser-access": "true" }
			: undefined;

	switch (config.protocol) {
		case "openai": {
			const { createOpenAI } = await import("@ai-sdk/openai");
			const provider = createOpenAI({ baseURL, apiKey, headers });
			// .chat() targets /chat/completions, which every OpenAI-shaped
			// gateway implements; the default callable uses the Responses API.
			return provider.chat(modelId);
		}
		case "anthropic": {
			const { createAnthropic } = await import("@ai-sdk/anthropic");
			return createAnthropic({ baseURL, apiKey, headers })(modelId);
		}
		case "google": {
			const { createGoogleGenerativeAI } = await import("@ai-sdk/google");
			return createGoogleGenerativeAI({ baseURL, apiKey, headers })(modelId);
		}
		case "openai-compatible": {
			const { createOpenAICompatible } =
				await import("@ai-sdk/openai-compatible");
			return createOpenAICompatible({
				name: config.presetId,
				baseURL,
				// Local runtimes accept any bearer; a placeholder keeps servers
				// that require the header from returning 401.
				apiKey: apiKey || "not-needed",
				headers,
			}).chatModel(modelId);
		}
	}
}

function isAbort(error: unknown): boolean {
	const name = (error as { name?: unknown } | null)?.name;
	return name === "AbortError" || name === "TimeoutError";
}

function statusOf(error: unknown): number | undefined {
	const value = (error as { statusCode?: unknown; status?: unknown } | null)
		?.statusCode;
	const fallback = (error as { status?: unknown } | null)?.status;
	const status = typeof value === "number" ? value : fallback;
	return typeof status === "number" ? status : undefined;
}

function isNetworkFailure(message: string): boolean {
	const text = message.toLowerCase();
	return (
		text.includes("failed to fetch") ||
		text.includes("networkerror") ||
		text.includes("network error") ||
		text.includes("load failed") ||
		text.includes("fetch failed") ||
		text.includes("econnreset") ||
		text.includes("etimedout") ||
		text.includes("timed out")
	);
}

function networkHint(config: AiProviderConfig): string {
	if (!config.baseUrl) {
		return "Add a base URL in the AI settings, then try again.";
	}
	const local = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])/i.test(
		config.baseUrl,
	);
	if (local) {
		return `Could not reach ${config.baseUrl}. Check the server is running and that it allows cross-origin requests from this page.`;
	}
	const preset = getPreset(config.presetId);
	if (preset?.cors === "no") {
		return `Could not reach ${config.baseUrl}. This provider blocks browser-origin requests, so it needs a proxy that allows this page's origin.`;
	}
	return `Could not reach ${config.baseUrl}. This is usually a network or CORS problem — the provider must allow requests from this page's origin, and some providers need a proxy.`;
}

/** Turn a provider failure into text suitable for the dialog. */
export function describeAiError(
	error: unknown,
	config: AiProviderConfig,
): string {
	if (isAbort(error)) return "Cancelled.";

	const status = statusOf(error);
	if (status === 401) {
		return "That API key was rejected. Check it and try again.";
	}
	if (status === 402) {
		return "The provider says this account has no credit left.";
	}
	if (status === 403) {
		return "That key does not have access to this model.";
	}
	if (status === 404) {
		return "The provider did not find that model or endpoint. Check the model name and base URL.";
	}
	if (status === 413) {
		return "The request was too large for this model. Try a shorter passage.";
	}
	if (status === 429) {
		return "Rate limited by the provider. Wait a moment and try again.";
	}

	const message = error instanceof Error ? error.message : String(error);
	const cause = (error as { cause?: unknown } | null)?.cause;
	const causeText = cause instanceof Error ? ` ${cause.message}` : "";
	// A failed fetch with no status is CORS, offline, or a dead server. The
	// browser hides which, so name the common causes rather than surfacing the
	// bare "Failed to fetch".
	if (isNetworkFailure(`${message}${causeText}`)) return networkHint(config);

	if (status !== undefined && status >= 500) {
		return "The provider had a server error. Try again in a moment.";
	}
	if (status === 400 || status === 422) {
		return `The provider rejected the request: ${message.slice(0, 300)}`;
	}
	return message || "Something went wrong.";
}
