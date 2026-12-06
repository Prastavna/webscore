// One place for "the app is broken".
//
// An uncaught error anywhere — a component render, an event handler, a promise
// nobody awaited — ends up here, and the shell reads this ref to trade the
// editor for a recovery screen. The first useful error wins: later errors are
// usually consequences of the first one, and replacing the cause with a
// symptom would make the recovery screen less useful, not more.
import { shallowRef } from "vue";

import { recordDiagnosticError } from "@/lib/diagnostics";

export interface FatalError {
	message: string;
	detail?: string;
	at: string;
}

export const fatalError = shallowRef<FatalError | null>(null);

/** A readable line for a value that is not an Error. */
function textFrom(value: unknown): string {
	if (typeof value === "string") return value;
	if (
		typeof value === "number" ||
		typeof value === "boolean" ||
		typeof value === "bigint"
	) {
		return `${value}`;
	}
	if (typeof value === "symbol") return value.description ?? "symbol";
	if (typeof value === "function") {
		return value.name ? `[Function ${value.name}]` : "[Function]";
	}
	if (value === null) return "null";
	if (value === undefined) return "undefined";
	try {
		const json = JSON.stringify(value);
		if (typeof json === "string") return json;
	} catch {
		// Circular or otherwise unserialisable.
	}
	return Object.prototype.toString.call(value);
}

/** Turn anything that can be thrown into text that is safe to display. */
function normalise(
	error: unknown,
	context?: string,
): { message: string; detail?: string } {
	let message = "Unknown error";
	let detail: string | undefined;

	if (error instanceof Error) {
		message = error.message || error.name || message;
		detail = error.stack;
	} else if (typeof error === "string") {
		message = error || message;
	} else if (error && typeof error === "object") {
		// Errors from another realm fail `instanceof`, but still carry a
		// message. A plain object may too, so prefer it over stringifying.
		const shaped = error as { message?: unknown; stack?: unknown };
		if (typeof shaped.message === "string" && shaped.message) {
			message = shaped.message;
			if (typeof shaped.stack === "string") detail = shaped.stack;
		} else {
			message = textFrom(error);
		}
	} else if (error !== undefined && error !== null) {
		message = textFrom(error);
	}

	if (context) {
		detail = detail
			? `${detail}\n\nContext: ${context}`
			: `Context: ${context}`;
	}

	return { message, detail };
}

/**
 * Record a fatal error and let the recovery screen take over.
 *
 * Deliberately never throws: this runs from error handlers, including the one
 * checking whether the app can render at all. If something is already on
 * screen, a missing stack is filled in but the first message is kept.
 */
export function reportFatal(error: unknown, context?: string): void {
	const normalised = normalise(error, context);

	try {
		console.error(
			`[webscore] fatal error${context ? ` (${context})` : ""}`,
			error,
		);
	} catch {
		// A broken console must not be able to prevent recovery.
	}

	// Keep a local copy for a bug report. This never leaves the browser on its
	// own; the diagnostics panel decides whether sharing is on.
	try {
		recordDiagnosticError(error, context);
	} catch {
		// Logging must not be able to prevent recovery either.
	}

	const current = fatalError.value;
	if (current) {
		// The first error is the cause. A later one may still know where it
		// came from, so borrow a detail the first report did not have.
		if (!current.detail && normalised.detail) {
			fatalError.value = { ...current, detail: normalised.detail };
		}
		return;
	}

	fatalError.value = {
		message: normalised.message,
		...(normalised.detail ? { detail: normalised.detail } : {}),
		at: new Date().toISOString(),
	};
}

/** Put the editor back, for a caller that knows the problem was transient. */
export function clearFatal(): void {
	fatalError.value = null;
}
