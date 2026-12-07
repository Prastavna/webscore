<script setup lang="ts">
import { AlertTriangle, Loader2, Sparkles, Upload } from "lucide-vue-next";
import { computed, ref } from "vue";
import { toast } from "vue-sonner";

import {
	type Analysis,
	type Grid,
	type PartSpec,
	analyze,
	arrange,
	beatOffsetFor,
} from "@/core/arrange";
import {
	ACCEPTED_AUDIO_TYPES,
	type DecodedAudio,
	decodeForTranscription,
	formatDuration,
} from "@/core/audio";
import { type DrumHit, detectDrums } from "@/core/drums";
import { INSTRUMENTS, getInstrument } from "@/core/instruments";
import type { Score } from "@/core/model";
import { partEvents } from "@/core/model";
import { KEY_SIGNATURES } from "@/core/pitch";
import {
	type RawNote,
	type Sensitivity,
	preloadModel,
	transcribe,
} from "@/core/transcribe";
import { type Arrangement, requestArrangement } from "@/lib/ai-arrange";
import {
	type Fidelity,
	aiTranscribe,
	barsForRecording,
	segmentCount,
} from "@/lib/ai-transcribe";
import { useAiKeyStore } from "@/stores/ai-key";
import { useScoreStore } from "@/stores/score";

import DialogShell from "../ui/DialogShell.vue";
import AiProviderPanel from "./AiProviderPanel.vue";

const emit = defineEmits<{ close: [] }>();
const store = useScoreStore();
const keyStore = useAiKeyStore();

type Stage = "pick" | "options" | "working" | "preview";

const stage = ref<Stage>("pick");
const dragging = ref(false);
const fileName = ref("");
const decoded = ref<DecodedAudio | null>(null);
const analysis = ref<Analysis | null>(null);
const arrangement = ref<Arrangement | null>(null);
const drumCount = ref(0);
const preview = ref<Score | null>(null);
const errorMessage = ref("");

/**
 * Detector output from the last run, so "Adjust settings" and re-transcribe
 * does not pay for Basic Pitch again — on a ten-minute file that pass takes
 * minutes, and only the sensitivity setting changes its result.
 */
const cachedNotes = ref<{ sensitivity: Sensitivity; notes: RawNote[] } | null>(
	null,
);
const cachedHits = ref<{ sensitivity: Sensitivity; hits: DrumHit[] } | null>(
	null,
);

/** How the accepted score lines up with the recording, for play-along. */
const syncInfo = ref<{ offsetSec: number; tempo: number } | null>(null);

const progressLabel = ref("");
const progressFraction = ref(0);

const AVAILABLE = INSTRUMENTS;

const isDrumKit = (id: string) => getInstrument(id).playback === "drums";

const selectedInstruments = ref<string[]>(["piano"]);
const sensitivity = ref<Sensitivity>("balanced");
const grid = ref<Grid>(16);
const tempoMode = ref<"auto" | "manual">("auto");
const manualTempo = ref(120);

/**
 * How much of the score the model is allowed to decide. `plan` is the original
 * behaviour — the model picks key, tempo, roles and octaves while `arrange()`
 * writes the notes literally. `notes` lets the model write the notation itself.
 * Both call the API from this page with the user's own key.
 */
type Arranger = "none" | "plan" | "notes";

const arranger = ref<Arranger>("plan");
const fidelity = ref<Fidelity>("cleaned");

/** `auto` follows the recording; a number caps it to that many 4/4 bars. */
const aiLength = ref<"auto" | number>("auto");

/** Set by whichever AI path ran, and shown on the preview. */
const aiSummary = ref("");
const aiWarnings = ref<string[]>([]);
const controller = ref<AbortController | null>(null);

const AI_BAR_COUNTS = [4, 8, 16, 24, 32, 48, 64, 96, 128];

/**
 * Rough bar count for the label, before the real tempo is known — detection has
 * not run yet at this point, so it assumes the tempo the analyser defaults to.
 */
const estimatedBars = computed(() =>
	decoded.value
		? barsForRecording(
				decoded.value.durationSec,
				tempoMode.value === "manual" ? manualTempo.value : 120,
			)
		: 0,
);

