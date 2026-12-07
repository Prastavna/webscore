<script setup lang="ts">
// The last screen the editor should ever show.
//
// It has to work while everything else is broken, so it reads the score on
// demand (not at setup) and keeps every action in its own try/catch. A draft
// download is the one thing a person needs from here; reload comes second.
import { Copy, Download, RotateCcw } from "lucide-vue-next";
import { computed, ref } from "vue";

import { redactUrl } from "@/lib/diagnostics";
import { fatalError } from "@/lib/fatal";

import SegnoMark from "./ui/SegnoMark.vue";

const status = ref("");
const busy = ref(false);

const error = computed(() => fatalError.value);

function describe(value: unknown): string {
	if (value instanceof Error) return value.message || value.name;
	if (typeof value === "string") return value;
	try {
		const json = JSON.stringify(value);
		if (typeof json === "string") return json;
	} catch {
		// Circular or otherwise unserialisable.
	}
	return "an unknown error";
}

/** A filename-safe day, so repeated exports do not overwrite each other. */
function dateStamp(): string {
	const now = new Date();
	const pad = (n: number) => String(n).padStart(2, "0");
	return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function formatTime(at: string | undefined): string {
	if (!at) return "just now";
	const date = new Date(at);
	if (Number.isNaN(date.getTime())) return at;
	return date.toLocaleString();
}

/** Blob download. Appends the link so older browsers see a real click. */
function download(filename: string, content: string, type: string): void {
	const blob = new Blob([content], { type });
	const url = URL.createObjectURL(blob);
	const link = document.createElement("a");
	link.href = url;
	link.download = filename;
	link.style.display = "none";
	document.body.append(link);
	link.click();
	link.remove();
	// The click starts the download asynchronously; do not revoke under it.
	setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Everything a person (or a bug report) would want when the draft is lost. */
function errorDetails(): string {
	const current = fatalError.value;
	return JSON.stringify(
		{
			app: "webscore",
			kind: "error",
			savedAt: new Date().toISOString(),
			at: current?.at ?? null,
			message: current?.message ?? "Unknown error",
			detail: current?.detail ?? null,
			url: redactUrl(window.location.href),
			userAgent: navigator.userAgent,
		},
		null,
		2,
	);
}

/**
 * Save the score as JSON.
 *
 * `useScoreStore` is imported lazily: if the store module itself is what blew
 * up, this screen still mounts and can hand over the error report instead.
 */
async function exportDraft(): Promise<void> {
	if (busy.value) return;
	busy.value = true;
	status.value = "";
	const stamp = dateStamp();

	try {
		const { useScoreStore } = await import("@/stores/score");
		const store = useScoreStore();
		// JSON round-trip unwraps the Vue proxy; the model is JSON by design.
		const score: unknown = JSON.parse(JSON.stringify(store.score));
		const payload = {
			schemaVersion: 1,
			app: "webscore",
			savedAt: new Date().toISOString(),
			score,
		};
		const filename = `webscore-draft-${stamp}.json`;
		download(filename, JSON.stringify(payload, null, 2), "application/json");
		status.value = `Draft downloaded as ${filename}.`;
	} catch (err) {
		// The score could not be read or written. Do not leave the person
		// empty-handed: the error report is still worth keeping.
		try {
			const filename = `webscore-error-${stamp}.json`;
			download(filename, errorDetails(), "application/json");
			status.value = `The draft could not be read (${describe(err)}). Downloaded the error details instead.`;
		} catch (fallbackErr) {
			status.value = `Could not download a draft: ${describe(err)}. ${describe(fallbackErr)}.`;
		}
	} finally {
		busy.value = false;
	}
}

async function copyDetails(): Promise<void> {
	const text = errorDetails();
	try {
		if (navigator.clipboard?.writeText) {
			await navigator.clipboard.writeText(text);
			status.value = "Error details copied.";
			return;
		}
	} catch {
		// Permission denied or an insecure context; try the older path.
	}
	try {
		const area = document.createElement("textarea");
		area.value = text;
		area.setAttribute("readonly", "");
		area.style.position = "fixed";
		area.style.opacity = "0";
		document.body.append(area);
		area.select();
		const copied = document.execCommand("copy");
		area.remove();
		status.value = copied
			? "Error details copied."
			: "Could not copy — select the details above.";
	} catch {
		status.value = "Could not copy — select the details above.";
	}
}

function reload(): void {
	window.location.reload();
}
</script>

<template>
	<section
		role="alert"
		aria-labelledby="crash-title"
		data-crash-screen
		class="fixed inset-0 z-[100] overflow-y-auto bg-plate-2 text-ink"
	>
		<div
			class="mx-auto flex min-h-full w-full max-w-2xl flex-col justify-center gap-6 px-5 py-10"
		>
			<div class="flex items-center gap-2 text-ink-2">
				<SegnoMark class="h-[22px] w-4" />
				<span class="wordmark text-[19px] leading-none">WebScore</span>
			</div>

			<div
				class="panel p-5 shadow-[0_24px_60px_-28px_rgb(22_24_29/0.35)] sm:p-7"
			>
				<p class="stamp text-rubric">Recovery</p>
				<h1 id="crash-title" class="display-title mt-1 text-3xl">
					Something went wrong
				</h1>
				<p class="mt-2 max-w-prose text-[13px] text-ink-2">
					The editor hit an unexpected error. Your score is still in memory, so
					you can download it as a draft and keep working. Reloading starts a
					clean session.
				</p>

				<div
					class="mt-4 rounded-md border border-rubric-ring bg-rubric-soft px-3 py-2"
				>
					<p class="select-text text-[13px] font-medium text-rubric-2">
						{{ error?.message ?? "Unknown error" }}
					</p>
				</div>

				<details class="mt-3 rounded-md border border-rule bg-paper">
					<summary
						class="cursor-pointer select-none px-3 py-2 text-[12px] font-medium text-ink-2"
					>
						Technical details
					</summary>
					<pre
						class="scrollbar-thin max-h-64 overflow-auto border-t border-rule px-3 py-2 font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-words text-ink-2"
						>{{ error?.detail ?? "No stack trace was captured." }}</pre>
				</details>

				<div class="mt-5 flex flex-wrap items-center gap-2">
					<button
						type="button"
						class="btn btn-ink btn-lg"
						:disabled="busy"
						@click="exportDraft"
					>
						<Download class="h-4 w-4" />
						Export draft
					</button>
					<button type="button" class="btn btn-lg" @click="reload">
						<RotateCcw class="h-4 w-4" />
						Reload
					</button>
					<button
						type="button"
						class="btn btn-quiet btn-lg"
						@click="copyDetails"
					>
						<Copy class="h-4 w-4" />
						Copy error details
					</button>
				</div>

				<p
					v-if="status"
					role="status"
					aria-live="polite"
					class="mt-3 text-[12px] text-ink-3"
				>
					{{ status }}
				</p>
			</div>

			<p class="text-[11px] text-ink-3">
				Error recorded
				<span class="numeral">{{ formatTime(error?.at) }}</span
				>. Nothing has been sent anywhere.
			</p>
		</div>
	</section>
</template>
