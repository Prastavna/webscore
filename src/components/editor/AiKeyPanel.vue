<script setup lang="ts">
// The bring-your-own-key control, shared by the compose and AI-transcribe
// flows. Owns nothing but the draft fields — the key itself lives in
// `useAiKeyStore`, which is the only thing that touches localStorage.

import { ANTHROPIC_BASE_URL, useAiKeyStore } from "@/stores/ai-key";
import { Eye, EyeOff, KeyRound } from "lucide-vue-next";
import { onMounted, ref } from "vue";
import { toast } from "vue-sonner";

const keyStore = useAiKeyStore();

const expanded = ref(false);
const showKey = ref(false);
const keyDraft = ref("");
const baseUrlDraft = ref("");

onMounted(() => {
	keyStore.initializeStore();
	keyDraft.value = keyStore.apiKey;
	baseUrlDraft.value = keyStore.baseUrl;
	expanded.value = !keyStore.hasKey;
});

function save() {
	keyStore.setKey(keyDraft.value);
	keyStore.setBaseUrl(baseUrlDraft.value);
	if (keyStore.hasKey) {
		expanded.value = false;
		toast.success("Key saved in this browser");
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
  <div class="rounded border bg-gray-50 p-3">
    <div class="flex items-center justify-between gap-2">
      <span class="flex items-center gap-1.5 text-sm font-medium">
        <KeyRound class="h-3.5 w-3.5" />
        {{ keyStore.hasKey ? 'Your API key' : 'Add your API key' }}
      </span>
      <button
        v-if="keyStore.hasKey && !expanded"
        @click="expanded = true"
        class="text-xs text-blue-600 hover:underline"
      >
        Change
      </button>
    </div>

    <p v-if="keyStore.hasKey && !expanded" class="mt-1 text-xs text-gray-500">
      Stored in this browser only. Sending to
      <span class="font-mono">{{ keyStore.effectiveBaseUrl }}</span>.
    </p>

    <div v-if="expanded" class="mt-2 space-y-2">
      <div class="flex gap-2">
        <input
          :type="showKey ? 'text' : 'password'"
          v-model="keyDraft"
          placeholder="sk-ant-…"
          autocomplete="off"
          spellcheck="false"
          class="min-w-0 flex-1 rounded border px-2 py-1.5 font-mono text-sm"
        />
        <button
          @click="showKey = !showKey"
          class="rounded border bg-white px-2 hover:bg-gray-50"
          :title="showKey ? 'Hide key' : 'Show key'"
        >
          <component :is="showKey ? EyeOff : Eye" class="h-4 w-4 text-gray-500" />
        </button>
      </div>

      <label class="block">
        <span class="text-xs text-gray-600">Base URL — leave blank for Anthropic</span>
        <input
          v-model="baseUrlDraft"
          :placeholder="ANTHROPIC_BASE_URL"
          autocomplete="off"
          spellcheck="false"
          class="mt-1 w-full rounded border px-2 py-1.5 font-mono text-xs"
        />
      </label>

      <p class="text-xs text-gray-500">
        The key is kept in this browser's localStorage and sent straight to the
        API — it never reaches a WebScore server. Anything else running on this
        page can read localStorage, so use a key you can revoke.
      </p>

      <div class="flex gap-2">
        <button
          @click="save"
          class="rounded bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700"
        >
          Save key
        </button>
        <button
          v-if="keyStore.hasKey"
          @click="forget"
          class="rounded border bg-white px-3 py-1.5 text-sm hover:bg-gray-50"
        >
          Forget key
        </button>
      </div>
    </div>
  </div>
</template>
