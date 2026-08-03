<script setup lang="ts">
import { EXAMPLES } from "@/core/examples";
import { INSTRUMENTS } from "@/core/instruments";
import { DURATIONS } from "@/core/model";
import { exportMusicXml, importMusicXml } from "@/core/musicxml";
import { KEY_SIGNATURES } from "@/core/pitch";
import { useAuthStore } from "@/stores/auth";
import { useScoreStore } from "@/stores/score";
import {
	AudioLines,
	CloudUpload,
	Dot,
	Download,
	FilePlus,
	FolderOpen,
	Loader2,
	Music,
	Pause,
	Play,
	Plus,
	Printer,
	Redo2,
	Trash2,
	Undo2,
	Upload,
	Wand2,
} from "lucide-vue-next";
import { ref } from "vue";
import { toast } from "vue-sonner";
import AiComposeDialog from "./AiComposeDialog.vue";
import AudioImportDialog from "./AudioImportDialog.vue";
import ScoreLibrary from "./ScoreLibrary.vue";

const store = useScoreStore();
const auth = useAuthStore();
const fileInput = ref<HTMLInputElement>();
const addInstrumentId = ref("guitar");
const showLibrary = ref(false);
const showAudioImport = ref(false);
const showAiCompose = ref(false);

const TIME_SIGS = [
	{ label: "4/4", beats: 4, beatValue: 4 },
	{ label: "3/4", beats: 3, beatValue: 4 },
	{ label: "2/4", beats: 2, beatValue: 4 },
	{ label: "6/8", beats: 6, beatValue: 8 },
	{ label: "12/8", beats: 12, beatValue: 8 },
];

function onTimeSigChange(e: Event) {
	const value = (e.target as HTMLSelectElement).value;
	const ts = TIME_SIGS.find((t) => t.label === value);
	if (ts) store.setTimeSig(ts.beats, ts.beatValue);
}

function onKeyChange(e: Event) {
	store.setKeyFifths(Number((e.target as HTMLSelectElement).value));
}

function download(filename: string, content: string, type: string) {
	const blob = new Blob([content], { type });
	const url = URL.createObjectURL(blob);
	const a = document.createElement("a");
	a.href = url;
	a.download = filename;
	a.click();
	URL.revokeObjectURL(url);
}

function onExport() {
	const xml = exportMusicXml(store.score);
	const name = `${store.score.title.replace(/[^\w\- ]+/g, "") || "score"}.musicxml`;
	download(name, xml, "application/vnd.recordare.musicxml+xml");
	toast.success("MusicXML exported");
}

async function onImportFile(e: Event) {
	const input = e.target as HTMLInputElement;
	const file = input.files?.[0];
	input.value = "";
	if (!file) return;
	try {
		const xml = await file.text();
		store.loadScore(importMusicXml(xml));
		toast.success(`Imported "${store.score.title}"`);
	} catch (err) {
		toast.error(err instanceof Error ? err.message : "Import failed");
	}
}

function onPrint() {
	window.print();
}

function hasContent(): boolean {
	return store.score.parts.some((p) => p.events.length > 0);
}

function onLoadExample(e: Event) {
	const select = e.target as HTMLSelectElement;
	const example = EXAMPLES.find((x) => x.id === select.value);
	select.value = "";
	if (!example) return;
	if (
		hasContent() &&
		!confirm(
			`Replace the current score with "${example.name}"? (Undo restores it.)`,
		)
	) {
		return;
	}
	store.loadScore(example.build());
	toast.success(`Loaded "${store.score.title}"`);
}

function onNewScore() {
	if (
		hasContent() &&
		!confirm(
			"Start a new score? The current one will be replaced. (Undo restores it.)",
		)
	) {
		return;
	}
	store.newScore();
}

function onOpenLibrary() {
	if (!auth.user) {
		toast.error("Sign in with Google to access your saved scores");
		return;
	}
	showLibrary.value = true;
}

function onAddPart() {
	store.addPart(addInstrumentId.value);
}

function onRemovePart(index: number) {
	if (store.score.parts.length <= 1) {
		toast.error("A score needs at least one instrument");
		return;
	}
	if (confirm(`Remove "${store.score.parts[index].name}"?`)) {
		store.removePart(index);
	}
}
</script>