/** Requests the AI path will make for the estimated length. */
const estimatedSegments = computed(() =>
	aiLength.value === "auto"
		? segmentCount(estimatedBars.value)
		: segmentCount(aiLength.value),
);

const FIDELITIES: { value: Fidelity; label: string }[] = [
	{ value: "faithful", label: "Faithful — keep what was detected" },
	{ value: "cleaned", label: "Cleaned up — same music, readable notation" },
	{ value: "arranged", label: "Arranged — re-write it idiomatically" },
];

const GRIDS: { value: Grid; label: string }[] = [
	{ value: 8, label: "1/8 — simple, forgiving" },
	{ value: 16, label: "1/16 — balanced" },
	{ value: 32, label: "1/32 — detailed, noisier" },
];

const SENSITIVITIES: { value: Sensitivity; label: string }[] = [
	{ value: "conservative", label: "Conservative — fewer, surer notes" },
	{ value: "balanced", label: "Balanced" },
	{ value: "sensitive", label: "Sensitive — catches quiet notes" },
];

const canTranscribe = computed(
	() =>
		decoded.value !== null &&
		selectedInstruments.value.length > 0 &&
		(arranger.value !== "notes" || keyStore.isConfigured),
);

const previewParts = computed(() =>
	(preview.value?.parts ?? []).map((part) => ({
		name: part.name,
		noteCount: partEvents(part).filter((e) => !e.rest).length,
	})),
);

const previewKey = computed(
	() =>
		KEY_SIGNATURES.find((k) => k.fifths === preview.value?.keyFifths)?.name ??
		"C major",
);

function toggleInstrument(id: string) {
	const index = selectedInstruments.value.indexOf(id);
	if (index >= 0) selectedInstruments.value.splice(index, 1);
	else selectedInstruments.value.push(id);
}

async function onFiles(files: FileList | null) {
	const file = files?.[0];
	if (!file) return;
	errorMessage.value = "";
	fileName.value = file.name;
	progressLabel.value = "Reading audio…";
	stage.value = "working";
	cachedNotes.value = null;
	cachedHits.value = null;
	try {
		decoded.value = await decodeForTranscription(file);
		stage.value = "options";
		// Fetch the model chunk while the user picks instruments.
		preloadModel();
	} catch (err) {
		errorMessage.value =
			err instanceof Error
				? err.message
				: "Could not read that file. Try MP3, WAV, OGG or FLAC.";
		stage.value = "pick";
	}
}

function onDrop(event: DragEvent) {
	dragging.value = false;
	void onFiles(event.dataTransfer?.files ?? null);
}

