import { describe, expect, it } from "vite-plus/test";

import {
	type AiProviderConfig,
	PRESETS,
	describeAiError,
	getPreset,
	resolvePreset,
} from "./ai-provider";

function config(overrides: Partial<AiProviderConfig> = {}): AiProviderConfig {
	return {
		presetId: "anthropic",
		protocol: "anthropic",
		baseUrl: "https://api.anthropic.com/v1",
		apiKey: "test",
		model: "claude-opus-5",
		...overrides,
	};
}

describe("provider presets", () => {
	it("has unique ids and a default first entry", () => {
		const ids = PRESETS.map((preset) => preset.id);
		expect(new Set(ids).size).toBe(ids.length);
		expect(resolvePreset("missing").id).toBe(PRESETS[0].id);
	});

	it("resolves a known preset", () => {
		expect(getPreset("openai")?.protocol).toBe("openai");
		expect(getPreset("ollama")?.requiresKey).toBe(false);
	});
});

describe("provider errors", () => {
	it("treats an abort as a user action", () => {
		const error = new Error("The operation was aborted");
		error.name = "AbortError";
		expect(describeAiError(error, config())).toBe("Cancelled.");
	});

	it("maps a rejected key", () => {
		const error = Object.assign(new Error("401"), { statusCode: 401 });
		expect(describeAiError(error, config())).toContain("rejected");
	});

	it("maps a missing model", () => {
		const error = Object.assign(new Error("404"), { statusCode: 404 });
		expect(describeAiError(error, config())).toContain("did not find");
	});

	it("names a local endpoint when the fetch is blocked", () => {
		const message = describeAiError(
			new Error("Failed to fetch"),
			config({ baseUrl: "http://127.0.0.1:8787" }),
		);
		expect(message).toContain("127.0.0.1:8787");
		expect(message).toContain("cross-origin");
	});

	it("mentions CORS for a hosted endpoint", () => {
		const message = describeAiError(
			new Error("Failed to fetch"),
			config({ baseUrl: "https://api.example.com/v1" }),
		);
		expect(message).toContain("CORS");
	});
});
