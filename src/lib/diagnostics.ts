// Opt-in usage events and a local error log.
//
// WebScore ships no analytics service. Events are off until the person turns
// them on, are stored in this browser, and are sent only when the build names
// an endpoint and the person asks (or leaves the page with sharing on). Error
// details are kept locally even when sharing is off, because they are useful in
// a bug report; they never leave on their own.

export type DiagnosticValue = string | number | boolean;

export interface DiagnosticEvent {
	name: string;
	at: string;
	props?: Record<string, DiagnosticValue>;
}

export interface DiagnosticError {
	at: string;
	message: string;
	detail?: string;
	context?: string;
	url?: string;
	userAgent?: string;
}

export interface DiagnosticsSnapshot {
	enabled: boolean;
	events: DiagnosticEvent[];
	errors: DiagnosticError[];
}

export const DIAGNOSTICS_ENABLED_KEY = "webscore.diagnostics.enabled";
export const DIAGNOSTICS_EVENTS_KEY = "webscore.diagnostics.events";
export const DIAGNOSTICS_ERRORS_KEY = "webscore.diagnostics.errors";
export const MAX_EVENTS = 200;
export const MAX_ERRORS = 25;

function storage(): Storage | null {
	try {
		return typeof localStorage === "undefined" ? null : localStorage;
	} catch {
		return null;
	}
}

/** Remove the obvious identifiers before a message or property is stored. */
export function redactDiagnostic(text: string): string {
	return (
		text
			.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]")
			// Covers Anthropic (sk-ant-…), OpenAI (sk-…), OpenRouter (sk-or-…)
			// and the other services that use an sk- prefix.
			.replace(/\bsk-[A-Za-z0-9_-]{8,}\b/g, "[api-key]")
			.replace(/\bgsk_[A-Za-z0-9]{8,}\b/g, "[api-key]")
			.replace(/\bAIza[A-Za-z0-9_-]{8,}\b/g, "[api-key]")
			.replace(/\bxai-[A-Za-z0-9_-]{8,}\b/g, "[api-key]")
			.replace(/\bhf_[A-Za-z0-9]{8,}\b/g, "[api-key]")
			.replace(/\bBearer\s+[A-Za-z0-9._-]{12,}\b/gi, "Bearer [token]")
			.replace(
				/\beyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\b/g,
				"[token]",
			)
			.replace(
				/\b(access_token|refresh_token|id_token|provider_token|code_verifier|code)=([^&\s]+)/gi,
				"$1=[redacted]",
			)
			.slice(0, 1000)
	);
}

const SENSITIVE_URL_PARAMS =
	/^(?:access_token|refresh_token|id_token|provider_token|provider_refresh_token|code|code_verifier|state|error|error_code|error_description)$/i;

function redactUrlParams(params: URLSearchParams): void {
	for (const key of [...params.keys()]) {
		if (SENSITIVE_URL_PARAMS.test(key)) params.set(key, "[redacted]");
	}
}

/**
 * A URL safe to store or share.
 *
 * OAuth callbacks carry credentials in the fragment, and error bundles are
 * explicitly meant to be attached to a bug report. Redaction therefore happens
 * at capture time, not only when a dialog renders.
 */
export function redactUrl(value: string): string {
	let url: URL;
	try {
		url = new URL(value);
	} catch {
		return redactDiagnostic(value);
	}
	redactUrlParams(url.searchParams);
	if (url.hash.length > 1) {
		const raw = url.hash.slice(1);
		if (raw.includes("=")) {
			const params = new URLSearchParams(raw);
			redactUrlParams(params);
			url.hash = params.toString();
		} else {
			url.hash = "redacted";
		}
	}
	return url.toString();
}

function readJson<T>(key: string, fallback: T): T {
	const store = storage();
	if (!store) return fallback;
	try {
		const parsed: unknown = JSON.parse(store.getItem(key) ?? "");
		return parsed as T;
	} catch {
		return fallback;
	}
}

function writeJson(key: string, value: unknown): void {
	const store = storage();
	if (!store) return;
	try {
		store.setItem(key, JSON.stringify(value));
	} catch {
		// A full or private-mode store only costs the next session's log.
	}
}

export function diagnosticsEnabled(): boolean {
	const store = storage();
	try {
		return store?.getItem(DIAGNOSTICS_ENABLED_KEY) === "1";
	} catch {
		return false;
	}
}

export function setDiagnosticsEnabled(enabled: boolean): void {
	const store = storage();
	if (!store) return;
	try {
		if (enabled) store.setItem(DIAGNOSTICS_ENABLED_KEY, "1");
		else store.removeItem(DIAGNOSTICS_ENABLED_KEY);
	} catch {
		// See writeJson.
	}
}

/** A bounded, de-duplicated list, newest last. */
export function readDiagnosticEvents(): DiagnosticEvent[] {
	const value = readJson<unknown>(DIAGNOSTICS_EVENTS_KEY, []);
	if (!Array.isArray(value)) return [];
	return value
		.filter(
			(entry): entry is DiagnosticEvent =>
				!!entry &&
				typeof entry === "object" &&
				typeof (entry as DiagnosticEvent).name === "string" &&
				typeof (entry as DiagnosticEvent).at === "string",
		)
		.slice(-MAX_EVENTS);
}