async function run() {
	if (!decoded.value) return;
	errorMessage.value = "";
	aiSummary.value = "";
	aiWarnings.value = [];
	stage.value = "working";
	progressFraction.value = 0;

	const wantsPitched = selectedInstruments.value.some((id) => !isDrumKit(id));
	const wantsDrums = selectedInstruments.value.some(isDrumKit);

	try {
		// Skip the pitch model entirely for a drums-only score — it is the slow
		// half of the pipeline and none of its output would be used. Reuse the
		// previous run's detection when only the AI settings changed.
		let detected: RawNote[] = [];
		if (wantsPitched) {
			if (cachedNotes.value?.sensitivity === sensitivity.value) {
				detected = cachedNotes.value.notes;
			} else {
				progressLabel.value = "Loading the transcription model…";
				detected = await transcribe(decoded.value.mono, {
					sensitivity: sensitivity.value,
					onProgress: (fraction) => {
						progressLabel.value = "Listening for notes…";
						progressFraction.value = fraction;
					},
				});
				cachedNotes.value = { sensitivity: sensitivity.value, notes: detected };
			}
		}

		let hits: DrumHit[] = [];
		if (wantsDrums) {
			if (cachedHits.value?.sensitivity === sensitivity.value) {
				hits = cachedHits.value.hits;
			} else {
				progressLabel.value = "Listening for drum hits…";
				progressFraction.value = 0;
				// Synchronous and CPU-bound; yield first so the label paints.
				await new Promise((resolve) => setTimeout(resolve, 0));
				hits = detectDrums(decoded.value.mono, {
					sensitivity: sensitivity.value,
				});
				cachedHits.value = { sensitivity: sensitivity.value, hits };
			}
		}

		if (detected.length === 0 && hits.length === 0) {
			errorMessage.value = wantsPitched
				? "No notes were detected. Try a more sensitive setting, or a cleaner recording."
				: "No drum hits were detected. Try a more sensitive setting.";
			stage.value = "options";
			return;
		}

		const stats = analyze(detected, hits);
		analysis.value = stats;
		drumCount.value = hits.length;

		// The AI-notation path replaces `arrange()` rather than feeding it: the
		// model writes the notes, and `parseNotation` turns them into the score.
		if (arranger.value === "notes") {
			progressLabel.value = "Writing notation from what was detected…";
			progressFraction.value = 0;
			controller.value = new AbortController();
			{
				const tempo =
					tempoMode.value === "manual" ? manualTempo.value : stats.tempo;
				// The beat grid the prompt describes must be phased for the tempo
				// actually used — the detected offset only holds at the detected tempo.
				const beatOffsetSec =
					tempo === stats.tempo
						? stats.beatOffsetSec
						: beatOffsetFor(detected, tempo, hits);
				// Now that detection has run the tempo is real, so "auto" can size
				// the score to the recording rather than to a guess.
				const maxBars =
					aiLength.value === "auto"
						? barsForRecording(stats.durationSec, tempo)
						: aiLength.value;

				const written = await aiTranscribe({
					analysis: { ...stats, tempo, beatOffsetSec },
					notes: detected,
					drumHits: hits,
					instrumentIds: selectedInstruments.value,
					tempo,
					grid: grid.value,
					maxBars,
					fidelity: fidelity.value,
					filename: fileName.value,
					config: keyStore.config,
					onProgress: (done, total) => {
						progressLabel.value =
							total > 1
								? `Writing notation… ${done} of ${total} segments done`
								: "Writing notation from what was detected…";
						progressFraction.value = total > 1 ? done / total : 1;
					},
					signal: controller.value.signal,
				});
				preview.value = written.score;
				aiSummary.value = written.notes;
				aiWarnings.value = written.warnings;
				// The AI score starts at the first downbeat — bar 1 is beat 0.
				syncInfo.value = { offsetSec: beatOffsetSec, tempo };
				stage.value = "preview";
			}
			return;
		}

		let plan: Arrangement | null = null;
		if (arranger.value === "plan") {
			if (keyStore.isConfigured) {
				progressLabel.value = "Arranging for your instruments…";
				progressFraction.value = 1;
				plan = await requestArrangement({
					analysis: stats,
					notes: detected,
					instrumentIds: selectedInstruments.value,
					filename: fileName.value,
					config: keyStore.config,
				});
				if (!plan) {
					toast.info("AI arranger unavailable — used the built-in arranger.");
				}
			} else {
				// No key means no request at all, rather than a call that is
				// guaranteed to fail — say plainly which arranger ran instead.
				toast.info("AI provider not set up — used the built-in arranger.");
			}
		}
		arrangement.value = plan;
		aiSummary.value = plan?.notes ?? "";

		const tempo =
			tempoMode.value === "manual"
				? manualTempo.value
				: (plan?.tempo ?? stats.tempo);

		const specs: PartSpec[] =
			plan?.parts ??
			selectedInstruments.value.map((instrumentId) => ({ instrumentId }));

		const beatOffsetSec =
			tempo === stats.tempo
				? stats.beatOffsetSec
				: beatOffsetFor(detected, tempo, hits);
		const sync = { skippedSec: 0 };
		preview.value = arrange(
			detected,
			{
				parts: specs,
				drumHits: hits,
				tempo,
				timeSig: plan?.timeSig ?? { beats: 4, beatValue: 4 },
				keyFifths: plan?.keyFifths ?? stats.keyFifths,
				grid: grid.value,
				beatOffsetSec,
				title: plan?.title ?? fileName.value.replace(/\.[^.]+$/, ""),
			},
			sync,
		);
		// arrange() drops whole bars of leading silence, so tick 0 of the score
		// sits that far into the recording.
		syncInfo.value = { offsetSec: beatOffsetSec + sync.skippedSec, tempo };
		stage.value = "preview";
	} catch (err) {
		// Cancelling is a user action, not a failure to report back to them.
		if (!controller.value?.signal.aborted) {
			errorMessage.value =
				err instanceof Error ? err.message : "Transcription failed.";
		}
		stage.value = "options";
	} finally {
		controller.value = null;
	}
}

