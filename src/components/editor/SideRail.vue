<script setup lang="ts">
// The rail holds the things you set and leave set: which part you are editing,
// what the score is in, and what the next note will be. Everything transient
// or occasional lives on the keyboard and in the command palette instead, which
// is what keeps this to three short sections.
import {
	ChevronDown,
	ChevronUp,
	Circle,
	Copy,
	Gauge,
	Minus,
	Piano,
	Play,
	Plus,
	RefreshCw,
	Repeat2,
	Timer,
	Trash2,
	Volume2,
	VolumeX,
	Wand2,
	X,
} from "lucide-vue-next";
import { computed, nextTick, onUnmounted, ref, watch } from "vue";

import {
	ARTICULATION_NAMES,
	DURATION_NAMES,
	TIME_SIGS,
} from "@/composables/useCommands";
import { useScoreActions } from "@/composables/useScoreActions";
import type { Grid } from "@/core/arrange";
import { chordForDisplay, transposeChord } from "@/core/chord-symbol";
import { nameChord } from "@/core/chords";
import {
	DRUMS,
	INSTRUMENTS,
	defaultTuning,
	getInstrument,
	tuningFor,
	writtenTransposeFor,
} from "@/core/instruments";
import { getKit, kitsFor, voiceFor } from "@/core/kits";
import {
	PPQ,
	staffVoices,
	type Articulation,
	type DrumKey,
	type Duration,
	type Dynamic,
	type Part,
	type Staff,
} from "@/core/model";
import {
	KEY_SIGNATURES,
	describeWrittenOffset,
	midiFromName,
	midiToName,
	writtenKeyFifths,
} from "@/core/pitch";
import { formatSpeed, loopLabel } from "@/core/practice";
import { DYNAMICS } from "@/core/sequence";
import { type KitStatus, soundbank } from "@/core/soundbank";
import {
	CC_ACTIONS,
	type CcAction,
	type GridSetting,
	useMidiStore,
} from "@/stores/midi";
import { usePracticeStore } from "@/stores/practice";
import { useScoreStore, type MeasureFlag } from "@/stores/score";
import { useSettingsStore } from "@/stores/settings";
import { useUiStore } from "@/stores/ui";

const store = useScoreStore();
const ui = useUiStore();
const midi = useMidiStore();
const settings = useSettingsStore();
const practice = usePracticeStore();
const actions = useScoreActions();

/** Notes under the fingers right now, named the way the status bar names them. */
const heldNames = computed(() =>
	[...midi.heldPitches]
		.sort((a, b) => a - b)
		.map(midiToName)
		.join(" "),
);

/** The harmony those notes spell, when they spell one. */
const chordName = computed(() =>
	nameChord(midi.heldPitches, store.score.keyFifths),
);

/** "+1 oct" and the like; blank at pitch, where there is nothing to say. */
const octaveLabel = computed(() =>
	midi.octaveShift === 0
		? "at pitch"
		: `${midi.octaveShift > 0 ? "+" : "−"}${Math.abs(midi.octaveShift)} oct`,
);

/** A `<select>` hands back strings; only "auto" stays one. */
function gridSetting(value: string): GridSetting {
	return value === "auto" ? "auto" : (Number(value) as Grid);
}

/** Opens on the instrument this person plays, not on whatever is first. */
const addInstrumentId = ref(settings.defaultInstrumentId);

/** Every kit the selected part could be played with. */
const partKits = computed(() =>
	store.currentPart ? kitsFor(store.currentPart.instrumentId) : [],
);

/**
 * Why the staff does not read at concert pitch, in the player's terms.
 *
 * A written offset is a fact about the instrument even while concert view is
 * on, so the line stays; the suffix says what the page is currently showing.
 */
const transpositionNote = computed(() => {
	const part = store.currentPart;
	if (!part) return "";
	const offset = writtenTransposeFor(part);
	if (offset === 0) return "";
	const view = settings.concertPitch ? " Shown at concert pitch." : "";
	return `Written ${describeWrittenOffset(offset)}.${view}`;
});

/** The offset the current part's chord symbols are drawn with. */
const chordOffset = computed(() => store.displayOffsetFor(store.currentPart));

/** The chord as it appears on the page, which is what the input edits. */
const chordDisplay = computed(() =>
	chordForDisplay(
		store.currentChord ?? "",
		chordOffset.value,
		writtenKeyFifths(store.score.keyFifths, chordOffset.value),
	),
);

/** The one it is played with now, resolved so a stale id shows as built-in. */
const currentKitId = computed(
	() =>
		voiceFor(store.currentPart?.instrumentId ?? "", store.currentPart?.kitId)
			.kitId,
);

/**
 * How far along that kit's samples are.
 *
 * Held in a ref refreshed on notification rather than read inside a computed:
 * the bank is plain state with no reactivity of its own, so nothing would
 * invalidate a computed when a download finished.
 */
const kitStatus = ref<KitStatus>({ state: "ready", progress: 1 });

function refreshKitStatus() {
	kitStatus.value = soundbank.status(currentKitId.value);
}

watch(currentKitId, refreshKitStatus, { immediate: true });
onUnmounted(soundbank.onChange(refreshKitStatus));

/**
 * The line under the picker: what it sounds like, or what it is doing instead
 * of sounding like that yet.
 */
const kitNote = computed(() => {
	const kit = getKit(currentKitId.value);
	const status = kitStatus.value;
	if (status.state === "loading") {
		return `Loading samples — ${Math.round(status.progress * 100)}%`;
	}
	if (status.state === "failed") {
		return "Samples would not load. Playing the built-in sound instead.";
	}
	if (status.state === "idle" && kit.weightMb > 0) {
		return `${kit.blurb} About ${kit.weightMb} MB the first time.`;
	}
	return kit.blurb;
});

function setKit(event: Event) {
	const kitId = (event.target as HTMLSelectElement).value;
	store.setPartKit(store.cursor.partIndex, kitId);
	ui.announce(`${store.currentPart?.name} plays as ${getKit(kitId).name}.`);
}

/**
 * Change what the part is, saying first what will happen to its notes.
 *
 * The confirmation is not about losing notes — they stay — but about the two
 * conversions that change how they read: a melody becomes kit voices, or drum
 * hits become pitches. Cancelling puts the select back where the part still
 * is, so the control never shows a change that was refused.
 */
function setInstrument(event: Event) {
	const select = event.target as HTMLSelectElement;
	const part = store.currentPart;
	if (!part) return;
	const next = getInstrument(select.value);
	const current = getInstrument(part.instrumentId);
	if (next.id === current.id) return;

	const outOfRange = store.outOfRangeCount(store.cursor.partIndex, next.id);
	const consequences: string[] = [];
	const fromDrums = current.playback === "drums";
	const toDrums = next.playback === "drums";
	if (fromDrums && !toDrums) {
		consequences.push("its drum hits will be read as pitches");
	}
	if (!fromDrums && toDrums) {
		consequences.push("its pitches will be read as the nearest kit voices");
	}
	if (outOfRange > 0) {
		consequences.push(
			`${outOfRange} ${outOfRange === 1 ? "note is" : "notes are"} ` +
				`outside ${next.name}'s range`,
		);
	}
	if (next.strings) {
		consequences.push("the notes will be re-fingered for the new tuning");
	} else if (!toDrums) {
		consequences.push("string and fret positions will be cleared");
	}
	// A grand staff is a pair of hands: gaining one adds an empty bass staff,
	// and losing one keeps a lower staff that has music in it.
	if (next.clefs.length > part.staves.length) {
		consequences.push("a bass staff is added for the left hand");
	} else if (next.clefs.length < part.staves.length) {
		const extra = part.staves.slice(next.clefs.length);
		const hasNotes = extra.some((staff) =>
			staffVoices(staff).some((voice) => voice.length > 0),
		);
		consequences.push(
			hasNotes
				? "its extra staff is kept, with its notes"
				: "the empty lower staff is removed",
		);
	}
	const detail = consequences.length > 0 ? ` ${consequences.join("; ")}.` : "";

	if (
		!confirm(
			`Change "${part.name}" from ${current.name} to ${next.name}?${detail}`,
		)
	) {
		select.value = part.instrumentId;
		return;
	}
	store.setPartInstrument(store.cursor.partIndex, next.id);
	ui.announce(`${part.name} now plays as ${next.name}.`);
}

/**
 * Spins the refresh icon for a moment.
 *
 * A rescan that finds nothing new looks exactly like a button that did nothing,
 * so the feedback has to come from the press rather than from the result.
 */
const refreshing = ref(false);

function refreshDevices() {
	midi.refreshDevices();
	refreshing.value = true;
	window.setTimeout(() => {
		refreshing.value = false;
	}, 500);
}

/** The action the next "Learn" will attach to whatever pedal is pressed. */
const learnAction = ref<CcAction>("record");

/** Controllers that already do something, for the chips under the picker. */
const bindings = computed(() =>
	Object.entries(midi.ccBindings).map(([controller, action]) => ({
		controller: Number(controller),
		label: CC_ACTIONS.find((a) => a.id === action)?.label ?? action,
	})),
);

/** A device with no explicit setting is listened to. */
function listening(deviceId: string): boolean {
	return midi.deviceEnabled[deviceId] !== false;
}

const timeSigLabel = computed(
	() => `${store.score.timeSig.beats}/${store.score.timeSig.beatValue}`,
);

/** On a fretted part the plain digits are frets, so durations move to Shift. */
const onTab = computed(() =>
	store.currentPart ? tuningFor(store.currentPart) !== null : false,
);

/** Notes written in the part, across every staff and every voice. */
function eventCount(part: Part): number {
	return part.staves.reduce(
		(count, staff) =>
			count +
			staffVoices(staff).reduce((voiceCount, voice) => {
				return voiceCount + voice.length;
			}, 0),
		0,
	);
}

