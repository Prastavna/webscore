<script setup lang="ts">
// The one question worth asking before the first note.
//
// A new score is written for one instrument — its clef, range and tuning decide
// where notes go and what they sound like — so the blank page is only truly
// blank if it already knows what the person plays. This asks once, remembers
// the answer in this browser, and never comes back. Every card has to be honest
// about what the editor does today: one or two staves, and transposing
// instruments written the way their players read them.
import { ref } from "vue";

import { useScoreActions } from "@/composables/useScoreActions";
import {
	DRUMS,
	INSTRUMENTS,
	type InstrumentDef,
	type InstrumentFamily,
} from "@/core/instruments";
import { midiToName } from "@/core/pitch";
import { buildTemplate, TEMPLATES } from "@/core/templates";
import { useScoreStore } from "@/stores/score";
import { useSettingsStore } from "@/stores/settings";
import { useUiStore } from "@/stores/ui";

import DialogShell from "../ui/DialogShell.vue";

const emit = defineEmits<{ close: [] }>();

const settings = useSettingsStore();
const store = useScoreStore();
const ui = useUiStore();
const actions = useScoreActions();

/** The short line under each name — what this instrument gets today. */
const BLURBS: Record<string, string> = {
	guitar: "Treble staff and tab, written an octave up",
	bass: "Bass staff and tab, written an octave up",
	bass5: "Bass staff and 5-string tab, written an octave up",
	ukulele: "Treble staff and tab",
	piano: "Grand staff — treble and bass",
	organ: "Grand staff — treble and bass",
	synth: "Treble staff",
	marimba: "Treble staff",
	voice: "Staff and lyrics",
	drums: `Percussion staff, ${DRUMS.length} voices`,
	violin: "Treble staff",
	viola: "Alto clef",
	cello: "Bass clef",
	doublebass: "Bass clef, written an octave up",
	flute: "Treble staff",
	clarinet: "Treble staff, written a major 2nd up",
	altsax: "Treble staff, written a major 6th up",
	tenorsax: "Treble staff, written a major 9th up",
	horn: "Treble staff, written a perfect 5th up",
	trumpet: "Treble staff, written a major 2nd up",
};

/** Family headings, in the order the rail's instrument list reads. */
const FAMILY_ORDER: InstrumentFamily[] = [
	"fretted",
	"keys",
	"percussion",
	"vocal",
	"strings",
	"winds",
	"brass",
];

const FAMILY_LABELS: Record<InstrumentFamily, string> = {
	fretted: "Fretted",
	keys: "Keys",
	percussion: "Percussion",
	vocal: "Vocal",
	strings: "Strings",
	winds: "Winds",
	brass: "Brass",
};

const CLEF_LABELS = {
	treble: "Treble clef",
	bass: "Bass clef",
	alto: "Alto clef",
	tenor: "Tenor clef",
	percussion: "Percussion clef",
} as const;

/** A true, current fact about the staff — no promises about what comes later. */
function hintFor(instr: InstrumentDef): string {
	const [low, high] = instr.range;
	const clef = instr.clefs.length > 1 ? "Grand staff" : CLEF_LABELS[instr.clef];
	const range =
		instr.playback === "drums"
			? `${DRUMS.length} drum voices`
			: `${midiToName(low)}–${midiToName(high)} sounding`;
	return `${clef} · ${range}`;
}

const families = FAMILY_ORDER.map((family) => ({
	label: FAMILY_LABELS[family],
	cards: INSTRUMENTS.filter((instr) => instr.family === family).map(
		(instr) => ({
			id: instr.id,
			name: instr.name,
			blurb: BLURBS[instr.id] ?? "",
			hint: hintFor(instr),
		}),
	),
})).filter((family) => family.cards.length > 0);

/** Four real starting points, so the first run is not only a clef question. */
const QUICK_TEMPLATE_IDS = [
	"piano-grand",
	"drum-groove",
	"lead-sheet",
	"quartet",
];
const quickTemplates = QUICK_TEMPLATE_IDS.map((id) =>
	TEMPLATES.find((template) => template.id === id),
).filter((template): template is (typeof TEMPLATES)[number] => !!template);

/** The fallback is already what the blank score is written for, so it starts selected. */
const selectedId = ref(settings.defaultInstrumentId);

/**
 * Keep the picker's keyboard to itself.
 *
 * The dialog sits outside `ui.overlay`, so without this the editor's global
 * shortcuts still hear every key: Space would start playback instead of
 * pressing the focused card, and a letter would write a note behind the modal.
 * Escape and Tab are left to DialogShell, which already owns closing and the
 * focus trap.
 */
