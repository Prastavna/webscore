<script setup lang="ts">
// The bring-your-own-key control, shared by the compose, AI-transcribe,
// AI-arrange and selection flows. Owns nothing but the draft fields — the
// provider, model, endpoint and key live in `useAiKeyStore`, which is the only
// thing that touches browser storage.

import { Eye, EyeOff, KeyRound } from "lucide-vue-next";
import { computed, onMounted, ref } from "vue";
import { toast } from "vue-sonner";

import { PRESETS, resolvePreset } from "@/lib/ai-provider";
import { useAiKeyStore } from "@/stores/ai-key";

const keyStore = useAiKeyStore();

const expanded = ref(false);
const showKey = ref(false);
const presetIdDraft = ref(PRESETS[0].id);
const modelDraft = ref("");
const keyDraft = ref("");
const baseUrlDraft = ref("");
const sessionOnlyDraft = ref(false);

onMounted(() => {
	keyStore.initializeStore();
	presetIdDraft.value = keyStore.presetId;
	modelDraft.value = keyStore.model;
	keyDraft.value = keyStore.apiKey;
	baseUrlDraft.value = keyStore.baseUrl;
	sessionOnlyDraft.value = keyStore.sessionOnly;
	expanded.value = !keyStore.isConfigured;
});

const draftPreset = computed(() => resolvePreset(presetIdDraft.value));

/** Name the storage the draft is about to use, not a fixed one. */
const storageLabel = computed(() =>
	sessionOnlyDraft.value
		? "this tab's sessionStorage, and cleared when the tab closes"
		: "this browser's localStorage",
);

/**
 * A key issued for one service must never be sent to another. Switching
 * provider therefore starts the drafts from a clean slate.
 */
function choosePreset(event: Event) {
	presetIdDraft.value = (event.target as HTMLSelectElement).value;
	modelDraft.value = "";
	keyDraft.value = "";
	baseUrlDraft.value = "";
}

function save() {
	keyStore.saveProvider({
		presetId: presetIdDraft.value,
		model: modelDraft.value,
		apiKey: keyDraft.value,
		baseUrl: baseUrlDraft.value,
		sessionOnly: sessionOnlyDraft.value,
	});
	if (keyStore.isConfigured) {
		expanded.value = false;
		toast.success(
			keyStore.sessionOnly
				? "AI provider saved for this tab only"
				: "AI provider saved in this browser",
		);
	} else {
		expanded.value = true;
		toast.info("Saved — add the missing details to use AI.");
	}
}

function forget() {
	keyStore.forget();
	keyDraft.value = "";
	expanded.value = true;
	toast.success("Key removed from this browser");
}
</script>

<template>
	<div class="rounded-[3px] border border-rule bg-plate-2 p-3">
		<div class="flex items-center justify-between gap-2">
			<span class="flex items-center gap-1.5 font-medium">
				<KeyRound class="h-3.5 w-3.5 text-ink-3" />
				{{ keyStore.isConfigured ? "AI provider" : "Add an AI provider" }}
			</span>
			<button
				v-if="keyStore.isConfigured && !expanded"
				class="btn btn-quiet h-6 px-1.5 text-[11.5px]"
				@click="expanded = true"
			>
				Change
			</button>
		</div>

		<template v-if="keyStore.isConfigured && !expanded">
			<p class="mt-1 text-[11.5px] text-ink-3">
				{{ keyStore.preset.label }} · {{ keyStore.effectiveModel }}
			</p>
			<p class="mt-0.5 text-[11.5px] text-ink-3">
				{{
					keyStore.sessionOnly
						? "Kept for this tab only, and cleared when it closes. Sending to"
						: "Stored in this browser only. Sending to"
				}}
				<span class="font-mono">{{ keyStore.effectiveBaseUrl }}</span
				>.
			</p>
		</template>

		<div v-if="expanded" class="mt-2 space-y-2">
			<label class="block">
				<span class="field-label">Provider</span>
				<select
					:value="presetIdDraft"
					class="field w-full"
					@change="choosePreset"
				>
					<option v-for="preset in PRESETS" :key="preset.id" :value="preset.id">
						{{ preset.label }}
					</option>
				</select>
			</label>

			<label class="block">
				<span class="field-label">Model</span>
				<input
					v-model="modelDraft"
					:placeholder="draftPreset.defaultModel || 'Model name'"
					aria-label="Model"
					autocomplete="off"
					spellcheck="false"
					class="field w-full font-mono text-[11.5px]"
				/>
			</label>

			<div
				v-if="draftPreset.suggestedModels.length"
				class="flex flex-wrap gap-1.5"
			>
				<button
					v-for="id in draftPreset.suggestedModels"
					:key="id"
					type="button"
					class="chip text-[11px]"
					@click="modelDraft = id"
				>
					{{ id }}
				</button>
			</div>

			<div class="flex gap-1.5">
				<input
					v-model="keyDraft"
					:type="showKey ? 'text' : 'password'"
					:placeholder="
						draftPreset.requiresKey ? 'API key' : 'Not needed for this server'
					"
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
				<span class="field-label">
					Base URL — leave blank for {{ draftPreset.label }}
				</span>
				<input
					v-model="baseUrlDraft"
					:placeholder="draftPreset.baseUrl || 'https://…'"
					autocomplete="off"
					spellcheck="false"
					class="field w-full font-mono text-[11.5px]"
				/>
			</label>

			<p v-if="draftPreset.note" class="text-[11.5px] leading-snug text-ink-3">
				{{ draftPreset.note }}
				<a
					v-if="draftPreset.apiKeyUrl"
					class="underline"
					:href="draftPreset.apiKeyUrl"
					target="_blank"
					rel="noreferrer"
					>Get a key</a
				>
			</p>
			<a
				v-else-if="draftPreset.apiKeyUrl"
				class="inline-block text-[11.5px] text-ink-3 underline"
				:href="draftPreset.apiKeyUrl"
				target="_blank"
				rel="noreferrer"
				>Get a key</a
			>

			<label class="flex items-start gap-2">
				<input v-model="sessionOnlyDraft" type="checkbox" class="mt-1" />
				<span>
					<span class="font-medium">Keep this only for this tab</span>
					<span class="mt-0.5 block text-[11.5px] text-ink-3">
						Cleared when the tab closes. Safer on a shared computer.
					</span>
				</span>
			</label>

			<p class="text-[11.5px] text-ink-3">
				The provider, model, endpoint and key are kept in {{ storageLabel }}.
				Requests go straight from this page to the provider — they never reach a
				WebScore server. Anything else running on this page can read the key, so
				use one you can revoke.
			</p>

			<div class="flex gap-2">
				<button class="btn btn-ink" @click="save">Save</button>
				<button v-if="keyStore.hasKey" class="btn" @click="forget">
					Forget key
				</button>
			</div>
		</div>
	</div>
</template>