export function readDiagnosticErrors(): DiagnosticError[] {
	const value = readJson<unknown>(DIAGNOSTICS_ERRORS_KEY, []);
	if (!Array.isArray(value)) return [];
	return value
		.filter(
			(entry): entry is DiagnosticError =>
				!!entry &&
				typeof entry === "object" &&
				typeof (entry as DiagnosticError).message === "string" &&
				typeof (entry as DiagnosticError).at === "string",
		)
		.slice(-MAX_ERRORS);
}

export function readDiagnostics(): DiagnosticsSnapshot {
	return {
		enabled: diagnosticsEnabled(),
		events: readDiagnosticEvents(),
		errors: readDiagnosticErrors(),
	};
}

/** Record one funnel event. Does nothing unless sharing is enabled. */
export function recordDiagnosticEvent(
	name: string,
	props: Record<string, DiagnosticValue> = {},
): void {
	if (!diagnosticsEnabled()) return;
	const clean: Record<string, DiagnosticValue> = {};
	for (const [key, value] of Object.entries(props)) {
		if (
			typeof value === "string" ||
			typeof value === "number" ||
			typeof value === "boolean"
		) {
			clean[key] =
				typeof value === "string"
					? redactDiagnostic(value).slice(0, 80)
					: value;
		}
	}
	const events = readDiagnosticEvents();
	events.push({
		name: name.slice(0, 60),
		at: new Date().toISOString(),
		...(Object.keys(clean).length > 0 ? { props: clean } : {}),
	});
	writeJson(DIAGNOSTICS_EVENTS_KEY, events.slice(-MAX_EVENTS));
}

/** Record an error locally, whether or not usage sharing is on. */
export function recordDiagnosticError(error: unknown, context?: string): void {
	const message =
		error instanceof Error
			? error.message || error.name
			: typeof error === "string"
				? error
				: "Unknown error";
	const detail =
		error instanceof Error && error.stack ? error.stack : undefined;
	const errors = readDiagnosticErrors();
	errors.push({
		at: new Date().toISOString(),
		message: redactDiagnostic(message).slice(0, 300),
		...(detail ? { detail: redactDiagnostic(detail).slice(0, 4000) } : {}),
		...(context ? { context: redactDiagnostic(context).slice(0, 200) } : {}),
		...(typeof window !== "undefined"
			? { url: redactUrl(window.location.href) }
			: {}),
		...(typeof navigator !== "undefined"
			? { userAgent: navigator.userAgent.slice(0, 300) }
			: {}),
	});
	writeJson(DIAGNOSTICS_ERRORS_KEY, errors.slice(-MAX_ERRORS));
}

export function clearDiagnostics(): void {
	const store = storage();
	if (!store) return;
	try {
		store.removeItem(DIAGNOSTICS_EVENTS_KEY);
		store.removeItem(DIAGNOSTICS_ERRORS_KEY);
	} catch {
		// See writeJson.
	}
}

export interface DiagnosticSummary {
	totalEvents: number;
	byName: { name: string; count: number }[];
	firstAt: string | null;
	lastAt: string | null;
	errorCount: number;
	days: string[];
}

export function summarizeDiagnostics(
	snapshot: DiagnosticsSnapshot,
): DiagnosticSummary {
	const counts = new Map<string, number>();
	for (const event of snapshot.events) {
		counts.set(event.name, (counts.get(event.name) ?? 0) + 1);
	}
	const days = [
		...new Set(snapshot.events.map((event) => event.at.slice(0, 10))),
	].sort();
	return {
		totalEvents: snapshot.events.length,
		byName: [...counts.entries()]
			.map(([name, count]) => ({ name, count }))
			.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
		firstAt: snapshot.events[0]?.at ?? null,
		lastAt: snapshot.events[snapshot.events.length - 1]?.at ?? null,
		errorCount: snapshot.errors.length,
		days,
	};
}

/** A JSON bundle a person can attach to a bug report or load into a sheet. */
export function exportDiagnostics(snapshot = readDiagnostics()): string {
	return JSON.stringify(
		{
			app: "webscore",
			kind: "diagnostics",
			exportedAt: new Date().toISOString(),
			enabled: snapshot.enabled,
			summary: summarizeDiagnostics(snapshot),
			events: snapshot.events,
			errors: snapshot.errors,
		},
		null,
		2,
	);
}

/**
 * Send the local bundle to a configured endpoint.
 *
 * There is no default endpoint and no automatic send unless a caller passes the
 * build's value and sharing is on. A failed send leaves the local log intact.
 */
export async function sendDiagnostics(endpoint: string): Promise<boolean> {
	if (!endpoint || !diagnosticsEnabled()) return false;
	try {
		const response = await fetch(endpoint, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: exportDiagnostics(),
			keepalive: true,
		});
		return response.ok;
	} catch {
		return false;
	}
}
