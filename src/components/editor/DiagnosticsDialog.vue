<script setup lang="ts">
// The privacy panel for usage events and error details. Everything here is
// local unless the build names an endpoint and the person asks to send.

import { Copy, Download, Send, Trash2 } from "lucide-vue-next";
import { computed, onMounted, ref } from "vue";
import { toast } from "vue-sonner";

import { useDiagnosticsStore } from "@/stores/diagnostics";

import DialogShell from "../ui/DialogShell.vue";
import MidiHardwareCheck from "./MidiHardwareCheck.vue";

const emit = defineEmits<{ close: [] }>();
const diagnostics = useDiagnosticsStore();
const status = ref("");

const summary = computed(() => diagnostics.summary);
const eventRows = computed(() => summary.value.byName);
const activation = computed(() => {
	const names = new Set(diagnostics.events.map((event) => event.name));
	return [
		{ label: "Wrote a note", on: names.has("first_note") },
		{ label: "Heard it", on: names.has("score_played") },
		{
			label: "Saved it",
			on: names.has("score_saved") || names.has("cloud_saved"),
		},
		{
			label: "Sent it out",
			on:
				names.has("score_exported") ||
				names.has("score_printed") ||
				names.has("score_imported"),
		},
	];
});

function formatDate(iso: string | null): string {
	if (!iso) return "never";
	return new Date(iso).toLocaleString(undefined, {
		dateStyle: "medium",
		timeStyle: "short",
	});
}

