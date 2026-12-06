import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

import {
	MAX_EVENTS,
	clearDiagnostics,
	diagnosticsEnabled,
	exportDiagnostics,
	readDiagnostics,
	recordDiagnosticError,
	recordDiagnosticEvent,
	redactDiagnostic,
	setDiagnosticsEnabled,
	summarizeDiagnostics,
} from "./diagnostics";

beforeEach(() => {
	const values = new Map<string, string>();
	vi.stubGlobal("localStorage", {
		getItem: (key: string) => values.get(key) ?? null,
		setItem: (key: string, value: string) => values.set(key, value),
		removeItem: (key: string) => values.delete(key),
		clear: () => values.clear(),
		key: () => null,
		get length() {
			return values.size;
		},
	});
});

describe("diagnostics consent", () => {
	it("records nothing while sharing is off", () => {
		expect(diagnosticsEnabled()).toBe(false);
		recordDiagnosticEvent("first_note", { instrument: "piano" });
		expect(readDiagnostics().events).toEqual([]);
	});

	it("records a bounded event once sharing is on", () => {
		setDiagnosticsEnabled(true);
		recordDiagnosticEvent("score_played", { parts: 3, loop: true });
		const events = readDiagnostics().events;
		expect(events).toHaveLength(1);
		expect(events[0].name).toBe("score_played");
		expect(events[0].props).toEqual({ parts: 3, loop: true });
	});

	it("caps the event list", () => {
		setDiagnosticsEnabled(true);
		for (let i = 0; i < MAX_EVENTS + 10; i++) {
			recordDiagnosticEvent("event", { i });
		}
		expect(readDiagnostics().events).toHaveLength(MAX_EVENTS);
	});
});

describe("error log", () => {
	it("keeps errors locally even with sharing off", () => {
		recordDiagnosticError(new Error("boom at user@example.com"), "render");
		const errors = readDiagnostics().errors;
		expect(errors).toHaveLength(1);
		expect(errors[0].message).toContain("[email]");
		expect(errors[0].context).toBe("render");
	});

	it("redacts keys and bearer tokens", () => {
		expect(redactDiagnostic("sk-ant-abcdefghijklmnop")).toContain("[api-key]");
		expect(redactDiagnostic("Bearer abcdefghijklmnopqrstuvwxyz")).toContain(
			"Bearer [token]",
		);
	});
});

describe("summary and export", () => {
	it("counts events by name and errors", () => {
		setDiagnosticsEnabled(true);
		recordDiagnosticEvent("score_played");
		recordDiagnosticEvent("score_played");
		recordDiagnosticEvent("score_exported", { format: "wav" });
		recordDiagnosticError(new Error("one"));
		const summary = summarizeDiagnostics(readDiagnostics());
		expect(summary.totalEvents).toBe(3);
		expect(summary.byName[0]).toEqual({ name: "score_played", count: 2 });
		expect(summary.errorCount).toBe(1);
	});

	it("exports a JSON bundle and clears it", () => {
		setDiagnosticsEnabled(true);
		recordDiagnosticEvent("score_played");
		const bundle = JSON.parse(exportDiagnostics()) as {
			kind: string;
			summary: { totalEvents: number };
		};
		expect(bundle.kind).toBe("diagnostics");
		expect(bundle.summary.totalEvents).toBe(1);

		clearDiagnostics();
		expect(readDiagnostics().events).toEqual([]);
		expect(readDiagnostics().errors).toEqual([]);
	});
});