<template>
  <div class="toolbar space-y-3 print:hidden">
    <!-- Score metadata -->
    <div class="flex flex-wrap items-center gap-3">
      <input
        v-model="store.score.title"
        class="rounded border px-3 py-1.5 text-lg font-semibold"
        placeholder="Title"
      />
      <input
        v-model="store.score.composer"
        class="rounded border px-3 py-1.5 text-sm"
        placeholder="Composer"
      />
      <label class="flex items-center gap-1 text-sm text-gray-600">
        ♩=
        <input
          type="number"
          :value="store.score.tempo"
          @change="store.setTempo(Number(($event.target as HTMLInputElement).value))"
          class="w-16 rounded border px-2 py-1.5"
          min="20"
          max="400"
        />
      </label>
      <select
        :value="`${store.score.timeSig.beats}/${store.score.timeSig.beatValue}`"
        @change="onTimeSigChange"
        class="rounded border px-2 py-1.5 text-sm"
      >
        <option v-for="ts in TIME_SIGS" :key="ts.label" :value="ts.label">{{ ts.label }}</option>
      </select>
      <select
        :value="store.score.keyFifths"
        @change="onKeyChange"
        class="rounded border px-2 py-1.5 text-sm"
      >
        <option v-for="k in KEY_SIGNATURES" :key="k.fifths" :value="k.fifths">{{ k.name }}</option>
      </select>
    </div>

    <!-- Editing controls -->
    <div class="flex flex-wrap items-center gap-2">
      <button
        @click="store.togglePlay()"
        class="flex items-center gap-1.5 rounded bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-700"
        title="Play / Stop (Space)"
      >
        <component :is="store.isPlaying ? Pause : Play" class="h-4 w-4" />
        {{ store.isPlaying ? 'Stop' : 'Play' }}
      </button>
      <button
        v-if="store.sourceAudio"
        @click="store.playAlong = !store.playAlong"
        :class="[
          'flex items-center gap-1.5 rounded border px-2.5 py-1.5 text-sm',
          store.playAlong
            ? 'border-emerald-600 bg-emerald-50 text-emerald-700'
            : 'bg-white text-gray-500 hover:bg-gray-50',
        ]"
        :title="store.playAlong
          ? `Playing “${store.sourceAudio.name}” under the score — click to mute it`
          : `Muted — click to play “${store.sourceAudio.name}” under the score`"
      >
        <AudioLines class="h-4 w-4" />
        Recording {{ store.playAlong ? 'on' : 'off' }}
      </button>

      <span class="mx-1 h-6 w-px bg-gray-300"></span>

      <button
        v-for="d in DURATIONS"
        :key="d.value"
        @click="store.setDuration(d.value)"
        :class="[
          'min-w-9 rounded border px-2 py-1 text-lg leading-6',
          store.selectedDuration === d.value
            ? 'border-blue-600 bg-blue-600 text-white'
            : 'bg-white hover:bg-gray-50',
        ]"
        :title="`Duration (${d.keyHint})`"
      >
        {{ d.label }}
      </button>
      <button
        @click="store.toggleDot()"
        :class="[
          'rounded border p-1.5',
          store.dotted ? 'border-blue-600 bg-blue-600 text-white' : 'bg-white hover:bg-gray-50',
        ]"
        title="Dotted (.)"
      >
        <Dot class="h-5 w-5" />
      </button>
      <button
        @click="store.insertRest()"
        class="rounded border bg-white px-2.5 py-1 text-lg leading-6 hover:bg-gray-50"
        title="Rest (R)"
      >
        𝄽
      </button>
      <button
        @click="store.deleteAtCursor()"
        class="rounded border bg-white p-1.5 hover:bg-gray-50"
        title="Delete (Del)"
      >
        <Trash2 class="h-5 w-5" />
      </button>

      <span class="mx-1 h-6 w-px bg-gray-300"></span>

      <button @click="store.undo()" class="rounded border bg-white p-1.5 hover:bg-gray-50" title="Undo (Ctrl+Z)">
        <Undo2 class="h-5 w-5" />
      </button>
      <button @click="store.redo()" class="rounded border bg-white p-1.5 hover:bg-gray-50" title="Redo (Ctrl+Y)">
        <Redo2 class="h-5 w-5" />
      </button>

      <span class="mx-1 h-6 w-px bg-gray-300"></span>

      <button
        @click="onNewScore"
        class="flex items-center gap-1.5 rounded border bg-white px-2.5 py-1.5 text-sm hover:bg-gray-50"
        title="New score"
      >
        <FilePlus class="h-4 w-4" /> New
      </button>
      <button
        @click="store.saveToCloud()"
        :disabled="store.saving"
        class="flex items-center gap-1.5 rounded border bg-white px-2.5 py-1.5 text-sm hover:bg-gray-50 disabled:opacity-50"
        :title="auth.user ? 'Save to cloud (Ctrl+S)' : 'Sign in to save to the cloud'"
      >
        <component :is="store.saving ? Loader2 : CloudUpload" :class="['h-4 w-4', store.saving && 'animate-spin']" />
        Save
      </button>
      <button
        @click="onOpenLibrary"
        class="flex items-center gap-1.5 rounded border bg-white px-2.5 py-1.5 text-sm hover:bg-gray-50"
        title="Open a saved score"
      >
        <FolderOpen class="h-4 w-4" /> My scores
      </button>

      <span class="mx-1 h-6 w-px bg-gray-300"></span>

      <button
        @click="showAiCompose = true"
        class="flex items-center gap-1.5 rounded border bg-white px-2.5 py-1.5 text-sm hover:bg-gray-50"
        title="Write a score from a description, using your own API key"
      >
        <Wand2 class="h-4 w-4" /> Compose with AI
      </button>
      <button
        @click="showAudioImport = true"
        class="flex items-center gap-1.5 rounded border bg-white px-2.5 py-1.5 text-sm hover:bg-gray-50"
        title="Transcribe an audio file into notation"
      >
        <AudioLines class="h-4 w-4" /> Transcribe audio
      </button>
      <button @click="fileInput?.click()" class="flex items-center gap-1.5 rounded border bg-white px-2.5 py-1.5 text-sm hover:bg-gray-50">
        <Upload class="h-4 w-4" /> Import
      </button>
      <input ref="fileInput" type="file" accept=".musicxml,.xml" class="hidden" @change="onImportFile" />
      <button @click="onExport" class="flex items-center gap-1.5 rounded border bg-white px-2.5 py-1.5 text-sm hover:bg-gray-50">
        <Download class="h-4 w-4" /> MusicXML
      </button>
      <button @click="onPrint" class="flex items-center gap-1.5 rounded border bg-white px-2.5 py-1.5 text-sm hover:bg-gray-50">
        <Printer class="h-4 w-4" /> Print / PDF
      </button>

      <span class="mx-1 h-6 w-px bg-gray-300"></span>

      <select value="" @change="onLoadExample" class="rounded border bg-white px-2 py-1.5 text-sm" title="Load an example score">
        <option value="" disabled>Examples…</option>
        <option v-for="x in EXAMPLES" :key="x.id" :value="x.id">{{ x.name }}</option>
      </select>
    </div>

    <!-- Parts -->
    <div class="flex flex-wrap items-center gap-2">
      <Music class="h-4 w-4 text-gray-500" />
      <button
        v-for="(part, i) in store.score.parts"
        :key="part.id"
        @click="store.setCursor(i, Math.min(store.cursor.eventIndex, part.events.length))"
        :class="[
          'group flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm',
          i === store.cursor.partIndex
            ? 'border-blue-600 bg-blue-50 text-blue-700'
            : 'bg-white hover:bg-gray-50',
        ]"
      >
        {{ part.name }}
        <span
          v-if="store.score.parts.length > 1"
          @click.stop="onRemovePart(i)"
          class="hidden text-gray-400 hover:text-red-600 group-hover:inline"
          title="Remove part"
        >×</span>
      </button>
      <select v-model="addInstrumentId" class="rounded border px-2 py-1 text-sm">
        <option v-for="instr in INSTRUMENTS" :key="instr.id" :value="instr.id">{{ instr.name }}</option>
      </select>
      <button
        @click="onAddPart"
        class="flex items-center gap-1 rounded border bg-white px-2 py-1 text-sm hover:bg-gray-50"
      >
        <Plus class="h-4 w-4" /> Add instrument
      </button>
    </div>

    <ScoreLibrary v-if="showLibrary" @close="showLibrary = false" />
    <AudioImportDialog v-if="showAudioImport" @close="showAudioImport = false" />
    <AiComposeDialog v-if="showAiCompose" @close="showAiCompose = false" />
  </div>
</template>