/** A hand's short name, read off the clef that staff draws in. */
function staffLabel(staff: Staff): string {
	if (staff.clef === "bass") return "Bass";
	if (staff.clef === "percussion") return "Perc.";
	return "Treble";
}

function selectPart(index: number) {
	const part = store.score.parts[index];
	if (!part) return;
	const samePart = index === store.cursor.partIndex;
	// A different part opens on its upper staff, voice 1; the same part stays
	// on the hand and voice it was on.
	const length = samePart
		? store.currentVoiceEvents.length
		: (part.staves[0]?.events.length ?? 0);
	store.setCursor(index, Math.min(store.cursor.eventIndex, length));
	ui.announce(`${part.name} selected.`);
}

/** Independent voices on the staff being edited, voice 1 included. */
const voiceCount = computed(() => store.currentVoiceCount);
const canAddVoice = computed(() => voiceCount.value < 4);
const canRemoveVoice = computed(
	() => store.cursor.voiceIndex > 0 && store.currentVoiceEvents.length === 0,
);

/** The part's fretboard, factory or overridden, or null on a non-fretted part. */
const tuning = computed(() =>
	store.currentPart ? tuningFor(store.currentPart) : null,
);

/** A note name or a MIDI number; null when the text is neither. */
function parsePitch(text: string): number | null {
	const trimmed = text.trim();
	if (/^\d+$/.test(trimmed)) {
		const midi = Number(trimmed);
		return midi >= 0 && midi <= 127 ? midi : null;
	}
	return midiFromName(trimmed);
}

/**
 * Retune one string, keeping the rest as they are.
 *
 * A field that cannot be read is put back rather than guessed at: a typo is
 * not an instruction to retune the instrument.
 */
function commitString(index: number, event: Event) {
	const input = event.target as HTMLInputElement;
	const strings = tuning.value;
	if (!strings) return;
	const midi = parsePitch(input.value);
	if (midi === null) {
		input.value = midiToName(strings[index]);
		ui.announce("Not a pitch — the string was left as it was.");
		return;
	}
	// Put the canonical spelling back, so "e4" reads as "E4" after Enter.
	input.value = midiToName(midi);
	if (midi === strings[index]) return;
	const next = [...strings];
	next[index] = midi;
	store.setPartTuning(store.cursor.partIndex, next);
	ui.announce(`String ${index + 1} tuned to ${midiToName(midi)}.`);
}

function resetString(index: number) {
	const part = store.currentPart;
	const strings = tuning.value;
	if (!part || !strings) return;
	const factory = defaultTuning(part.instrumentId);
	if (!factory || factory[index] === undefined) return;
	const next = [...strings];
	next[index] = factory[index];
	// Returning every string to factory is the same as having no override.
	const isFactory =
		factory.length === next.length &&
		next.every((midi, i) => midi === factory[i]);
	store.setPartTuning(store.cursor.partIndex, isFactory ? null : next);
}

function setCapo(event: Event) {
	const input = event.target as HTMLInputElement;
	const value = Number(input.value);
	if (!Number.isFinite(value)) {
		input.value = String(store.currentPart?.capo ?? 0);
		return;
	}
	store.setPartCapo(store.cursor.partIndex, value);
	// Show the clamped value the part actually took, not what was typed.
	input.value = String(store.currentPart?.capo ?? 0);
}

/** The lyric line being edited, and the verse it is written on. */
const lyricVerse = ref(1);
const lyricText = ref("");
const lyricMelisma = ref(false);
const lyricEvent = computed(() => {
	const event = store.currentEvent;
	return event && !event.rest ? event : null;
});

// Moving the cursor or changing verse loads that note's line into the field.
watch(
	[lyricEvent, lyricVerse],
	() => {
		const lyric = lyricEvent.value?.lyrics?.find(
			(entry) => entry.verse === lyricVerse.value,
		);
		lyricText.value = lyric?.text ?? "";
		lyricMelisma.value = lyric?.melisma ?? false;
	},
	{ immediate: true },
);

function commitLyric() {
	const event = store.currentEvent;
	if (!event) return;
	store.setLyric(
		lyricText.value,
		lyricVerse.value,
		lyricMelisma.value,
		store.cursor.eventIndex,
	);
}

function changeVerse(event: Event) {
	// Commit the line being left before loading the next one, so a typed
	// syllable is not lost by switching verses.
	commitLyric();
	lyricVerse.value = Number((event.target as HTMLSelectElement).value);
}

/** Drum voices split the way a player thinks of the kit: skins and metal. */
const DRUM_SKINS = new Set<DrumKey>([
	"kick",
	"snare",
	"crossstick",
	"rimshot",
	"tom1",
	"tom2",
	"floortom",
]);
const drumGroups = computed(() => [
	{ label: "Drums", voices: DRUMS.filter((d) => DRUM_SKINS.has(d.key)) },
	{ label: "Cymbals", voices: DRUMS.filter((d) => !DRUM_SKINS.has(d.key)) },
]);

const isDrumPart = computed(
	() =>
		store.currentPart !== null &&
		getInstrument(store.currentPart.instrumentId).playback === "drums",
);

/** The note under the cursor, when it is something a mark can be written on. */
const expressionEvent = computed(() => {
	const event = store.currentEvent;
	return event && !event.rest && event.notes.length > 0 ? event : null;
});

/** The next pitched note, which a tie or slur can reach. */
const expressionNext = computed(() => {
	if (!expressionEvent.value) return null;
	const next = store.currentVoiceEvents[store.cursor.eventIndex + 1];
	return next && !next.rest ? next : null;
});

const canTie = computed(
	() => !!expressionEvent.value && (store.hasTie || !!expressionNext.value),
);
const canSlur = computed(
	() => !!expressionEvent.value && (store.hasSlur || !!expressionNext.value),
);

function setDynamic(event: Event) {
	const value = (event.target as HTMLSelectElement).value;
	store.setDynamic(value ? (value as Dynamic) : null);
}

function toggleArticulation(articulation: Articulation) {
	store.toggleArticulation(articulation);
}

function toggleSlur() {
	if (store.hasSlur) {
		store.clearSlur();
		ui.announce("Slur cleared.");
		return;
	}
	store.slurToNext();
	ui.announce("Slur added.");
}

const isLyricPart = computed(
	() =>
		store.currentPart !== null &&
		getInstrument(store.currentPart.instrumentId).entryModel === "lyrics",
);

/** The part being renamed inline, and the text currently in its field. */
const editingPart = ref<number | null>(null);
const editName = ref("");
// A ref inside v-for collects an array, even though only one row edits at once.
const nameInputs = ref<HTMLInputElement[]>([]);

function beginRename(index: number) {
	const part = store.score.parts[index];
	if (!part) return;
	editingPart.value = index;
	editName.value = part.name;
	void nextTick(() => {
		const input = nameInputs.value[0];
		input?.focus();
		input?.select();
	});
}

function commitRename(index: number, refocus = false) {
	if (editingPart.value !== index) return;
	const name = editName.value.trim();
	editingPart.value = null;
	// An empty name is not a rename, and is not worth turning into "Part 2".
	if (!name) {
		ui.announce("A part needs a name.");
		return;
	}
	store.renamePart(index, name);
	if (refocus) void nextTick(() => partButtons.value[index]?.focus());
}

function cancelRename() {
	editingPart.value = null;
}

function onRenameKey(e: KeyboardEvent, index: number) {
	if (e.key === "Enter") {
		e.preventDefault();
		commitRename(index, true);
	} else if (e.key === "Escape") {
		e.preventDefault();
		cancelRename();
	}
}

/**
 * Reorder a part, keeping focus on the row so Alt+Arrow can be pressed again
 * without reaching for the mouse.
 */
function movePart(index: number, direction: 1 | -1) {
	const target = index + direction;
	const part = store.score.parts[index];
	if (!part || target < 0 || target >= store.score.parts.length) return;
	store.movePart(index, target);
	ui.announce(`${part.name} moved ${direction < 0 ? "up" : "down"}.`);
	void nextTick(() => partButtons.value[target]?.focus());
}

function duplicatePart(index: number) {
	if (!store.score.parts[index]) return;
	store.duplicatePart(index);
	const copy = index + 1;
	ui.announce(`${store.currentPart?.name ?? "Part"} added.`);
	void nextTick(() => partButtons.value[copy]?.focus());
}

/** Up and down walk the part list, the way they walk any vertical list. */
function onPartKeys(e: KeyboardEvent, index: number) {
	if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
		e.preventDefault();
		// The global editor layer would otherwise read Alt+Arrow as transpose.
		e.stopPropagation();
		movePart(index, e.key === "ArrowUp" ? -1 : 1);
		return;
	}
	const count = store.score.parts.length;
	let next: number | null = null;
	if (e.key === "ArrowDown") next = (index + 1) % count;
	else if (e.key === "ArrowUp") next = (index - 1 + count) % count;
	else if (e.key === "Home") next = 0;
	else if (e.key === "End") next = count - 1;
	if (next === null) return;
	e.preventDefault();
	e.stopPropagation();
	selectPart(next);
	partButtons.value[next]?.focus();
}

const partButtons = ref<HTMLButtonElement[]>([]);
const durationButtons = ref<HTMLButtonElement[]>([]);

function onDurationKeys(e: KeyboardEvent, index: number) {
	const count = DURATION_NAMES.length;
	let next: number | null = null;
	if (e.key === "ArrowRight" || e.key === "ArrowDown")
		next = (index + 1) % count;
	else if (e.key === "ArrowLeft" || e.key === "ArrowUp")
		next = (index - 1 + count) % count;
	if (next === null) return;
	e.preventDefault();
	store.setDuration(DURATION_NAMES[next].value as Duration);
	durationButtons.value[next]?.focus();
}

function onTimeSigChange(e: Event) {
	const ts = TIME_SIGS.find(
		(t) => t.label === (e.target as HTMLSelectElement).value,
	);
	if (ts) store.setTimeSig(ts.beats, ts.beatValue);
}