function containKeys(event: KeyboardEvent) {
	if (event.key === "Escape" || event.key === "Tab") return;
	event.stopPropagation();
}

function choose(id: string) {
	const hadNotes = store.hasNotes;
	settings.setDefaultInstrument(id);
	const name = settings.defaultInstrument.name;
	// A score nobody has written in has nothing to lose by being rewritten, and
	// rewriting it is what makes the clef and range on screen match the answer.
	// If there is music already, only the default changes and the open score is
	// left alone.
	if (hadNotes) {
		ui.announce(`New scores start as ${name}. This score is unchanged.`);
	} else {
		store.newScore();
		ui.announce(`New score written for ${name}.`);
	}
	emit("close");
}

function skip() {
	settings.markInstrumentChosen();
	emit("close");
}

/**
 * Start on a real page instead of the instrument question.
 *
 * A template already names its own instruments, so the default instrument is
 * only marked as answered; it is not applied over the template's parts.
 */
function chooseTemplate(id: string) {
	const score = buildTemplate(id);
	if (!score) return;
	if (
		store.hasNotes &&
		!confirm(
			`Replace the current score with "${score.title}"? (Undo restores it.)`,
		)
	) {
		return;
	}
	settings.markInstrumentChosen();
	store.loadScore(score);
	ui.announce(`Started from "${score.title}".`);
	emit("close");
}

/** Start the tour after the first-run dialog has left the screen. */
function takeTour() {
	settings.markInstrumentChosen();
	emit("close");
	window.setTimeout(() => ui.openOverlay("tour"), 0);
}

/** Open the full band example, which shows parts, form and the mixer at once. */
function openSample() {
	settings.markInstrumentChosen();
	actions.loadExample("beggin-style");
	emit("close");
}
</script>

<template>
	<DialogShell
		title="What do you play?"
		subtitle="New scores start with this instrument's clef, range and tuning. Or skip the question and start from a template below."
		width="max-w-2xl"
		@keydown="containKeys"
		@close="skip"
	>
		<div class="space-y-4">
			<fieldset
				v-for="(family, familyIndex) in families"
				:key="family.label"
				class="min-w-0"
			>
				<legend class="stamp mb-1.5">{{ family.label }}</legend>
				<div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
					<button
						v-for="(card, index) in family.cards"
						:key="card.id"
						type="button"
						class="flex flex-col items-start rounded-[3px] border p-3 text-left transition-colors"
						:class="
							selectedId === card.id
								? 'border-ink bg-plate'
								: 'border-rule-2 bg-paper hover:border-ink-3 hover:bg-plate'
						"
						:aria-pressed="selectedId === card.id"
						:data-autofocus="
							familyIndex === 0 && index === 0 ? true : undefined
						"
						@click="selectedId = card.id"
					>
						<span class="font-medium">{{ card.name }}</span>
						<span class="mt-0.5 text-[11.5px] leading-snug text-ink-2">
							{{ card.blurb }}
						</span>
						<span class="stamp mt-1.5">{{ card.hint }}</span>
					</button>
				</div>
			</fieldset>

			<p class="text-[11.5px] leading-snug text-ink-3">
				Every instrument is still one click away in the rail — this only decides
				what a new score starts as.
			</p>

			<div class="border-t border-rule pt-4">
				<p class="stamp mb-1.5">Or start from a template</p>
				<div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
					<button
						v-for="template in quickTemplates"
						:key="template.id"
						type="button"
						class="flex flex-col items-start rounded-[3px] border border-rule-2 bg-paper p-3 text-left transition-colors hover:border-ink-3 hover:bg-plate"
						@click="chooseTemplate(template.id)"
					>
						<span class="font-medium">{{ template.name }}</span>
						<span class="mt-0.5 text-[11.5px] leading-snug text-ink-2">
							{{ template.description }}
						</span>
					</button>
				</div>
				<p class="mt-1.5 text-[10.5px] text-ink-3">
					The full shelf is under File → Start from a template, any time.
				</p>
			</div>

			<div class="border-t border-rule pt-4">
				<p class="stamp mb-1.5">New here?</p>
				<div class="flex flex-wrap gap-2">
					<button class="btn" @click="takeTour">Take the 60-second tour</button>
					<button class="btn" @click="openSample">
						Open the sample project
					</button>
				</div>
			</div>
		</div>

		<template #footer>
			<button class="btn btn-quiet" @click="skip">Skip for now</button>
			<button class="btn btn-ink" @click="choose(selectedId)">
				Use this instrument
			</button>
		</template>
	</DialogShell>
</template>
