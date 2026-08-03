<script setup lang="ts">
import { player } from "@/core/playback";
import { Keyboard, X } from "lucide-vue-next";
import { onMounted, ref } from "vue";
import { Toaster } from "vue-sonner";
import UserProfile from "./components/auth/UserProfile.vue";
import ScoreCanvas from "./components/editor/ScoreCanvas.vue";
import Toolbar from "./components/editor/Toolbar.vue";
import { useEditorKeys } from "./composables/useEditorKeys";
import { useAuthStore } from "./stores/auth";
import { useScoreStore } from "./stores/score";

const authStore = useAuthStore();
const scoreStore = useScoreStore();
const showHelp = ref(false);

useEditorKeys();

onMounted(() => {
	void authStore.initAuth();
	// Warm the AudioContext inside the first user gesture. Autoplay policy can
	// otherwise leave it suspended, and a suspended context plays as silence.
	// Left attached: unlock() is a no-op once running, and re-resumes a context
	// the browser suspended later (e.g. after an output-device change).
	window.addEventListener("pointerdown", () => player.unlock(), {
		capture: true,
	});
	window.addEventListener("keydown", () => player.unlock(), { capture: true });
});

const SHORTCUTS = [
	["A–G", "Enter note (nearest octave); Shift adds to chord"],
	["0–9", "Fret number on guitar/bass tab (type fast for 10+)"],
	[
		"K S H O T M F C D",
		"Drums: kick, snare, hi-hat, open hat, toms, crash, ride",
	],
	["4 5 6 7", "Duration: eighth, quarter, half, whole (Shift+digit on tab)"],
	[".", "Dotted note"],
	["R", "Rest"],
	["← →", "Move cursor"],
	["↑ ↓", "Transpose semitone / cycle drum"],
	["Ctrl+↑ ↓", "Move note to another string (tab)"],
	["Del", "Delete note"],
	["Space", "Play / stop"],
	["Ctrl+Z / Y", "Undo / redo"],
	["Ctrl+S", "Save to cloud (requires sign-in)"],
];
</script>

<template>
  <div class="min-h-screen bg-gray-50">
    <Toaster position="top-center" richColors />

    <header class="border-b bg-white px-4 py-3 print:hidden">
      <div class="mx-auto flex max-w-7xl items-center justify-between">
        <div class="flex items-center gap-3">
          <h1 class="text-xl font-bold tracking-tight">WebScore</h1>
          <span class="text-sm text-gray-500">notation &amp; tab editor</span>
        </div>
        <div class="flex items-center gap-3">
          <button
            @click="showHelp = !showHelp"
            class="flex items-center gap-1.5 rounded border bg-white px-2.5 py-1.5 text-sm hover:bg-gray-50"
          >
            <Keyboard class="h-4 w-4" /> Shortcuts
          </button>
          <UserProfile />
        </div>
      </div>
    </header>

    <main class="mx-auto max-w-7xl space-y-4 p-4">
      <Toolbar />

      <div class="print-area">
        <div class="hidden text-center print:block">
          <h1 class="text-2xl font-bold">{{ scoreStore.score.title }}</h1>
          <p v-if="scoreStore.score.composer" class="text-sm">{{ scoreStore.score.composer }}</p>
        </div>
        <ScoreCanvas />
      </div>

      <p class="text-xs text-gray-400 print:hidden">
        Click a note to select it, then type. Letters A–G enter notes; on tab, digits enter frets.
      </p>
    </main>

    <!-- Shortcuts panel -->
    <aside
      v-if="showHelp"
      class="fixed right-4 top-16 z-50 w-80 rounded-lg border bg-white p-4 shadow-xl print:hidden"
    >
      <div class="mb-2 flex items-center justify-between">
        <h2 class="font-semibold">Keyboard shortcuts</h2>
        <button @click="showHelp = false" class="text-gray-400 hover:text-gray-700">
          <X class="h-4 w-4" />
        </button>
      </div>
      <dl class="space-y-1.5 text-sm">
        <div v-for="[keys, desc] in SHORTCUTS" :key="keys" class="flex gap-2">
          <dt class="w-28 shrink-0 font-mono text-xs text-blue-700">{{ keys }}</dt>
          <dd class="text-gray-600">{{ desc }}</dd>
        </div>
      </dl>
    </aside>
  </div>
</template>