function accept() {
	if (!preview.value) return;
	// loadScore snapshots first, so this stays undoable.
	store.loadScore(preview.value);
	// Keep the recording behind the score so Play can run them together.
	if (decoded.value && syncInfo.value) {
		store.setSourceAudio({
			buffer: decoded.value.mono,
			offsetSec: syncInfo.value.offsetSec,
			tempo: syncInfo.value.tempo,
			name: fileName.value,
		});
	}
	toast.success(`Imported "${preview.value.title}"`);
	emit("close");
}

function back() {
	preview.value = null;
	stage.value = "options";
}
</script>

<template>
	<DialogShell
		title="Transcribe a recording"
		subtitle="The audio is analysed here in your browser and never uploaded."
		@close="emit('close')"
	>
		<p v-if="errorMessage" class="note-hint mb-3 px-3 py-2">
			{{ errorMessage }}
		</p>

		<!-- 1. Pick a file -->
		<div v-if="stage === 'pick'">
			<label
				class="flex cursor-pointer flex-col items-center gap-2 rounded-[3px] border-2 border-dashed px-6 py-12 text-center transition-colors"
				:class="
					dragging
						? 'border-rubric bg-rubric-soft'
						: 'border-rule-2 hover:bg-plate'
				"
				@dragover.prevent="dragging = true"
				@dragleave.prevent="dragging = false"
				@drop.prevent="onDrop"
			>
				<Upload class="h-6 w-6 text-ink-3" />
				<span class="font-medium">Drop an audio file, or click to browse</span>
				<span class="text-[11.5px] text-ink-3">
					MP3, WAV, OGG, M4A or FLAC · up to 10 minutes
				</span>
				<input
					type="file"
					data-autofocus
					class="sr-only"
					:accept="ACCEPTED_AUDIO_TYPES"
					@change="onFiles(($event.target as HTMLInputElement).files)"
				/>
			</label>
		</div>

		<!-- 2. Options -->
		<div v-else-if="stage === 'options' && decoded" class="space-y-4">
			<div class="panel bg-plate-2 p-3">
				<div class="mb-2 flex items-baseline justify-between gap-2">
					<span class="truncate font-medium">{{ fileName }}</span>
					<span class="numeral shrink-0 text-[11.5px] text-ink-3">
						{{ formatDuration(decoded.durationSec) }}
					</span>
				</div>
				<div class="flex h-12 items-center gap-px" aria-hidden="true">
					<div
						v-for="(peak, i) in decoded.peaks"
						:key="i"
						class="flex-1 rounded-[1px] bg-ink-3/60"
						:style="{ height: `${Math.max(2, peak * 100)}%` }"
					/>
				</div>
			</div>

			<div>
				<p class="field-label">Instruments in the score</p>
				<div class="flex flex-wrap gap-1.5">
					<button
						v-for="instrument in AVAILABLE"
						:key="instrument.id"
						class="chip"
						:aria-pressed="selectedInstruments.includes(instrument.id)"
						@click="toggleInstrument(instrument.id)"
					>
						{{ instrument.name }}
					</button>
				</div>
				<p class="mt-1.5 text-[11.5px] text-ink-3">
					Pitched material is split across these — melody goes to the highest
					instrument, the bass line to the lowest.
				</p>
				<p
					v-if="selectedInstruments.some(isDrumKit)"
					class="mt-1.5 text-[11.5px] text-ink-3"
				>
					Drums use a separate detector that sorts each hit into a kit voice by
					its timbre. It works best on drum-forward recordings; on a dense mix
					expect to correct some hits with ↑ / ↓ in the editor.
				</p>
			</div>

			<div class="grid gap-3 sm:grid-cols-2">
				<label class="block">
					<span class="field-label">Note detection</span>
					<select v-model="sensitivity" class="field w-full">
						<option v-for="s in SENSITIVITIES" :key="s.value" :value="s.value">
							{{ s.label }}
						</option>
					</select>
				</label>
				<label class="block">
					<span class="field-label">Rhythm grid</span>
					<select v-model="grid" class="field w-full">
						<option v-for="g in GRIDS" :key="g.value" :value="g.value">
							{{ g.label }}
						</option>
					</select>
				</label>
			</div>

			<fieldset>
				<legend class="field-label">Tempo</legend>
				<div class="flex items-center gap-3">
					<label class="flex items-center gap-1.5">
						<input v-model="tempoMode" type="radio" value="auto" /> Detect it
					</label>
					<label class="flex items-center gap-1.5">
						<input v-model="tempoMode" type="radio" value="manual" /> Set it
					</label>
					<input
						v-if="tempoMode === 'manual'"
						v-model.number="manualTempo"
						type="number"
						min="40"
						max="220"
						aria-label="Beats per minute"
						class="field numeral w-20"
					/>
					<span v-if="tempoMode === 'manual'" class="text-ink-3">BPM</span>
				</div>
			</fieldset>

			<fieldset class="panel space-y-2 bg-plate-2 p-3">
				<legend class="flex items-center gap-1.5 font-medium">
					<Sparkles class="h-3.5 w-3.5 text-ink-3" /> How much should AI do?
				</legend>

				<label class="flex items-start gap-2">
					<input v-model="arranger" type="radio" value="none" class="mt-1" />
					<span>
						<span class="font-medium">Built-in arranger only</span>
						<span class="mt-0.5 block text-[11.5px] text-ink-3">
							No AI, no key, nothing leaves the browser.
						</span>
					</span>
				</label>

				<label class="flex items-start gap-2">
					<input v-model="arranger" type="radio" value="plan" class="mt-1" />
					<span>
						<span class="font-medium">AI arranges</span>
						<span class="mt-0.5 block text-[11.5px] text-ink-3">
							The model picks the key, time signature, part roles and octaves;
							the notes stay exactly as detected. Needs your own API key — the
							analysis is sent straight from this page. Falls back to the
							built-in arranger if unavailable.
						</span>
					</span>
				</label>

				<label class="flex items-start gap-2">
					<input v-model="arranger" type="radio" value="notes" class="mt-1" />
					<span>
						<span class="font-medium">AI writes the notation</span>
						<span class="mt-0.5 block text-[11.5px] text-ink-3">
							The model reads the detected notes and re-writes them as clean
							notation, fixing the artefacts a detector leaves behind. Needs
							your own API key. The model never hears the audio — WebScore sends
							detector output, never the recording — so this is only as good as
							the detection above.
						</span>
					</span>
				</label>

				<div v-if="arranger === 'plan'" class="border-t border-rule pt-3">
					<AiProviderPanel />
				</div>

				<div
					v-if="arranger === 'notes'"
					class="space-y-3 border-t border-rule pt-3"
				>
					<AiProviderPanel />

					<div class="grid gap-3 sm:grid-cols-2">
						<label class="block">
							<span class="field-label">How much to write</span>
							<select v-model="fidelity" class="field w-full">
								<option v-for="f in FIDELITIES" :key="f.value" :value="f.value">
									{{ f.label }}
								</option>
							</select>
						</label>
						<label class="block">
							<span class="field-label">Length</span>
							<select v-model="aiLength" class="field w-full">
								<option value="auto">
									Whole recording<span v-if="estimatedBars">
										(~{{ estimatedBars }} bars)</span
									>
								</option>
								<option v-for="n in AI_BAR_COUNTS" :key="n" :value="n">
									First {{ n }} bars
								</option>
							</select>
						</label>
					</div>
					<p v-if="aiLength === 'auto'" class="text-[11.5px] text-ink-3">
						The score is sized to the audio once the tempo is detected, so it
						runs the full length of the file.
						<span v-if="estimatedSegments > 1">
							A recording this long is transcribed in
							{{ estimatedSegments }} segments, joined into one score.
						</span>
					</p>
					<p v-else class="text-[11.5px] text-ink-3">
						Only the opening of the recording is transcribed. Pick
						<em>Whole recording</em> to match the file's length.
						<span v-if="estimatedSegments > 1">
							This length takes {{ estimatedSegments }} requests.
						</span>
					</p>
				</div>
			</fieldset>
		</div>

		<!-- 3. Working -->
		<div v-else-if="stage === 'working'" class="py-12 text-center">
			<Loader2 class="mx-auto h-6 w-6 animate-spin text-ink-3" />
			<p class="mt-3 font-medium">{{ progressLabel }}</p>
			<div
				class="mx-auto mt-3 h-1.5 w-56 overflow-hidden rounded-full bg-rule"
				role="progressbar"
				:aria-valuenow="Math.round(progressFraction * 100)"
				aria-valuemin="0"
				aria-valuemax="100"
			>
				<div
					class="h-full rounded-full bg-saffron transition-[width] duration-200"
					:style="{ width: `${Math.round(progressFraction * 100)}%` }"
				/>
			</div>
			<p class="mt-3 text-[11.5px] text-ink-3">
				The first run downloads a ~1 MB model.
			</p>
		</div>

		<!-- 4. Preview -->
		<div v-else-if="stage === 'preview' && preview" class="space-y-4">
			<label class="block">
				<span class="field-label">Title</span>
				<input v-model="preview.title" data-autofocus class="field w-full" />
			</label>

			<dl class="grid grid-cols-3 gap-2">
				<div class="panel p-2">
					<dt class="stamp">Tempo</dt>
					<dd class="numeral mt-0.5 font-medium">{{ preview.tempo }} BPM</dd>
				</div>
				<div class="panel p-2">
					<dt class="stamp">Time</dt>
					<dd class="numeral mt-0.5 font-medium">
						{{ preview.timeSig.beats }}/{{ preview.timeSig.beatValue }}
					</dd>
				</div>
				<div class="panel p-2">
					<dt class="stamp">Key</dt>
					<dd class="mt-0.5 font-medium">{{ previewKey }}</dd>
				</div>
			</dl>

			<ul class="panel divide-y divide-rule">
				<li
					v-for="part in previewParts"
					:key="part.name"
					class="flex items-center justify-between px-3 py-1.5"
				>
					<span class="font-medium">{{ part.name }}</span>
					<span class="numeral text-ink-3">{{ part.noteCount }} notes</span>
				</li>
			</ul>

			<p v-if="aiSummary" class="note-hint flex gap-2 p-3 text-[11.5px]">
				<Sparkles class="mt-0.5 h-3.5 w-3.5 shrink-0" />
				<span>{{ aiSummary }}</span>
			</p>

			<div v-if="aiWarnings.length" class="note-warn p-3 text-[11.5px]">
				<p class="flex items-center gap-1.5 font-medium">
					<AlertTriangle class="h-3.5 w-3.5" /> Corrected while reading the
					notation
				</p>
				<ul class="mt-1.5 list-disc space-y-0.5 pl-4">
					<li v-for="warning in aiWarnings" :key="warning">{{ warning }}</li>
				</ul>
			</div>

			<p class="text-[11.5px] text-ink-3">
				{{ analysis?.noteCount }} notes<span v-if="drumCount">
					and {{ drumCount }} drum hits</span
				>
				detected. Using this score replaces the one in the editor; Ctrl+Z brings
				it back. The recording stays attached — the command
				<em>Play the recording under the score</em> runs them together.
			</p>
		</div>

		<template v-if="stage !== 'pick'" #footer>
			<button
				v-if="stage === 'working' && controller"
				class="btn btn-lg"
				@click="controller?.abort()"
			>
				Cancel
			</button>
			<template v-else-if="stage === 'options'">
				<button
					class="btn btn-lg btn-ink"
					:disabled="!canTranscribe"
					@click="run"
				>
					Transcribe
				</button>
			</template>
			<template v-else-if="stage === 'preview'">
				<button class="btn btn-lg" @click="back">Adjust settings</button>
				<button class="btn btn-lg btn-ink" @click="accept">
					Use this score
				</button>
			</template>
		</template>
	</DialogShell>
</template>
