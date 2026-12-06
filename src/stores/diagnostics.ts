// Reactive wrapper around the local diagnostics log.
//
// Components read counts and errors from here; code that must keep working
// before Pinia (the global error handlers) writes through `lib/diagnostics.ts`
// directly. Both read the same browser keys.

import { defineStore } from "pinia";

import {
	type DiagnosticError,
	type DiagnosticEvent,
	type DiagnosticSummary,
	type DiagnosticValue,
	clearDiagnostics,
	diagnosticsEnabled,
	exportDiagnostics,
	readDiagnosticErrors,
	readDiagnosticEvents,
	recordDiagnosticEvent,
	sendDiagnostics,
	setDiagnosticsEnabled,
	summarizeDiagnostics,
} from "@/lib/diagnostics";

const ENDPOINT = (import.meta.env.VITE_DIAGNOSTICS_ENDPOINT ?? "").trim();

interface DiagnosticsState {
	enabled: boolean;
	events: DiagnosticEvent[];
	errors: DiagnosticError[];
	endpoint: string;
	sending: boolean;
	lastSendOk: boolean | null;
}

export const useDiagnosticsStore = defineStore("diagnostics", {
	state: (): DiagnosticsState => ({
		enabled: diagnosticsEnabled(),
		events: readDiagnosticEvents(),
		errors: readDiagnosticErrors(),
		endpoint: ENDPOINT,
		sending: false,
		lastSendOk: null,
	}),

	getters: {
		summary(state): DiagnosticSummary {
			return summarizeDiagnostics({
				enabled: state.enabled,
				events: state.events,
				errors: state.errors,
			});
		},
		configured: (state) => state.endpoint.length > 0,
	},

	actions: {
		refresh() {
			this.enabled = diagnosticsEnabled();
			this.events = readDiagnosticEvents();
			this.errors = readDiagnosticErrors();
		},

		setEnabled(enabled: boolean) {
			setDiagnosticsEnabled(enabled);
			this.enabled = enabled;
			this.refresh();
		},

		record(name: string, props: Record<string, DiagnosticValue> = {}) {
			if (!this.enabled) return;
			recordDiagnosticEvent(name, props);
			this.refresh();
		},

		clear() {
			clearDiagnostics();
			this.refresh();
		},

		exportText(): string {
			this.refresh();
			return exportDiagnostics({
				enabled: this.enabled,
				events: this.events,
				errors: this.errors,
			});
		},

		async sendNow(): Promise<boolean> {
			if (!this.endpoint || this.sending) return false;
			this.sending = true;
			try {
				this.lastSendOk = await sendDiagnostics(this.endpoint);
				return this.lastSendOk;
			} finally {
				this.sending = false;
			}
		},
	},
});