function download(filename: string, text: string) {
	const blob = new Blob([text], { type: "application/json" });
	const url = URL.createObjectURL(blob);
	const link = document.createElement("a");
	link.href = url;
	link.download = filename;
	link.style.display = "none";
	document.body.append(link);
	link.click();
	link.remove();
	setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportBundle() {
	download(
		`webscore-diagnostics-${new Date().toISOString().slice(0, 10)}.json`,
		diagnostics.exportText(),
	);
	toast.success("Diagnostics exported");
}

async function copySummary() {
	const text = [
		`Usage events: ${summary.value.totalEvents}`,
		`Days: ${summary.value.days.length}`,
		`Errors: ${summary.value.errorCount}`,
		...eventRows.value.map((row) => `${row.name}: ${row.count}`),
	].join("\n");
	try {
		await navigator.clipboard.writeText(text);
		status.value = "Summary copied.";
		toast.success("Summary copied");
	} catch {
		status.value = "Could not copy — export the bundle instead.";
	}
}

async function send() {
	const ok = await diagnostics.sendNow();
	toast[ok ? "success" : "error"](
		ok ? "Diagnostics sent." : "Could not send. The local copy is unchanged.",
	);
}

function clear() {
	if (!confirm("Delete the local usage events and error log?")) return;
	diagnostics.clear();
	status.value = "Local diagnostics cleared.";
	toast.success("Diagnostics cleared");
}

onMounted(() => diagnostics.refresh());
</script>

<template>
	<DialogShell
		title="Privacy and diagnostics"
		subtitle="Usage events are off by default. Error details stay on this device unless you send them."
		width="max-w-xl"
		@close="emit('close')"
	>
		<div class="space-y-4">
			<label
				class="flex items-start gap-2 rounded-[3px] border border-rule bg-plate-2 p-3"
			>
				<input
					type="checkbox"
					class="mt-0.5"
					:checked="diagnostics.enabled"
					@change="
						diagnostics.setEnabled(($event.target as HTMLInputElement).checked)
					"
				/>
				<span class="min-w-0">
					<span class="block font-medium">Share anonymous usage events</span>
					<span class="mt-0.5 block text-[11.5px] leading-snug text-ink-3">
						Names like “score played” or “WAV exported”, with numbers and flags.
						No score, title, note, key, email or API key. Off until you tick
						this box.
					</span>
				</span>
			</label>

			<dl class="grid grid-cols-3 gap-2 text-center">
				<div class="panel p-2">
					<dt class="stamp">Events</dt>
					<dd class="numeral mt-0.5 text-lg">{{ summary.totalEvents }}</dd>
				</div>
				<div class="panel p-2">
					<dt class="stamp">Days</dt>
					<dd class="numeral mt-0.5 text-lg">{{ summary.days.length }}</dd>
				</div>
				<div class="panel p-2">
					<dt class="stamp">Errors</dt>
					<dd class="numeral mt-0.5 text-lg">{{ summary.errorCount }}</dd>
				</div>
			</dl>

			<section>
				<h3 class="stamp mb-1">Activation, at a glance</h3>
				<div class="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
					<div
						v-for="step in activation"
						:key="step.label"
						class="rounded-[3px] border px-2 py-1.5 text-center text-[11px]"
						:class="
							step.on
								? 'border-ink bg-ink text-paper'
								: 'border-rule bg-paper text-ink-3'
						"
					>
						{{ step.label }}
					</div>
				</div>
				<p class="mt-1 text-[10.5px] leading-snug text-ink-3">
					This is the local equivalent of a funnel. It is never uploaded unless
					sharing is on and the build names an endpoint.
				</p>
			</section>

			<MidiHardwareCheck />

			<section>
				<h3 class="stamp mb-1">Local usage summary</h3>
				<ul
					v-if="eventRows.length > 0"
					class="divide-y divide-rule rounded-[3px] border border-rule"
				>
					<li
						v-for="row in eventRows"
						:key="row.name"
						class="flex items-center justify-between px-3 py-1.5 text-[12px]"
					>
						<span class="font-mono text-[11.5px]">{{ row.name }}</span>
						<span class="numeral text-ink-3">{{ row.count }}</span>
					</li>
				</ul>
				<p v-else class="text-[11.5px] text-ink-3">
					No events recorded. Error details may still be listed below.
				</p>
				<p class="mt-1 text-[10.5px] text-ink-3">
					First {{ formatDate(summary.firstAt) }} · last
					{{ formatDate(summary.lastAt) }}
				</p>
			</section>

			<section>
				<h3 class="stamp mb-1">Recent errors</h3>
				<div v-if="diagnostics.errors.length > 0" class="space-y-1.5">
					<details
						v-for="(error, index) in diagnostics.errors.slice(-5).reverse()"
						:key="`${error.at}-${index}`"
						class="rounded-[3px] border border-rule bg-paper px-3 py-2"
					>
						<summary class="cursor-pointer text-[12px] font-medium">
							{{ error.message }}
						</summary>
						<p class="mt-1 text-[10.5px] text-ink-3">
							{{ formatDate(error.at) }} ·
							{{ error.context ?? "unknown context" }}
						</p>
						<pre
							v-if="error.detail"
							class="scrollbar-thin mt-1 max-h-40 overflow-auto font-mono text-[10.5px] whitespace-pre-wrap text-ink-2"
							>{{ error.detail }}</pre>
					</details>
				</div>
				<p v-else class="text-[11.5px] text-ink-3">No errors recorded.</p>
			</section>

			<p class="text-[11.5px] leading-snug text-ink-3">
				<span v-if="diagnostics.configured">
					This build names an endpoint. “Send now” posts the local bundle to
					<span class="font-mono">{{ diagnostics.endpoint }}</span> only while
					sharing is on.
				</span>
				<span v-else>
					No remote endpoint is configured in this build, so events and errors
					stay in this browser. Export the bundle to attach it to a bug report.
				</span>
			</p>

			<p v-if="status" class="text-[11.5px] text-ink-3" role="status">
				{{ status }}
			</p>
		</div>

		<template #footer>
			<button class="btn btn-lg" @click="exportBundle">
				<Download class="h-4 w-4" /> Export
			</button>
			<button class="btn btn-lg" @click="copySummary">
				<Copy class="h-4 w-4" /> Copy summary
			</button>
			<button
				v-if="diagnostics.configured"
				class="btn btn-lg"
				:disabled="!diagnostics.enabled || diagnostics.sending"
				@click="send"
			>
				<Send class="h-4 w-4" />
				{{ diagnostics.sending ? "Sending…" : "Send now" }}
			</button>
			<button class="btn btn-lg btn-danger" @click="clear">
				<Trash2 class="h-4 w-4" /> Clear
			</button>
			<button class="btn btn-ink btn-lg" @click="emit('close')">Done</button>
		</template>
	</DialogShell>
</template>