// ----- form -----
// The rail writes marks on the bar under the cursor. Everything here is a
// fact about the written page, so it is score-wide and appears once per bar.

const currentBar = computed(() => store.currentMeasure);
const currentMark = computed(() => store.markAtCurrentMeasure());

/** A pickup is bar 0; without one the first written bar is 1. */
const currentBarLabel = computed(() =>
	store.score.pickup ? String(currentBar.value) : String(currentBar.value + 1),
);

/** The marks on this bar, in the order a reader would name them. */
const barMarks = computed(() => {
	const mark = currentMark.value;
	if (!mark) return [];
	const labels: string[] = [];
	if (mark.repeatStart) labels.push("Repeat start");
	if (mark.repeatEnd !== undefined)
		labels.push(`Repeat end ×${mark.repeatEnd}`);
	if (mark.endingStart !== undefined) labels.push(`Ending ${mark.endingStart}`);
	if (mark.segno) labels.push("Segno");
	if (mark.coda) labels.push("Coda");
	if (mark.toCoda) labels.push("To Coda");
	if (mark.fine) labels.push("Fine");
	if (mark.dcAlFine) labels.push("D.C. al Fine");
	if (mark.dsAlCoda) labels.push("D.S. al Coda");
	if (mark.rehearsal) labels.push(`[${mark.rehearsal}]`);
	if (mark.section) labels.push(mark.section);
	if (mark.text) labels.push(mark.text);
	if (mark.tempo !== undefined) labels.push(`♩=${mark.tempo}`);
	return labels;
});

const pickupBeats = computed(() => {
	const ticks = store.score.pickup;
	if (!ticks) return 0;
	const perBeat = (PPQ * 4) / store.score.timeSig.beatValue;
	return Math.round((ticks / perBeat) * 100) / 100;
});

const repeatEndHint = computed(() => {
	const repeat = currentMark.value?.repeatEnd;
	if (repeat === undefined) return "Set a repeat end here; twice by default";
	if (repeat >= 4) return "The next press removes the repeat end";
	return `Currently ${repeat} passes; the next press makes it ${repeat + 1}`;
});

const repeatEndValue = computed(() => currentMark.value?.repeatEnd);

function endingActive(number: number): boolean {
	return (
		currentMark.value?.endingStart === number &&
		currentMark.value?.endingStop === true
	);
}

const canJoin = computed(() => store.hasNextBar && !store.nextBarHasMusic);
const joinHint = computed(() => {
	if (!store.hasNextBar) return "There is no bar after this one";
	if (store.nextBarHasMusic)
		return "The next bar has notes; only an empty bar can be joined";
	return "Removes the empty bar after this one";
});

const FORM_FLAGS: { flag: MeasureFlag; label: string; title: string }[] = [
	{ flag: "segno", label: "Segno", title: "Toggle a segno at this bar" },
	{ flag: "coda", label: "Coda", title: "Toggle a coda at this bar" },
	{
		flag: "toCoda",
		label: "To Coda",
		title: "Toggle a To Coda jump at this bar",
	},
	{ flag: "fine", label: "Fine", title: "Toggle a Fine at this bar" },
	{ flag: "dcAlFine", label: "D.C.", title: "Toggle D.C. al Fine at this bar" },
	{ flag: "dsAlCoda", label: "D.S.", title: "Toggle D.S. al Coda at this bar" },
];

function commitPickup(e: Event) {
	const input = e.target as HTMLInputElement;
	const value = Number(input.value);
	store.setPickupBeats(Number.isFinite(value) ? value : 0);
	input.value = String(pickupBeats.value);
}

function commitRehearsal(e: Event) {
	const input = e.target as HTMLInputElement;
	store.setRehearsal(input.value);
	input.value = currentMark.value?.rehearsal ?? "";
}

function commitSection(e: Event) {
	const input = e.target as HTMLInputElement;
	store.setSection(input.value);
	input.value = currentMark.value?.section ?? "";
}

function commitMeasureText(e: Event) {
	const input = e.target as HTMLInputElement;
	store.setMeasureText(input.value);
	input.value = currentMark.value?.text ?? "";
}

function commitMeasureTempo(e: Event) {
	const input = e.target as HTMLInputElement;
	const text = input.value.trim();
	store.setMeasureTempo(text ? Number(text) : null);
	const tempo = currentMark.value?.tempo;
	input.value = tempo !== undefined ? String(tempo) : "";
}

// ----- page -----
// Print reads the same drawing the screen shows, cropped into pages. These
// controls describe the paper, not the music, so they sit together and stay
// out of the way of writing notes.

function setPageSize(e: Event) {
	const value = (e.target as HTMLSelectElement).value;
	store.setLayout({ pageSize: value === "letter" ? "letter" : "a4" });
}

function setOrientation(e: Event) {
	const landscape = (e.target as HTMLSelectElement).value === "landscape";
	store.setLayout({ landscape });
}

/** A typed number, kept inside the range the layout can honour. */
function clampNumber(input: HTMLInputElement, min: number, max: number) {
	const value = Math.round(Number(input.value));
	if (!Number.isFinite(value)) return null;
	return Math.min(max, Math.max(min, value));
}

function commitMargin(e: Event) {
	const input = e.target as HTMLInputElement;
	const margin = clampNumber(input, 0, 200);
	if (margin !== null) store.setLayout({ margin });
	input.value = String(store.layout.margin);
}

function commitSystemsPerPage(e: Event) {
	const input = e.target as HTMLInputElement;
	const systemsPerPage = clampNumber(input, 1, 12);
	if (systemsPerPage !== null) store.setLayout({ systemsPerPage });
	input.value = String(store.layout.systemsPerPage);
}

function setTitleBlock(e: Event) {
	store.setLayout({ titleBlock: (e.target as HTMLInputElement).checked });
}

function setPageNumbers(e: Event) {
	store.setLayout({ pageNumbers: (e.target as HTMLInputElement).checked });
}

// ----- practice -----
// A loop is a written-bar range because range selection is not here yet. The
// same bar numbers are what a player counts, so the rail asks for bars rather
// than ticks.

function setSpeed(e: Event) {
	const input = e.target as HTMLInputElement;
	practice.setSpeed(Number(input.value) / 100);
}

function setLoopStart(e: Event) {
	const input = e.target as HTMLInputElement;
	const value = clampNumber(input, 1, 999);
	if (value !== null) practice.setLoopStart(value - 1);
}

function setLoopEnd(e: Event) {
	const input = e.target as HTMLInputElement;
	const value = clampNumber(input, 1, 999);
	if (value !== null) practice.setLoopEnd(value - 1);
}

/** Put both ends of the loop on the bar under the cursor. */
function loopCurrentBar() {
	practice.toggleLoopAtMeasure(store.currentMeasure);
}

/** Loop the written bars the current range touches, toggling if it is already on. */
function loopSelection() {
	const span = store.selectionMeasures;
	if (!span) return;
	const same =
		practice.loop?.startMeasure === span.startMeasure &&
		practice.loop?.endMeasure === span.endMeasure;
	practice.setLoop(same ? null : span);
}

function loopStartHere() {
	practice.setLoopStart(store.currentMeasure);
}

function loopEndHere() {
	practice.setLoopEnd(store.currentMeasure);
}

// ----- mixer -----
// One slider change is one undo step: `change` fires when the pointer lets go,
// which is the gesture a person means, rather than once per pixel.

function setPartVolume(index: number, e: Event) {
	const input = e.target as HTMLInputElement;
	store.setPartVolume(index, Number(input.value) / 100);
}

function setMasterVolume(e: Event) {
	const input = e.target as HTMLInputElement;
	store.setMasterVolume(Number(input.value) / 100);
}

function partVolumePercent(part: Part): number {
	return Math.round((part.volume ?? 1) * 100);
}

// ----- charts -----
// The input shows the written chord, the model stores the concert chord. A B♭
// player typing the D they read writes a C into the file.

function commitChord(e: Event) {
	const input = e.target as HTMLInputElement;
	const text = input.value.trim();
	const concert = text
		? transposeChord(text, -chordOffset.value, store.score.keyFifths)
		: "";
	store.setChord(concert);
	input.value = chordDisplay.value;
}
</script>

