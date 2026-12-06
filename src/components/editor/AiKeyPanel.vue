<script setup lang="ts">
// The bring-your-own-key control, shared by the compose, AI-transcribe and
// AI-arrange flows. Owns nothing but the draft fields — the key itself lives in
// `useAiKeyStore`, which is the only thing that touches browser storage.

import { Eye, EyeOff, KeyRound } from "lucide-vue-next";
import { computed, onMounted, ref } from "vue";
import { toast } from "vue-sonner";

import { ANTHROPIC_BASE_URL, useAiKeyStore } from "@/stores/ai-key";

const keyStore = useAiKeyStore();

const expanded = ref(false);
const showKey = ref(false);
const keyDraft = ref("");
const baseUrlDraft = ref("");
const sessionOnlyDraft = ref(false);

onMounted(() => {
	keyStore.initializeStore();
	keyDraft.value = keyStore.apiKey;
	baseUrlDraft.value = keyStore.baseUrl;
	sessionOnlyDraft.value = keyStore.sessionOnly;
	expanded.value = !keyStore.hasKey;
});

/** Name the storage the draft is about to use, not a fixed one. */
const storageLabel = computed(() =>
	sessionOnlyDraft.value
		? "this tab's sessionStorage, and cleared when the tab closes"
		: "this browser's localStorage",
);

function save() {
	// Apply the storage choice first so the key is written to the right place.
	keyStore.setSessionOnly(sessionOnlyDraft.value);
	keyStore.setKey(keyDraft.value);
	keyStore.setBaseUrl(baseUrlDraft.value);
	if (keyStore.hasKey) {
		expanded.value = false;
		toast.success(
			keyStore.sessionOnly
				? "Key saved for this tab only"
				: "Key saved in this browser",
		);
	}
}

function forget() {
	keyStore.forget();
	keyDraft.value = "";
	baseUrlDraft.value = "";
	expanded.value = true;
	toast.success("Key removed from this browser");
}
</script>

<template>
	<div class="rounded-[3px] border border-rule bg-plate-2 p-3">
		<div class="flex items-center justify-between gap-2">
			<span class="flex items-center gap-1.5 font-medium">
				<KeyRound class="h-3.5 w-3.5 text-ink-3" />
				{{ keyStore.hasKey ? "Your API key" : "Add your API key" }}
			</span>
			<button
				v-if="keyStore.hasKey && !expanded"
				class="btn btn-quiet h-6 px-1.5 text-[11.5px]"
				@click="expanded = true"
			>
				Change
			</button>
		</div>

		<p
			v-if="keyStore.hasKey && !expanded"
			class="mt-1 text-[11.5px] text-ink-3"
		>
			{{
				keyStore.sessionOnly
					? "Kept for this tab only, and cleared when it closes. Sending to"
					: "Stored in this browser only. Sending to"
			}}
			<span class="font-mono">{{ keyStore.effectiveBaseUrl }}</span
			>.
		</p>

		<div v-if="expanded" class="mt-2 space-y-2">
			<div class="flex gap-1.5">
				<input
					v-model="keyDraft"
					:type="showKey ? 'text' : 'password'"
					placeholder="sk-ant-…"
					aria-label="API key"
					autocomplete="off"
					spellcheck="false"
					class="field min-w-0 flex-1 font-mono"
				/>
				<button
					class="btn btn-icon"
					:aria-label="showKey ? 'Hide the key' : 'Show the key'"
					@click="showKey = !showKey"
				>
					<component :is="showKey ? EyeOff : Eye" class="h-4 w-4 text-ink-3" />
				</button>
			</div>

			<label class="block">
				<span class="field-label">Base URL — leave blank for Anthropic</span>
				<input
					v-model="baseUrlDraft"
					:placeholder="ANTHROPIC_BASE_URL"
					autocomplete="off"
					spellcheck="false"
					class="field w-full font-mono text-[11.5px]"
				/>
			</label>

			<label class="flex items-start gap-2">
				<input v-model="sessionOnlyDraft" type="checkbox" class="mt-1" />
				<span>
					<span class="font-medium">Keep the key only for this tab</span>
					<span class="mt-0.5 block text-[11.5px] text-ink-3">
						Cleared when the tab closes. Safer on a shared computer.
					</span>
				</span>
			</label>

			<p class="text-[11.5px] text-ink-3">
				The key is kept in {{ storageLabel }} and sent straight to the API — it
				never reaches a WebScore server. Anything else running on this page can
				read it, so use a key you can revoke.
			</p>

			<div class="flex gap-2">
				<button class="btn btn-ink" @click="save">Save key</button>
				<button v-if="keyStore.hasKey" class="btn" @click="forget">
					Forget key
				</button>
			</div>
		</div>
	</div>
</template>
