<script setup lang="ts">
// A save lost the version race. Show both copies and let the person choose;
// never overwrite one side by default.

import { AlertTriangle, Cloud, Copy, Save } from "lucide-vue-next";

import { conflictMessage } from "@/core/cloud-sync";
import { useScoreStore } from "@/stores/score";

import DialogShell from "../ui/DialogShell.vue";

const emit = defineEmits<{ close: [] }>();
const store = useScoreStore();

function formatDate(iso: string): string {
	return new Date(iso).toLocaleString(undefined, {
		dateStyle: "medium",
		timeStyle: "short",
	});
}

async function overwrite() {
	await store.overwriteCloudCopy();
	if (!store.cloudConflict) emit("close");
}

async function openCloud() {
	await store.openCloudConflict();
	if (!store.cloudConflict) emit("close");
}

async function saveCopy() {
	await store.saveCloudConflictAsCopy();
	if (!store.cloudConflict) emit("close");
}

function cancel() {
	store.dismissCloudConflict();
	emit("close");
}
</script>

<template>
	<DialogShell
		v-if="store.cloudConflict"
		title="This score changed in the cloud"
		subtitle="Choose which copy to keep. The device copy is still safe."
		width="max-w-lg"
		@close="cancel"
	>
		<div class="note-warn flex gap-2 p-3 text-[12px]">
			<AlertTriangle class="mt-0.5 h-4 w-4 shrink-0" />
			<p>
				{{ conflictMessage(store.cloudConflict) }}
			</p>
		</div>

		<dl class="mt-3 grid grid-cols-2 gap-2 text-[11.5px]">
			<div class="panel p-2">
				<dt class="stamp">This device</dt>
				<dd class="mt-0.5 font-medium">
					Version {{ store.cloudConflict.expectedVersion }}
				</dd>
				<dd class="text-ink-3">The copy in the editor</dd>
			</div>
			<div class="panel p-2">
				<dt class="stamp">Cloud</dt>
				<dd class="mt-0.5 font-medium">
					Version {{ store.cloudConflict.serverVersion }}
				</dd>
				<dd class="text-ink-3">
					Updated {{ formatDate(store.cloudConflict.serverUpdatedAt) }}
				</dd>
			</div>
		</dl>

		<p class="mt-3 text-[11.5px] leading-snug text-ink-3">
			Overwriting replaces the cloud copy with the version in this editor.
			Opening the cloud copy replaces the editor and stays undoable. Saving a
			new copy keeps both rows, with the device version as a separate score.
		</p>

		<template #footer>
			<button class="btn btn-lg" :disabled="store.saving" @click="cancel">
				Cancel
			</button>
			<button class="btn btn-lg" :disabled="store.saving" @click="openCloud">
				<Cloud class="h-4 w-4" /> Open the cloud copy
			</button>
			<button class="btn btn-lg" :disabled="store.saving" @click="saveCopy">
				<Copy class="h-4 w-4" /> Save mine as a copy
			</button>
			<button
				class="btn btn-lg btn-danger"
				:disabled="store.saving"
				@click="overwrite"
			>
				<Save class="h-4 w-4" /> Overwrite the cloud copy
			</button>
		</template>
	</DialogShell>
</template>