<template>
	<aside
		class="rail scrollbar-thin flex max-h-[45vh] shrink-0 gap-6 overflow-auto border-b border-rule bg-plate px-3 py-3 lg:max-h-none lg:flex-col lg:gap-5 lg:border-b-0 print:hidden"
		:style="{ '--rail-width': `${settings.railWidth}px` }"
	>
		<!-- Parts -->
		<section class="min-w-[15rem] lg:min-w-0">
			<div class="mb-1.5 flex items-baseline justify-between">
				<h2 class="stamp">Parts</h2>
				<span class="flex items-center gap-1 text-[10px] text-ink-3">
					<kbd class="keycap">[</kbd><kbd class="keycap">]</kbd>
				</span>
			</div>

			<div role="group" aria-label="Parts in this score" class="space-y-0.5">
				<div
					v-for="(part, i) in store.score.parts"
					:key="part.id"
					class="group flex items-center gap-0.5"
				>
					<div class="relative min-w-0 flex-1">
						<button
							ref="partButtons"
							:tabindex="i === store.cursor.partIndex ? 0 : -1"
							:aria-current="i === store.cursor.partIndex"
							class="flex w-full min-w-0 items-center gap-2 rounded-[3px] border px-2 py-1 text-left"
							:class="
								i === store.cursor.partIndex
									? 'border-rubric-ring bg-rubric-soft text-rubric-2'
									: 'border-transparent hover:bg-paper'
							"
							:title="`Double-click to rename ${part.name}`"
							@click="selectPart(i)"
							@dblclick.stop="beginRename(i)"
							@keydown="onPartKeys($event, i)"
						>
							<span
								class="numeral w-3.5 shrink-0 text-[10px]"
								:class="
									i === store.cursor.partIndex ? 'text-rubric' : 'text-ink-3'
								"
							>
								{{ i + 1 }}
							</span>
							<span class="min-w-0 flex-1">
								<span class="block truncate text-[12.5px] font-medium">
									{{ part.name }}
								</span>
								<span
									class="block truncate text-[10.5px]"
									:class="
										i === store.cursor.partIndex
											? 'text-rubric-2/70'
											: 'text-ink-3'
									"
								>
									{{ eventCount(part) }}
									{{ eventCount(part) === 1 ? "event" : "events" }}
								</span>
							</span>
						</button>
						<!-- Sits over the row while editing, so the list does not jump
						     and the button underneath keeps its place for focus. -->
						<input
							v-if="editingPart === i"
							ref="nameInputs"
							v-model="editName"
							class="absolute inset-0 w-full rounded-[3px] border border-rubric-ring bg-paper py-1 pr-2 pl-7 text-[12.5px] font-medium text-ink outline-none"
							aria-label="Part name"
							@click.stop
							@keydown.stop="onRenameKey($event, i)"
							@blur="commitRename(i)"
						/>
					</div>
					<button
						class="btn btn-quiet btn-icon h-6 w-6 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100"
						:disabled="i === 0"
						:aria-label="`Move ${part.name} up`"
						title="Move up — Alt+↑"
						@click="movePart(i, -1)"
					>
						<ChevronUp class="h-3 w-3" />
					</button>
					<button
						class="btn btn-quiet btn-icon h-6 w-6 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100"
						:disabled="i === store.score.parts.length - 1"
						:aria-label="`Move ${part.name} down`"
						title="Move down — Alt+↓"
						@click="movePart(i, 1)"
					>
						<ChevronDown class="h-3 w-3" />
					</button>
					<button
						class="btn btn-quiet btn-icon h-6 w-6 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100"
						:aria-label="`Duplicate ${part.name}`"
						title="Duplicate — copies its notes into a new part"
						@click="duplicatePart(i)"
					>
						<Copy class="h-3 w-3" />
					</button>
					<button
						v-if="store.score.parts.length > 1"
						class="btn btn-quiet btn-danger btn-icon h-7 w-7 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100"
						:aria-label="`Remove ${part.name}`"
						@click="actions.removePart(i)"
					>
						<X class="h-3.5 w-3.5" />
					</button>
				</div>
			</div>

			<!-- A grand staff is two hands; this says which one is being written. -->
			<div
				v-if="store.currentPart && store.currentPart.staves.length > 1"
				class="mt-2 flex items-center gap-1.5"
			>
				<span class="field-label shrink-0">Staff</span>
				<div
					role="group"
					aria-label="Staff of the selected part"
					class="flex gap-0.5"
				>
					<button
						v-for="(staff, i) in store.currentPart.staves"
						:key="staff.id"
						class="rounded-[3px] border px-1.5 py-0.5 text-[10.5px]"
						:class="
							i === store.cursor.staffIndex
								? 'border-rubric-ring bg-rubric-soft text-rubric-2'
								: 'border-rule-2 bg-paper text-ink-2 hover:border-ink-3'
						"
						:aria-pressed="i === store.cursor.staffIndex"
						:title="`Write on the ${staffLabel(staff).toLowerCase()} staff`"
						@click="store.setStaff(i)"
					>
						{{ staffLabel(staff) }}
					</button>
				</div>
			</div>

			<!-- Independent voices share a staff's timeline. The cursor decides
			     which one a keystroke lands on, so the selected voice is named. -->
			<div
				v-if="store.currentStaff && (voiceCount > 1 || canAddVoice)"
				class="mt-2 flex items-center gap-1.5"
			>
				<span class="field-label shrink-0">Voice</span>
				<div
					role="group"
					aria-label="Voice of the selected staff"
					class="flex gap-0.5"
				>
					<button
						v-for="n in voiceCount"
						:key="n"
						class="rounded-[3px] border px-1.5 py-0.5 text-[10.5px]"
						:class="
							n - 1 === store.cursor.voiceIndex
								? 'border-rubric-ring bg-rubric-soft text-rubric-2'
								: 'border-rule-2 bg-paper text-ink-2 hover:border-ink-3'
						"
						:aria-pressed="n - 1 === store.cursor.voiceIndex"
						:aria-label="`Select voice ${n}`"
						:title="`Write on voice ${n}`"
						@click="store.setVoice(n - 1)"
					>
						{{ n }}
					</button>
				</div>
				<button
					class="btn btn-quiet btn-icon h-5 w-5"
					:disabled="!canAddVoice"
					aria-label="Add a voice"
					:title="
						canAddVoice
							? 'Add an independent voice to this staff'
							: 'A staff carries at most four voices'
					"
					@click="store.addVoice()"
				>
					<Plus class="h-3 w-3" />
				</button>
				<button
					v-if="voiceCount > 1"
					class="btn btn-quiet btn-danger btn-icon h-5 w-5"
					:disabled="!canRemoveVoice"
					:aria-label="`Remove voice ${store.cursor.voiceIndex + 1}`"
					:title="
						canRemoveVoice
							? 'Take this empty voice off the staff'
							: 'Only an empty voice after voice 1 can be removed'
					"
					@click="store.removeVoice()"
				>
					<X class="h-3 w-3" />
				</button>
			</div>
			<p
				v-if="voiceCount > 1"
				class="mt-1 text-[10.5px] leading-snug text-ink-3"
			>
				Writing on voice {{ store.cursor.voiceIndex + 1 }} of {{ voiceCount }}.
			</p>

			<!-- Adding a part comes before the selected part's instrument
			     settings, so it reads as "add one, then tweak it". -->
			<div class="mt-2">
				<span class="field-label">Add instrument</span>
				<div class="mt-0.5 flex gap-1">
					<select
						v-model="addInstrumentId"
						aria-label="Instrument to add"
						class="field min-w-0 flex-1 text-[12px]"
					>
						<option
							v-for="instr in INSTRUMENTS"
							:key="instr.id"
							:value="instr.id"
						>
							{{ instr.name }}
						</option>
					</select>
					<button class="btn shrink-0" @click="store.addPart(addInstrumentId)">
						<Plus class="h-3.5 w-3.5" /> Add
					</button>
				</div>
			</div>

			<label v-if="store.currentPart" class="mt-2 block">
				<span class="field-label">Instrument</span>
				<select
					:value="store.currentPart.instrumentId"
					aria-label="Instrument for the selected part"
					class="field w-full text-[12px]"
					@change="setInstrument"
				>
					<option
						v-for="instr in INSTRUMENTS"
						:key="instr.id"
						:value="instr.id"
					>
						{{ instr.name }}
					</option>
				</select>
			</label>
			<p
				v-if="transpositionNote"
				class="mt-1 text-[10.5px] leading-snug text-ink-3"
			>
				{{ transpositionNote }}
			</p>

			<label v-if="store.currentPart" class="mt-2 block">
				<span class="field-label">
					Sound for {{ store.currentPart.name }}
				</span>
				<select
					:value="currentKitId"
					aria-label="Sound kit for the selected part"
					class="field w-full text-[12px]"
					@change="setKit"
				>
					<option v-for="kit in partKits" :key="kit.id" :value="kit.id">
						{{ kit.name }}
					</option>
				</select>
			</label>
			<p
				class="mt-1 text-[10.5px] leading-snug"
				:class="kitStatus.state === 'failed' ? 'text-rubric' : 'text-ink-3'"
				aria-live="polite"
			>
				{{ kitNote }}
			</p>

			<!-- Alternate tunings: string 1 is the highest, and typing a new open
			     note re-fingers the part without changing how it sounds. -->
			<div v-if="tuning" class="mt-2">
				<div class="mb-1 flex items-baseline justify-between">
					<span class="field-label">Tuning</span>
					<span class="text-[10px] text-ink-3">1 = highest</span>
				</div>
				<ul class="space-y-0.5">
					<li
						v-for="(midi, i) in tuning"
						:key="i"
						class="flex items-center gap-1"
					>
						<span
							class="numeral w-3 shrink-0 text-right text-[10px] text-ink-3"
						>
							{{ i + 1 }}
						</span>
						<input
							:value="midiToName(midi)"
							class="field min-w-0 flex-1 text-[11px]"
							:aria-label="`Open note of string ${i + 1}`"
							@change="commitString(i, $event)"
							@keydown.enter.prevent="commitString(i, $event)"
						/>
						<button
							class="btn btn-quiet btn-icon h-5 w-5"
							:aria-label="`Reset string ${i + 1} to factory`"
							title="Reset this string to factory"
							@click="resetString(i)"
						>
							<RefreshCw class="h-3 w-3" />
						</button>
					</li>
				</ul>
				<label class="mt-1 flex items-center gap-1.5">
					<span class="field-label">Capo</span>
					<input
						type="number"
						min="0"
						max="12"
						:value="store.currentPart?.capo ?? 0"
						class="field numeral w-14 text-[11px]"
						aria-label="Capo fret"
						@change="setCapo"
					/>
				</label>
				<button
					class="btn btn-quiet mt-1 w-full text-[11px]"
					title="Return every string to the instrument's own tuning"
					@click="store.setPartTuning(store.cursor.partIndex, null)"
				>
					Factory tuning
				</button>
			</div>

			<!-- One syllable per note, with a verse line and a hold for melismas. -->
			<div v-if="isLyricPart" class="mt-2">
				<div class="mb-1 flex items-baseline justify-between">
					<span class="field-label">Lyrics</span>
					<select
						:value="lyricVerse"
						class="field w-16 text-[11px]"
						aria-label="Verse"
						@change="changeVerse"
					>
						<option v-for="n in 4" :key="n" :value="n">Verse {{ n }}</option>
					</select>
				</div>
				<input
					v-model="lyricText"
					class="field w-full text-[12px]"
					placeholder="Syllable"
					aria-label="Lyric on the selected note"
					:disabled="!lyricEvent"
					@blur="commitLyric"
					@keydown.enter.prevent="commitLyric"
				/>
				<label class="mt-1 flex items-center gap-1.5 text-[10.5px] text-ink-2">
					<input
						v-model="lyricMelisma"
						type="checkbox"
						class="accent-ink"
						:disabled="!lyricEvent"
						@change="commitLyric"
					/>
					Hold through next notes
				</label>
				<p v-if="!lyricEvent" class="mt-1 text-[10.5px] text-ink-3">
					Move to a note to write lyrics.
				</p>
			</div>

			<!-- The kit's voices and their keys, on drums only. -->
			<details v-if="isDrumPart" class="mt-2">
				<summary
					class="cursor-pointer list-none text-[11.5px] text-ink-3 select-none hover:text-ink-2"
				>
					Drum map
				</summary>
				<div class="scrollbar-thin mt-1 max-h-40 space-y-1 overflow-y-auto">
					<div v-for="group in drumGroups" :key="group.label">
						<p class="stamp">{{ group.label }}</p>
						<ul class="grid grid-cols-2 gap-x-2">
							<li
								v-for="voice in group.voices"
								:key="voice.key"
								class="flex items-baseline justify-between gap-1 text-[10.5px]"
							>
								<span class="truncate text-ink-2">{{ voice.name }}</span>
								<kbd class="keycap shrink-0">
									{{ voice.shortcut.toUpperCase() }}
								</kbd>
							</li>
						</ul>
					</div>
				</div>
			</details>

			<button
				class="btn btn-quiet mt-2 w-full"
				@click="ui.openOverlay('templates')"
			>
				Start from a template
			</button>
		</section>

		<!-- Practice: speed, click, count-in and the bar loop. -->
		<section class="min-w-[15rem] lg:min-w-0">
			<div class="mb-1.5 flex items-baseline justify-between gap-2">
				<h2 class="stamp">Practice</h2>
				<span class="numeral text-[10px] text-ink-3">
					{{ formatSpeed(practice.speed) }}
				</span>
			</div>

			<label class="flex items-center gap-2">
				<Gauge class="h-3.5 w-3.5 shrink-0 text-ink-3" />
				<input
					type="range"
					min="50"
					max="120"
					step="5"
					:value="Math.round(practice.speed * 100)"
					class="min-w-0 flex-1 accent-ink"
					aria-label="Practice speed"
					@change="setSpeed"
				/>
				<button
					class="btn btn-quiet h-6 shrink-0 px-1.5 text-[10.5px]"
					title="Back to full speed"
					@click="practice.resetSpeed()"
				>
					100%
				</button>
			</label>

			<div class="mt-1.5 flex flex-wrap gap-1">
				<button
					class="chip"
					:class="{ 'chip-on': practice.countIn }"
					:aria-pressed="practice.countIn"
					title="One bar of click before playback"
					@click="practice.toggleCountIn()"
				>
					Count-in
				</button>
				<button
					class="chip"
					:class="{ 'chip-on': practice.metronome }"
					:aria-pressed="practice.metronome"
					title="Click during playback"
					@click="practice.toggleMetronome()"
				>
					Click
				</button>
				<button
					class="chip gap-1"
					title="Play from the note under the caret"
					@click="store.playFromCursor()"
				>
					<Play class="h-3 w-3" /> From cursor
				</button>
			</div>

			<div class="mt-2 rounded-[3px] border border-rule-2 bg-paper p-1.5">
				<div class="flex items-center justify-between gap-2">
					<span class="flex items-center gap-1.5 text-[11.5px] font-medium">
						<Repeat2 class="h-3.5 w-3.5 text-ink-3" />
						{{ loopLabel(practice.loop) }}
					</span>
					<button
						class="btn btn-quiet h-6 px-1.5 text-[10.5px]"
						:title="
							practice.loop ? 'Stop looping' : 'Loop the bar under the cursor'
						"
						@click="loopCurrentBar()"
					>
						{{ practice.loop ? "Clear" : "Loop this bar" }}
					</button>
				</div>
				<div class="mt-1 grid grid-cols-2 gap-1">
					<label class="flex items-center gap-1">
						<span class="field-label shrink-0">From</span>
						<input
							type="number"
							min="1"
							:value="(practice.loop?.startMeasure ?? store.currentMeasure) + 1"
							class="field numeral w-11 text-[11px]"
							aria-label="Loop start bar"
							@change="setLoopStart"
						/>
					</label>
					<button
						class="btn btn-quiet h-6 text-[10.5px]"
						title="Set the loop start to the current bar"
						@click="loopStartHere()"
					>
						Here
					</button>
					<label class="flex items-center gap-1">
						<span class="field-label shrink-0">To</span>
						<input
							type="number"
							min="1"
							:value="(practice.loop?.endMeasure ?? store.currentMeasure) + 1"
							class="field numeral w-11 text-[11px]"
							aria-label="Loop end bar"
							@change="setLoopEnd"
						/>
					</label>
					<button
						class="btn btn-quiet h-6 text-[10.5px]"
						title="Set the loop end to the current bar"
						@click="loopEndHere()"
					>
						Here
					</button>
				</div>
				<p class="mt-1 text-[10px] leading-snug text-ink-3">
					Looping uses written bars; repeats are followed in performance order.
				</p>
			</div>

			<button
				v-if="store.hasSelection"
				class="btn mt-1.5 w-full text-[11px]"
				title="Loop the written bars the selection touches"
				@click="loopSelection()"
			>
				<Repeat2 class="h-3.5 w-3.5" />
				Loop {{ store.selectionLabel }}
			</button>

			<button
				v-if="store.hasSelection"
				class="btn mt-1 w-full text-[11px]"
				title="Reharmonize, simplify, continue or vary the selected passage"
				@click="ui.openOverlay('assist')"
			>
				<Wand2 class="h-3.5 w-3.5" />
				Edit the selection with AI
			</button>
		</section>

		<!-- Mixer: mute, solo and level per part. -->
		<section class="min-w-[15rem] lg:min-w-0">
			<div class="mb-1.5 flex items-baseline justify-between gap-2">
				<h2 class="stamp">Mixer</h2>
				<button
					class="btn btn-quiet h-6 px-1.5 text-[10.5px]"
					title="Return every level to full and clear mute and solo"
					@click="store.clearMix()"
				>
					Reset
				</button>
			</div>

			<label class="flex items-center gap-1.5">
				<Volume2 class="h-3.5 w-3.5 shrink-0 text-ink-3" />
				<span class="field-label shrink-0">Master</span>
				<input
					type="range"
					min="0"
					max="100"
					:value="Math.round((store.score.masterVolume ?? 1) * 100)"
					class="min-w-0 flex-1 accent-ink"
					aria-label="Master volume"
					@change="setMasterVolume"
				/>
				<span class="numeral w-8 shrink-0 text-right text-[10.5px] text-ink-3">
					{{ Math.round((store.score.masterVolume ?? 1) * 100) }}%
				</span>
			</label>

			<ul class="mt-1 space-y-0.5">
				<li
					v-for="(part, i) in store.score.parts"
					:key="part.id"
					class="flex items-center gap-1"
				>
					<span class="min-w-0 flex-1 truncate text-[11px]">
						{{ part.name }}
					</span>
					<button
						class="btn btn-quiet h-6 w-6 shrink-0 text-[10px]"
						:class="part.mute ? 'text-rubric' : ''"
						:aria-pressed="part.mute === true"
						:aria-label="`${part.mute ? 'Unmute' : 'Mute'} ${part.name}`"
						title="Mute this part"
						@click="store.setPartMute(i, part.mute !== true)"
					>
						M
					</button>
					<button
						class="btn btn-quiet h-6 w-6 shrink-0 text-[10px]"
						:class="part.solo ? 'text-saffron' : ''"
						:aria-pressed="part.solo === true"
						:aria-label="`${part.solo ? 'Stop soloing' : 'Solo'} ${part.name}`"
						title="Solo this part"
						@click="store.setPartSolo(i, part.solo !== true)"
					>
						S
					</button>
					<input
						type="range"
						min="0"
						max="100"
						:value="partVolumePercent(part)"
						class="w-16 shrink-0 accent-ink"
						:aria-label="`Volume for ${part.name}`"
						@change="setPartVolume(i, $event)"
					/>
					<span class="numeral w-7 shrink-0 text-right text-[10px] text-ink-3">
						{{ partVolumePercent(part) }}
					</span>
				</li>
			</ul>
			<p class="mt-1 text-[10px] leading-snug text-ink-3">
				Mute and solo apply when playback starts. The mix travels with the
				score; notation is unchanged.
			</p>
		</section>

		<!-- Score settings -->
		<section class="min-w-[13rem] lg:min-w-0">
			<h2 class="stamp mb-1.5">Score</h2>
			<div class="space-y-2">
				<label class="block">
					<span class="field-label">Tempo</span>
					<span class="flex items-center gap-1.5">
						<span class="text-ink-3">♩=</span>
						<input
							type="number"
							:value="store.score.tempo"
							min="20"
							max="400"
							aria-label="Beats per minute"
							class="field numeral w-20"
							@change="
								store.setTempo(
									Number(($event.target as HTMLInputElement).value),
								)
							"
						/>
						<span class="text-[11px] text-ink-3">BPM</span>
					</span>
				</label>

				<label class="block">
					<span class="field-label">Time signature</span>
					<select
						:value="timeSigLabel"
						class="field w-full"
						@change="onTimeSigChange"
					>
						<option v-for="ts in TIME_SIGS" :key="ts.label" :value="ts.label">
							{{ ts.label }}
						</option>
					</select>
				</label>

				<label class="block">
					<span class="field-label">Key</span>
					<select
						:value="store.score.keyFifths"
						class="field w-full"
						@change="
							store.setKeyFifths(
								Number(($event.target as HTMLSelectElement).value),
							)
						"
					>
						<option
							v-for="k in KEY_SIGNATURES"
							:key="k.fifths"
							:value="k.fifths"
						>
							{{ k.name }}
						</option>
					</select>
				</label>
			</div>
		</section>

		<!-- Form: repeats, endings, jumps and text on the bar under the cursor.
		     These are facts about the written page, so they sit by the bar
		     number rather than by the note being edited. -->
		<section class="min-w-[15rem] lg:min-w-0">
			<div class="mb-1.5 flex items-baseline justify-between gap-2">
				<h2 class="stamp">Form</h2>
				<span class="numeral text-[10px] text-ink-3">
					Bar {{ currentBarLabel }}
				</span>
			</div>

			<div class="flex flex-wrap gap-1" aria-live="polite">
				<span
					v-for="label in barMarks"
					:key="label"
					class="chip cursor-default"
				>
					{{ label }}
				</span>
				<span v-if="barMarks.length === 0" class="text-[10.5px] text-ink-3">
					No marks at this bar.
				</span>
			</div>

			<div class="mt-1.5 grid grid-cols-2 gap-1">
				<button
					class="btn text-[11px]"
					title="Insert an empty bar before this one"
					@click="store.insertBar('before')"
				>
					Insert before
				</button>
				<button
					class="btn text-[11px]"
					title="Insert an empty bar after this one"
					@click="store.insertBar('after')"
				>
					Insert after
				</button>
				<button
					class="btn text-[11px]"
					title="Delete this bar from every part"
					@click="store.deleteCurrentBar()"
				>
					Delete
				</button>
				<button
					class="btn text-[11px]"
					title="Fill the space before the cursor with rests, starting a new bar here"
					@click="store.splitBarAtCursor()"
				>
					Split
				</button>
				<button
					class="btn col-span-2 text-[11px]"
					:disabled="!canJoin"
					:title="joinHint"
					@click="store.joinNextBar()"
				>
					Join next
				</button>
			</div>

			<label class="mt-1.5 flex items-center gap-1.5">
				<span class="field-label">Pickup</span>
				<input
					type="number"
					min="0"
					step="0.5"
					:value="pickupBeats"
					class="field numeral w-14 text-[11px]"
					aria-label="Pickup beats"
					title="Beats in the anacrusis; 0 clears it"
					@change="commitPickup"
					@keydown.enter.prevent="commitPickup"
				/>
				<span class="text-[10px] text-ink-3">beats (0 = none)</span>
			</label>

			<div
				role="group"
				aria-label="Repeat and ending marks"
				class="mt-1.5 flex flex-wrap gap-1"
			>
				<button
					class="chip"
					:aria-pressed="!!currentMark?.repeatStart"
					title="Toggle a repeat start at this bar"
					@click="store.toggleMeasureFlag('repeatStart')"
				>
					Repeat start
				</button>
				<button
					class="chip"
					:aria-pressed="repeatEndValue !== undefined"
					:title="repeatEndHint"
					@click="store.cycleRepeatEnd()"
				>
					Repeat end{{
						repeatEndValue !== undefined ? ` ×${repeatEndValue}` : ""
					}}
				</button>
				<button
					v-for="n in [1, 2]"
					:key="n"
					class="chip"
					:aria-pressed="endingActive(n)"
					:title="`Toggle the ${n === 1 ? 'first' : 'second'} ending at this bar`"
					@click="store.toggleEnding(n)"
				>
					Ending {{ n }}
				</button>
			</div>

			<div
				role="group"
				aria-label="Jump marks"
				class="mt-1 flex flex-wrap gap-1"
			>
				<button
					v-for="flag in FORM_FLAGS"
					:key="flag.flag"
					class="chip"
					:aria-pressed="!!currentMark?.[flag.flag]"
					:title="flag.title"
					@click="store.toggleMeasureFlag(flag.flag)"
				>
					{{ flag.label }}
				</button>
			</div>

			<div class="mt-1.5 grid grid-cols-2 gap-1">
				<input
					class="field min-w-0 text-[11px]"
					placeholder="Rehearsal"
					aria-label="Rehearsal mark at this bar"
					:value="currentMark?.rehearsal ?? ''"
					@change="commitRehearsal"
					@keydown.enter.prevent="commitRehearsal"
				/>
				<input
					class="field min-w-0 text-[11px]"
					placeholder="Section"
					aria-label="Section label at this bar"
					:value="currentMark?.section ?? ''"
					@change="commitSection"
					@keydown.enter.prevent="commitSection"
				/>
			</div>
			<input
				class="field mt-1 w-full text-[11px]"
				placeholder="Text at this bar"
				aria-label="Text at this bar"
				:value="currentMark?.text ?? ''"
				@change="commitMeasureText"
				@keydown.enter.prevent="commitMeasureText"
			/>
			<label class="mt-1 flex items-center gap-1.5">
				<span class="field-label">Tempo</span>
				<input
					type="number"
					min="0"
					max="400"
					class="field numeral w-16 text-[11px]"
					placeholder="—"
					aria-label="Tempo at this bar"
					:value="currentMark?.tempo ?? ''"
					@change="commitMeasureTempo"
					@keydown.enter.prevent="commitMeasureTempo"
				/>
				<span class="text-[10px] text-ink-3">BPM at this bar</span>
			</label>
		</section>

		<!-- Page: how the printed sheet is laid out. The editor keeps its one
		     continuous scroll; these are facts about the paper. -->
		<section class="min-w-[13rem] lg:min-w-0">
			<h2 class="stamp mb-1.5">Page</h2>
			<div class="grid grid-cols-2 gap-1">
				<label class="block">
					<span class="field-label">Size</span>
					<select
						:value="store.layout.pageSize"
						class="field w-full text-[11px]"
						aria-label="Page size"
						@change="setPageSize"
					>
						<option value="a4">A4</option>
						<option value="letter">Letter</option>
					</select>
				</label>
				<label class="block">
					<span class="field-label">Orientation</span>
					<select
						:value="store.layout.landscape ? 'landscape' : 'portrait'"
						class="field w-full text-[11px]"
						aria-label="Page orientation"
						@change="setOrientation"
					>
						<option value="portrait">Portrait</option>
						<option value="landscape">Landscape</option>
					</select>
				</label>
				<label class="block">
					<span class="field-label">Margin</span>
					<span class="flex items-center gap-1">
						<input
							type="number"
							min="0"
							max="200"
							step="1"
							:value="store.layout.margin"
							class="field numeral w-14 text-[11px]"
							aria-label="Page margin in pixels"
							@change="commitMargin"
							@keydown.enter.prevent="commitMargin"
						/>
						<span class="text-[10px] text-ink-3">px</span>
					</span>
				</label>
				<label class="block">
					<span class="field-label">Systems / page</span>
					<input
						type="number"
						min="1"
						max="12"
						step="1"
						:value="store.layout.systemsPerPage"
						class="field numeral w-14 text-[11px]"
						aria-label="Systems per page"
						@change="commitSystemsPerPage"
						@keydown.enter.prevent="commitSystemsPerPage"
					/>
				</label>
			</div>
			<div class="mt-1.5 flex flex-wrap gap-x-2 gap-y-1">
				<label class="flex items-center gap-1 text-[11px] text-ink-2">
					<input
						type="checkbox"
						:checked="store.layout.titleBlock"
						@change="setTitleBlock"
					/>
					Title block
				</label>
				<label class="flex items-center gap-1 text-[11px] text-ink-2">
					<input
						type="checkbox"
						:checked="store.layout.pageNumbers"
						@change="setPageNumbers"
					/>
					Page numbers
				</label>
			</div>
			<button class="btn mt-1.5 w-full text-[11px]" @click="actions.print()">
				Print / Save as PDF
			</button>
			<button
				class="btn mt-1 w-full text-[11px]"
				title="Render a WAV offline, as a mix or one file per part"
				@click="ui.openOverlay('wav')"
			>
				Export WAV
			</button>
		</section>

		<!-- What the next keystroke writes -->
		<section class="min-w-[13rem] lg:min-w-0">
			<h2 class="stamp mb-1.5">Next note</h2>

			<div
				role="radiogroup"
				aria-label="Note length"
				class="grid grid-cols-3 gap-1"
			>
				<button
					v-for="(d, i) in DURATION_NAMES"
					:key="d.value"
					ref="durationButtons"
					role="radio"
					:aria-checked="store.selectedDuration === d.value"
					:aria-label="d.name"
					:tabindex="store.selectedDuration === d.value ? 0 : -1"
					class="flex flex-col items-center gap-0.5 rounded-[3px] border py-1"
					:class="
						store.selectedDuration === d.value
							? 'border-ink bg-ink text-paper'
							: 'border-rule-2 bg-paper hover:border-ink-3'
					"
					@click="store.setDuration(d.value)"
					@keydown="onDurationKeys($event, i)"
				>
					<span class="numeral text-[12px] font-semibold leading-none">
						{{ d.short }}
					</span>
					<kbd
						class="keycap h-4 min-w-4 border-0 bg-transparent px-0 text-[9px]"
						:class="
							store.selectedDuration === d.value
								? 'text-paper/70'
								: 'text-ink-3'
						"
					>
						{{ onTab ? `⇧${d.key}` : d.key }}
					</kbd>
				</button>
			</div>

			<!-- Wraps rather than clips: the rail is dragged to whatever width suits
			     the piece, and Delete is not the control to push off the edge. -->
			<div class="mt-1.5 flex flex-wrap gap-1">
				<button
					class="btn flex-1"
					:aria-pressed="store.dotted"
					:class="store.dotted ? 'btn-ink' : ''"
					@click="store.toggleDot()"
				>
					Dotted <kbd class="keycap">.</kbd>
				</button>
				<button class="btn flex-1" @click="store.insertRest()">
					Rest <kbd class="keycap">R</kbd>
				</button>
				<button
					class="btn btn-danger btn-icon"
					aria-label="Delete the selected note"
					@click="store.deleteAtCursor()"
				>
					<Trash2 class="h-3.5 w-3.5" />
				</button>
			</div>
		</section>

		<!-- Expression: marks on the note under the cursor. Drums have no
		     written pitch to tie, so the block is absent on a kit part. -->
		<section v-if="!isDrumPart" class="min-w-[13rem] lg:min-w-0">
			<h2 class="stamp mb-1.5">Expression</h2>
			<template v-if="expressionEvent">
				<label class="block">
					<span class="field-label">Dynamic</span>
					<select
						:value="expressionEvent?.dynamic ?? ''"
						class="field w-full text-[12px]"
						aria-label="Dynamic on the selected note"
						@change="setDynamic"
					>
						<option value="">No dynamic</option>
						<option v-for="dynamic in DYNAMICS" :key="dynamic" :value="dynamic">
							{{ dynamic }}
						</option>
					</select>
				</label>

				<div
					role="group"
					aria-label="Articulations on the selected note"
					class="mt-1.5 flex flex-wrap gap-1"
				>
					<button
						v-for="articulation in ARTICULATION_NAMES"
						:key="articulation.value"
						class="chip flex-1 justify-center"
						:aria-pressed="
							store.currentArticulations.includes(articulation.value)
						"
						:title="`Add or remove ${articulation.label.toLowerCase()} on this note`"
						@click="toggleArticulation(articulation.value)"
					>
						{{ articulation.label }}
					</button>
				</div>

				<div class="mt-1.5 flex gap-1">
					<button
						class="btn flex-1"
						:aria-pressed="store.hasTie"
						:disabled="!canTie"
						:title="
							store.hasTie
								? 'Take the tie off this note'
								: 'Hold this note into the next one'
						"
						@click="store.toggleTie()"
					>
						Tie
					</button>
					<button
						class="btn flex-1"
						:aria-pressed="store.hasSlur"
						:disabled="!canSlur"
						:title="
							store.hasSlur
								? 'Clear the slur on this note'
								: 'Draw a slur to the next note'
						"
						@click="toggleSlur()"
					>
						Slur
					</button>
				</div>
			</template>
			<p v-else class="text-[11px] leading-snug text-ink-3">
				Select a note to write a dynamic, articulation, tie or slur.
			</p>
		</section>

		<!-- Charts: chord symbols on the note, and the chart view. -->
		<section v-if="!isDrumPart" class="min-w-[13rem] lg:min-w-0">
			<div class="mb-1.5 flex items-center justify-between gap-2">
				<h2 class="stamp">Charts</h2>
				<button
					class="btn btn-quiet h-6 px-1.5 text-[10.5px]"
					title="Open the chord chart and lead-sheet view"
					@click="ui.openOverlay('chart')"
				>
					Chart view
				</button>
			</div>
			<label class="block">
				<span class="field-label">Chord at this note</span>
				<input
					:value="chordDisplay"
					class="field w-full text-[12px]"
					placeholder="Cmaj7, D/F♯, N.C."
					aria-label="Chord symbol on the selected note"
					:disabled="!store.currentEvent"
					@change="commitChord"
					@keydown.enter.prevent="commitChord"
				/>
			</label>
			<div class="mt-1 flex gap-1">
				<button
					class="btn flex-1 text-[11px]"
					:disabled="
						!store.currentEvent || (store.currentEvent.notes.length ?? 0) < 2
					"
					title="Name the notes on this event and write the symbol"
					@click="store.detectChord()"
				>
					Name from notes
				</button>
				<button
					class="btn btn-quiet text-[11px]"
					:disabled="!store.currentChord"
					title="Clear the chord symbol on this note"
					@click="store.setChord('')"
				>
					Clear
				</button>
			</div>
			<p class="mt-1 text-[10.5px] leading-snug text-ink-3">
				Stored at concert pitch. The chart transposes with the part; the symbol
				is a text label and does not change playback.
			</p>
		</section>

		<!-- MIDI keyboards -->
		<section class="min-w-[13rem] lg:min-w-0">
			<div class="mb-1.5 flex items-center justify-between gap-2">
				<h2 class="stamp">MIDI in</h2>
				<span v-if="midi.listening" class="flex items-center gap-1">
					<span class="text-[10px] text-ink-3">listening</span>
					<button
						class="btn btn-quiet btn-icon h-5 w-5"
						aria-label="Look for MIDI devices again"
						title="Look again — for a keyboard that is plugged in but not listed"
						@click="refreshDevices()"
					>
						<RefreshCw
							class="h-3 w-3"
							:class="refreshing ? 'animate-spin' : ''"
						/>
					</button>
				</span>
			</div>

			<p v-if="midi.status === 'unsupported'" class="text-[11.5px] text-ink-3">
				This browser has no MIDI support. Chrome or Edge over https can see your
				keyboard.
			</p>

			<template v-else-if="!midi.listening">
				<button
					class="btn h-auto min-h-[1.85rem] w-full py-1 whitespace-normal"
					:disabled="midi.status === 'asking'"
					@click="midi.connect()"
				>
					<Piano class="h-3.5 w-3.5" />
					{{ midi.status === "asking" ? "Asking…" : "Connect a MIDI keyboard" }}
				</button>
				<p
					v-if="midi.status === 'blocked'"
					class="mt-1.5 text-[11.5px] text-ink-3"
				>
					The browser refused MIDI access. Allow it for this site, then try
					again.
				</p>
			</template>

			<template v-else>
				<p
					v-if="midi.connectedDevices.length === 0"
					class="text-[11.5px] text-ink-3"
				>
					Nothing plugged in yet. Connect a keyboard and it appears here — or
					press the refresh button above if one already is.
				</p>
				<ul v-else class="space-y-0.5">
					<li v-for="device in midi.connectedDevices" :key="device.id">
						<button
							class="flex w-full items-center gap-2 rounded-[3px] border border-rule-2 bg-paper px-2 py-1 text-left"
							:aria-pressed="listening(device.id)"
							:title="
								listening(device.id)
									? 'Listening — click to mute this device'
									: 'Muted — click to listen to this device'
							"
							@click="midi.toggleDevice(device.id)"
						>
							<span
								class="h-1.5 w-1.5 shrink-0 rounded-full"
								:class="listening(device.id) ? 'bg-saffron' : 'bg-rule-2'"
							/>
							<span class="min-w-0 flex-1">
								<span
									class="block truncate text-[12.5px] font-medium"
									:class="listening(device.id) ? '' : 'text-ink-3 line-through'"
								>
									{{ device.name }}
								</span>
								<span
									v-if="device.manufacturer"
									class="block truncate text-[10.5px] text-ink-3"
								>
									{{ device.manufacturer }}
								</span>
							</span>
						</button>
					</li>
				</ul>

				<p class="mt-1.5 flex items-baseline gap-2 text-[11.5px]">
					<span class="text-ink-3">Playing</span>
					<span class="numeral min-w-0 flex-1 truncate font-medium">
						{{ heldNames || midi.lastNote || "—" }}
					</span>
					<span
						v-if="chordName"
						class="shrink-0 rounded-[3px] bg-plate px-1 py-px text-[10.5px] font-medium text-ink-2"
					>
						{{ chordName }}
					</span>
				</p>

				<div class="mt-1.5 flex flex-wrap items-center gap-1.5">
					<button
						class="chip flex-1 justify-center"
						:aria-pressed="midi.monitor"
						:title="
							midi.monitor
								? 'Notes you play are sounded by the app'
								: 'Notes you play are silent'
						"
						@click="midi.toggleMonitor()"
					>
						<component :is="midi.monitor ? Volume2 : VolumeX" class="h-3 w-3" />
						{{ midi.monitor ? "Sounding" : "Silent" }}
					</button>

					<div class="flex items-center gap-1">
						<button
							class="btn btn-icon"
							:disabled="midi.octaveShift <= -3"
							aria-label="Write an octave lower"
							@click="midi.shiftOctave(-1)"
						>
							<Minus class="h-3 w-3" />
						</button>
						<span
							class="numeral w-[3.5rem] text-center text-[11px] text-ink-3"
							aria-live="polite"
						>
							{{ octaveLabel }}
						</span>
						<button
							class="btn btn-icon"
							:disabled="midi.octaveShift >= 3"
							aria-label="Write an octave higher"
							@click="midi.shiftOctave(1)"
						>
							<Plus class="h-3 w-3" />
						</button>
					</div>
				</div>

				<button
					class="btn mt-1.5 w-full"
					:aria-pressed="midi.recording"
					:class="midi.recording ? 'btn-danger btn-ink' : ''"
					@click="midi.toggleRecording()"
				>
					<Circle
						class="h-3 w-3"
						:class="midi.recording ? 'animate-pulse fill-current' : ''"
					/>
					{{
						midi.countingIn
							? "Counting in…"
							: midi.recording
								? `Stop — ${midi.takeCount} ${midi.takeCount === 1 ? "note" : "notes"}`
								: "Record a take"
					}}
				</button>

				<!-- The take card: the reading the app made, kept revisable. The raw
				     performance is still held, so a wrong guess is a click here
				     rather than a replay. -->
				<div
					v-if="midi.lastTake && !midi.recording"
					class="mt-1.5 space-y-1.5 rounded-md border border-rule-2 p-1.5"
				>
					<p class="text-[11.5px] text-ink-2">
						Take read as <span class="numeral">{{ midi.takeSummary }}</span
						>.
					</p>

					<label class="block">
						<span class="field-label">Re-read as</span>
						<select
							:value="midi.lastTake.grid"
							class="field w-full"
							aria-label="Re-read the take on another grid"
							@change="
								midi.rereadTake(
									gridSetting(($event.target as HTMLSelectElement).value),
								)
							"
						>
							<option value="auto">Whatever was played</option>
							<option :value="8">Eighth notes</option>
							<option :value="12">Triplet eighths (swing)</option>
							<option :value="16">Sixteenth notes</option>
							<option :value="32">Thirty-second notes</option>
						</select>
					</label>

					<div v-if="midi.lastTake.tempoDetected" class="flex gap-1.5">
						<button
							class="chip flex-1 justify-center"
							title="The tempo was guessed — was it read twice too fast?"
							@click="midi.scaleTakeTempo(0.5)"
						>
							Half tempo
						</button>
						<button
							class="chip flex-1 justify-center"
							title="The tempo was guessed — was it read twice too slow?"
							@click="midi.scaleTakeTempo(2)"
						>
							Double tempo
						</button>
					</div>

					<div class="flex gap-1.5">
						<button
							class="chip flex-1 justify-center"
							:aria-pressed="midi.auditioning"
							title="Play back what you actually played, raw timing and all"
							@click="midi.auditionTake()"
						>
							{{ midi.auditioning ? "Stop" : "Hear the take" }}
						</button>
						<button
							class="chip flex-1 justify-center"
							title="Remove this take from the score and record again"
							@click="midi.retryTake()"
						>
							Retry
						</button>
						<button
							class="chip flex-1 justify-center"
							title="Close this card; the notation stays"
							@click="midi.keepTake()"
						>
							Keep
						</button>
					</div>
				</div>

				<div class="mt-1.5 flex items-center gap-1.5">
					<button
						class="chip flex-1 justify-center"
						:aria-pressed="midi.click"
						:disabled="midi.recording"
						:title="
							midi.click
								? 'A click plays under the take and defines its beats'
								: 'The take starts on your first note'
						"
						@click="midi.toggleClick()"
					>
						<Timer class="h-3 w-3" />
						{{ midi.click ? "Click" : "No click" }}
					</button>
					<select
						:value="midi.countInBars"
						class="field w-[6.6rem]"
						:disabled="!midi.click || midi.recording"
						aria-label="Count-in"
						@change="
							midi.setCountInBars(
								Number(($event.target as HTMLSelectElement).value),
							)
						"
					>
						<option :value="0">No count-in</option>
						<option :value="1">1 bar in</option>
						<option :value="2">2 bars in</option>
						<option :value="4">4 bars in</option>
					</select>
				</div>

				<!-- With the click on, the tempo is a promise rather than a guess, so
				     the speed lives here where the promise is made — nudged, tapped
				     in, or rehearsed against before a take is armed. -->
				<div v-if="midi.click" class="mt-1.5">
					<span class="field-label">Click speed</span>
					<div class="flex items-center gap-1">
						<button
							class="btn btn-icon"
							:disabled="midi.recording"
							aria-label="Slower click"
							@click="midi.setClickTempo(store.score.tempo - 5)"
						>
							<Minus class="h-3 w-3" />
						</button>
						<span class="numeral w-[3.9rem] shrink-0 text-center text-[11px]">
							♩= {{ store.score.tempo }}
						</span>
						<button
							class="btn btn-icon"
							:disabled="midi.recording"
							aria-label="Faster click"
							@click="midi.setClickTempo(store.score.tempo + 5)"
						>
							<Plus class="h-3 w-3" />
						</button>
						<button
							class="chip min-w-0 flex-1 justify-center"
							:aria-pressed="midi.tappingTempo"
							:disabled="midi.recording"
							title="Tap any pad at the speed you want; the click follows"
							@click="midi.beginTapTempo()"
						>
							{{ midi.tappingTempo ? "Tapping…" : "Tap the speed" }}
						</button>
					</div>
					<button
						class="chip mt-1 w-full justify-center"
						:aria-pressed="midi.rehearsing"
						:disabled="midi.recording"
						title="Run the click without recording, to settle in first"
						@click="midi.toggleRehearse()"
					>
						<Timer class="h-3 w-3" />
						{{ midi.rehearsing ? "Stop the click" : "Hear the click" }}
					</button>
				</div>

				<label class="mt-1.5 block">
					<span class="field-label">Quantize to</span>
					<select
						:value="midi.grid"
						class="field w-full"
						@change="
							midi.setGrid(
								gridSetting(($event.target as HTMLSelectElement).value),
							)
						"
					>
						<option value="auto">Whatever was played</option>
						<option :value="8">Eighth notes</option>
						<option :value="12">Triplet eighths (swing)</option>
						<option :value="16">Sixteenth notes</option>
						<option :value="32">Thirty-second notes</option>
					</select>
				</label>

				<label class="mt-1.5 block">
					<span class="field-label">Input latency</span>
					<span class="flex items-center gap-2">
						<input
							type="range"
							min="0"
							max="250"
							step="5"
							:value="midi.latencyMs"
							class="min-w-0 flex-1 accent-ink"
							aria-label="Input latency in milliseconds"
							@input="
								midi.setLatencyMs(
									Number(($event.target as HTMLInputElement).value),
								)
							"
						/>
						<span
							class="numeral w-[3.4rem] shrink-0 text-right text-[11px] text-ink-3"
						>
							{{ midi.latencyMs }} ms
						</span>
					</span>
				</label>

				<button
					class="btn mt-1 w-full"
					:aria-pressed="midi.calibrating"
					:disabled="midi.recording"
					:title="
						midi.calibrating
							? 'Tap any pad on each click beat'
							: 'Play the click and measure the latency from your tapping'
					"
					@click="
						midi.calibrating
							? midi.cancelCalibration()
							: midi.calibrateLatency()
					"
				>
					{{
						midi.calibrating
							? "Tap along with the click…"
							: "Measure by tapping along"
					}}
				</button>

				<details class="mt-1.5">
					<summary
						class="cursor-pointer list-none text-[11.5px] text-ink-3 select-none hover:text-ink-2"
					>
						Routing &amp; control
					</summary>

					<div class="mt-1.5 space-y-1.5">
						<label class="block">
							<span class="field-label">Listen on channel</span>
							<select
								:value="midi.channelFilter"
								class="field w-full"
								@change="
									midi.setChannelFilter(
										Number(($event.target as HTMLSelectElement).value),
									)
								"
							>
								<option :value="0">Every channel</option>
								<option v-for="n in 16" :key="n" :value="n">
									Channel {{ n }}
								</option>
							</select>
						</label>

						<label class="block">
							<span class="field-label">Play through</span>
							<select
								:value="midi.outputId ?? ''"
								class="field w-full"
								@change="
									midi.setOutput(
										($event.target as HTMLSelectElement).value || null,
									)
								"
							>
								<option value="">This computer</option>
								<option
									v-for="device in midi.connectedOutputs"
									:key="device.id"
									:value="device.id"
								>
									{{ device.name }}
								</option>
							</select>
							<span
								v-if="!midi.outputId && midi.connectedOutputs.length === 0"
								class="mt-1 block text-[10.5px] leading-snug text-ink-3"
							>
								No MIDI output is plugged in.
							</span>
						</label>

						<!-- Outside the label above: a button inside one would also
						     activate the select it labels. -->
						<div v-if="midi.outputId">
							<button
								class="chip w-full justify-center"
								:aria-pressed="midi.alsoLocal"
								@click="midi.toggleAlsoLocal()"
							>
								<component
									:is="midi.alsoLocal ? Volume2 : VolumeX"
									class="h-3 w-3"
								/>
								{{ midi.alsoLocal ? "Sounding here too" : "Module only" }}
							</button>
							<span class="mt-1 block text-[10.5px] leading-snug text-ink-3">
								Both the score and the notes you play go to the module.
								{{
									midi.alsoLocal
										? "The built-in sounds play along with it."
										: "The built-in sounds stay quiet."
								}}
							</span>

							<label class="mt-1.5 block">
								<span class="field-label">Output latency</span>
								<span class="flex items-center gap-2">
									<input
										type="range"
										min="0"
										max="250"
										step="5"
										:value="midi.outputLatencyMs"
										class="min-w-0 flex-1 accent-ink"
										aria-label="Output latency in milliseconds"
										@input="
											midi.setOutputLatency(
												Number(($event.target as HTMLInputElement).value),
											)
										"
									/>
									<span
										class="numeral w-[3.4rem] shrink-0 text-right text-[11px] text-ink-3"
									>
										{{ midi.outputLatencyMs }} ms
									</span>
								</span>
								<span class="mt-1 block text-[10.5px] leading-snug text-ink-3">
									How long this module takes to answer. The score is sent that
									much earlier so it lands on the beat.
								</span>
							</label>
						</div>

						<div>
							<span class="field-label">Pedal or knob</span>
							<div class="flex items-center gap-1.5">
								<select
									v-model="learnAction"
									class="field min-w-0 flex-1"
									aria-label="What the pedal or knob should do"
								>
									<option
										v-for="action in CC_ACTIONS"
										:key="action.id"
										:value="action.id"
									>
										{{ action.label }}
									</option>
								</select>
								<button
									class="btn shrink-0"
									:class="midi.learning ? 'btn-ink' : ''"
									@click="midi.learn(midi.learning ? null : learnAction)"
								>
									{{ midi.learning ? "Press it…" : "Learn" }}
								</button>
							</div>
							<ul v-if="bindings.length" class="mt-1 flex flex-wrap gap-1">
								<li v-for="binding in bindings" :key="binding.controller">
									<button
										class="chip"
										:title="`Stop CC ${binding.controller} doing this`"
										@click="midi.unbind(binding.controller)"
									>
										CC{{ binding.controller }} · {{ binding.label }}
										<X class="h-3 w-3" />
									</button>
								</li>
							</ul>
						</div>
					</div>
				</details>

				<button
					class="btn mt-1.5 w-full"
					:aria-pressed="midi.stepEntry"
					:class="midi.stepEntry ? 'btn-ink' : ''"
					:disabled="midi.recording"
					@click="midi.toggleStepEntry()"
				>
					{{ midi.stepEntry ? "Writing hits" : "Listening only" }}
				</button>
				<button class="btn btn-quiet mt-1 w-full" @click="midi.disconnect()">
					Stop listening
				</button>
			</template>
		</section>
	</aside>
</template>
