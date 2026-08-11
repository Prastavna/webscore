<script setup lang="ts">
import {
	Accidental,
	Beam,
	Dot,
	Formatter,
	GhostNote,
	GraceNote,
	GraceNoteGroup,
	Renderer,
	Stave,
	StaveConnector,
	StaveNote,
	type StemmableNote,
	TabNote,
	TabStave,
	Tremolo,
	Tuplet,
	Voice,
} from "vexflow";
// Renders the whole score with VexFlow into systems that wrap to the
// container width. Notation stave per part, plus a linked tab stave for
// fretted instruments. Maintains hit boxes for click-to-select and a
// tick -> x map for the playhead overlay.
import {
	computed,
	nextTick,
	onBeforeUnmount,
	onMounted,
	ref,
	watch,
} from "vue";

import { MOD } from "@/composables/useCommands";
import { getDrum, getInstrument } from "@/core/instruments";
import {
	PPQ,
	type ScoreEvent,
	eventStartTicks,
	eventTicks,
	measureTicks,
	sliceMeasures,
} from "@/core/model";
import { midiToVexKey, vexKeySignature } from "@/core/pitch";
import { useScoreStore } from "@/stores/score";
import { useUiStore } from "@/stores/ui";

const store = useScoreStore();
const ui = useUiStore();
const container = ref<HTMLDivElement>();
const sheet = ref<HTMLDivElement>();
const playheadStyle = ref<Record<string, string> | null>(null);
const caretStyle = ref<Record<string, string> | null>(null);

const isEmpty = computed(() =>
	store.score.parts.every((part) => part.events.length === 0),
);

const MARGIN_X = 16;
const NOTATION_H = 110;
const TAB_H = 120;
const SYSTEM_GAP = 24;

interface EventBox {
	partIndex: number;
	eventIndex: number;
	x: number;
	y0: number;
	y1: number;
}
interface MeasureBox {
	partIndex: number;
	measureIndex: number;
	x0: number;
	x1: number;
	y0: number;
	y1: number;
	appendIndex: number; // cursor position for clicks on empty space
}
interface TickSpan {
	startTick: number;
	endTick: number;
	x0: number;
	x1: number;
	y0: number;
	y1: number;
}

let eventBoxes: EventBox[] = [];
let measureBoxes: MeasureBox[] = [];
let tickSpans: TickSpan[] = [];

// Rubric red: the colour reserved for "where you are". Ink for everything the
// engraver would have punched, grey for the parts you are not editing.
const RUBRIC = "#c1272d";
const INK_MUTED = "#6a717c";
const SELECTED_STYLE = { fillStyle: RUBRIC, strokeStyle: RUBRIC };

function restKey(clef: string): string {
	return clef === "bass" ? "d/3" : "b/4";
}

function buildStaveNote(
	event: ScoreEvent,
	clef: string,
	isDrums: boolean,
	displayTranspose: number,
	keyFifths: number,
): StaveNote {
	let keys: string[];
	let accidentals: (string | undefined)[] = [];
	if (event.rest || event.notes.length === 0) {
		keys = [restKey(clef)];
	} else if (isDrums) {
		keys = event.notes.map((n) => {
			const drum = getDrum(n.drum ?? "snare");
			return drum.notehead ? `${drum.staffKey}/x2` : drum.staffKey;
		});
	} else {
		const mapped = event.notes.map((n) =>
			midiToVexKey(n.midi + displayTranspose, keyFifths),
		);
		keys = mapped.map((m) => m.key);
		accidentals = mapped.map((m) => m.accidental);
	}
	const isRest = event.rest || event.notes.length === 0;
	const note = new StaveNote({
		keys,
		duration: event.duration + (isRest ? "r" : ""),
		clef: clef === "percussion" ? "treble" : clef,
		autoStem: true,
	});
	accidentals.forEach((acc, i) => {
		if (acc) note.addModifier(new Accidental(acc), i);
	});
	if (event.dotted) Dot.buildAndAttach([note], { all: true });
	// A roll blurs into slashes on the stem rather than a run of noteheads.
	if (event.tremolo && !isRest) {
		note.addModifier(new Tremolo(event.tremolo), 0);
	}
	// Flams and drags: small slashed notes leaning into the main one.
	if (event.graceNotes?.length && !isRest) {
		const graces = event.graceNotes.map((n) => {
			let key: string;
			if (isDrums) {
				const drum = getDrum(n.drum ?? "snare");
				key = drum.notehead ? `${drum.staffKey}/x2` : drum.staffKey;
			} else {
				key = midiToVexKey(n.midi + displayTranspose, keyFifths).key;
			}
			return new GraceNote({
				keys: [key],
				duration: "8",
				slash: true,
				clef: clef === "percussion" ? "treble" : clef,
			});
		});
		const group = new GraceNoteGroup(graces, true);
		if (graces.length > 1) group.beamNotes();
		note.addModifier(group, 0);
	}
	return note;
}

/**
 * Bracket runs of triplet events that add up to whole beats. An incomplete
 * run — the take was edited mid-bracket — is left unbracketed rather than
 * drawn as a lie about where the beat is.
 */
function buildTuplets(
	slice: { event: ScoreEvent }[],
	staveNotes: StaveNote[],
): Tuplet[] {
	const tuplets: Tuplet[] = [];
	let group: StaveNote[] = [];
	let groupTicks = 0;
	slice.forEach(({ event }, i) => {
		if (event.triplet) {
			group.push(staveNotes[i]);
			groupTicks += eventTicks(event);
			if (groupTicks % PPQ === 0) {
				tuplets.push(new Tuplet(group, { numNotes: 3, notesOccupied: 2 }));
				group = [];
				groupTicks = 0;
			}
		} else {
			group = [];
			groupTicks = 0;
		}
	});
	return tuplets;
}

function buildTabNote(event: ScoreEvent): TabNote | GhostNote {
	if (event.rest || event.notes.length === 0) {
		return new GhostNote(event.duration);
	}
	return new TabNote({
		positions: event.notes.map((n) => ({
			str: n.string ?? 3,
			fret: String(n.fret ?? 0),
		})),
		duration: event.duration,
	});
}

function render() {
	const el = container.value;
	if (!el) return;
	el.innerHTML = "";
	eventBoxes = [];
	measureBoxes = [];
	tickSpans = [];

	const score = store.score;
	const width = Math.max(360, el.clientWidth);
	const usable = width - MARGIN_X * 2;
	const measuresPerSystem = Math.max(1, Math.floor(usable / 300));
	const measureW = Math.floor(usable / measuresPerSystem);

	// Slice each part into measures, keeping flat event indices; pad all
	// parts to the same count plus one empty measure to append into.
	const partMeasures = score.parts.map((part) => {
		const slices = sliceMeasures(part.events, score.timeSig);
		let idx = 0;
		return slices.map((events) =>
			events.map((event) => ({ event, index: idx++ })),
		);
	});
	const measureCount = Math.max(1, ...partMeasures.map((m) => m.length)) + 1;
	for (const m of partMeasures) {
		while (m.length < measureCount) m.push([]);
	}

	const partHeights = score.parts.map((part) =>
		getInstrument(part.instrumentId).strings ? NOTATION_H + TAB_H : NOTATION_H,
	);
	const systemHeight = partHeights.reduce((a, b) => a + b, 0) + SYSTEM_GAP;
	const systemCount = Math.ceil(measureCount / measuresPerSystem);
	const totalHeight = systemCount * systemHeight + 40;

	const renderer = new Renderer(el, Renderer.Backends.SVG);
	renderer.resize(width, totalHeight);
	const ctx = renderer.getContext();

	const mTicks = measureTicks(score.timeSig);
	const partStartTicks = score.parts.map((p) => eventStartTicks(p.events));

	for (let sys = 0; sys < systemCount; sys++) {
		const firstMeasure = sys * measuresPerSystem;
		const lastMeasure = Math.min(
			firstMeasure + measuresPerSystem,
			measureCount,
		);
		const sysY = 10 + sys * systemHeight;

		const systemStaves: Stave[] = [];

		let partY = sysY;
		score.parts.forEach((part, partIndex) => {
			const instr = getInstrument(part.instrumentId);
			const hasTab = !!instr.strings;
			const isDrums = instr.clef === "percussion";

			if (sys === 0) {
				ctx.save();
				ctx.setFont("IBM Plex Sans, system-ui", 11, "normal");
				ctx.setFillStyle(
					partIndex === store.cursor.partIndex ? RUBRIC : INK_MUTED,
				);
				ctx.fillText(part.name, MARGIN_X, partY + 14);
				ctx.restore();
			}

			for (let m = firstMeasure; m < lastMeasure; m++) {
				const x = MARGIN_X + (m - firstMeasure) * measureW;
				const stave = new Stave(x, partY + 20, measureW);
				if (m === firstMeasure) {
					stave.addClef(instr.clef);
					if (!isDrums) {
						stave.addKeySignature(vexKeySignature(score.keyFifths));
					}
				}
				if (m === 0) {
					stave.addTimeSignature(
						`${score.timeSig.beats}/${score.timeSig.beatValue}`,
					);
				}
				stave.setContext(ctx).draw();
				if (m === firstMeasure) systemStaves.push(stave);

				let tabStave: TabStave | null = null;
				if (hasTab) {
					tabStave = new TabStave(x, partY + NOTATION_H, measureW, {
						numLines: instr.strings?.length ?? 6,
					});
					if (m === firstMeasure) tabStave.addClef("tab");
					tabStave.setContext(ctx).draw();
				}

				const slice = partMeasures[partIndex][m];
				const y0 = partY;
				const y1 = partY + partHeights[partIndex];
				measureBoxes.push({
					partIndex,
					measureIndex: m,
					x0: x,
					x1: x + measureW,
					y0,
					y1,
					appendIndex:
						slice.length > 0
							? slice[slice.length - 1].index + 1
							: part.events.length,
				});

				if (slice.length === 0) {
					// Whole-measure rest.
					const rest = new StaveNote({
						keys: [restKey(instr.clef)],
						duration: "wr",
						clef: instr.clef === "percussion" ? "treble" : instr.clef,
					});
					const voice = new Voice({
						numBeats: score.timeSig.beats,
						beatValue: score.timeSig.beatValue,
					});
					voice.setMode(Voice.Mode.SOFT);
					voice.addTickables([rest]);
					new Formatter()
						.joinVoices([voice])
						.format([voice], measureW - (stave.getNoteStartX() - x) - 20);
					voice.draw(ctx, stave);
					continue;
				}

				const staveNotes = slice.map(({ event, index }) => {
					const note = buildStaveNote(
						event,
						instr.clef,
						isDrums,
						instr.displayTranspose,
						score.keyFifths,
					);
					const selected =
						partIndex === store.cursor.partIndex &&
						index === store.cursor.eventIndex;
					if (selected) note.setStyle(SELECTED_STYLE);
					return note;
				});
				// Before formatting: the bracket rescales its notes' ticks, which is
				// what makes three triplet eighths take one beat of width.
				const tuplets = buildTuplets(slice, staveNotes);
				const voice = new Voice({
					numBeats: score.timeSig.beats,
					beatValue: score.timeSig.beatValue,
				});
				voice.setMode(Voice.Mode.SOFT);
				voice.addTickables(staveNotes);

				let tabVoice: Voice | null = null;
				let tabNotes: (TabNote | GhostNote)[] = [];
				if (hasTab && tabStave) {
					tabNotes = slice.map(({ event, index }) => {
						const note = buildTabNote(event);
						const selected =
							partIndex === store.cursor.partIndex &&
							index === store.cursor.eventIndex;
						if (selected && note instanceof TabNote) {
							note.setStyle(SELECTED_STYLE);
						}
						return note;
					});
					tabVoice = new Voice({
						numBeats: score.timeSig.beats,
						beatValue: score.timeSig.beatValue,
					});
					tabVoice.setMode(Voice.Mode.SOFT);
					tabVoice.addTickables(tabNotes);
				}

				const formatter = new Formatter();
				formatter.joinVoices([voice]);
				if (tabVoice) formatter.joinVoices([tabVoice]);
				const formatWidth = measureW - (stave.getNoteStartX() - x) - 20;
				formatter.format(
					tabVoice ? [voice, tabVoice] : [voice],
					Math.max(40, formatWidth),
				);

				const beams = Beam.generateBeams(
					staveNotes.filter(
						(n, i) => !slice[i].event.rest && slice[i].event.notes.length > 0,
					) as StemmableNote[],
				);
				voice.draw(ctx, stave);
				for (const beam of beams) beam.setContext(ctx).draw();
				for (const tuplet of tuplets) tuplet.setContext(ctx).draw();
				if (tabVoice && tabStave) tabVoice.draw(ctx, tabStave);

				slice.forEach(({ index }, i) => {
					eventBoxes.push({
						partIndex,
						eventIndex: index,
						x: staveNotes[i].getAbsoluteX(),
						y0,
						y1,
					});
				});

				// Playhead spans (first part only, spanning the whole system).
				if (partIndex === 0) {
					const starts = partStartTicks[0];
					const first = slice[0].index;
					const last = slice[slice.length - 1].index;
					tickSpans.push({
						startTick: starts[first] ?? m * mTicks,
						endTick: starts[last + 1] ?? (m + 1) * mTicks,
						x0: staveNotes[0].getAbsoluteX(),
						x1: x + measureW,
						y0: sysY,
						y1: sysY + systemHeight - SYSTEM_GAP,
					});
				}
			}
			partY += partHeights[partIndex];
		});

		// Connect the system's staves with a left line.
		if (systemStaves.length > 1) {
			const connector = new StaveConnector(
				systemStaves[0],
				systemStaves[systemStaves.length - 1],
			);
			connector.setType("singleLeft").setContext(ctx).draw();
		}
	}

	updateCaret();
}

/**
 * The insertion caret, drawn as an overlay rather than into the SVG. It marks
 * where you are, which is a fact about the editor and not about the music — so
 * it must not end up on the printed page.
 */
function updateCaret() {
	caretStyle.value = null;
	const part = store.currentPart;
	if (!part) return;
	if (store.cursor.eventIndex < part.events.length) return;

	let x: number;
	let y0: number;
	let y1: number;
	const boxes = eventBoxes.filter(
		(b) => b.partIndex === store.cursor.partIndex,
	);
	if (boxes.length > 0) {
		const last = boxes[boxes.length - 1];
		x = last.x + 26;
		y0 = last.y0 + 24;
		y1 = last.y1 - 12;
	} else {
		const box = measureBoxes.find(
			(b) => b.partIndex === store.cursor.partIndex && b.measureIndex === 0,
		);
		if (!box) return;
		x = box.x0 + 70;
		y0 = box.y0 + 24;
		y1 = box.y1 - 12;
	}
	caretStyle.value = {
		left: `${x}px`,
		top: `${y0}px`,
		height: `${y1 - y0}px`,
	};
}

function onClick(e: MouseEvent) {
	const el = container.value;
	if (!el) return;
	const rect = el.getBoundingClientRect();
	const x = e.clientX - rect.left;
	const y = e.clientY - rect.top + el.scrollTop;

	const measure = measureBoxes.find(
		(b) => x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1,
	);
	if (!measure) return;

	const candidates = eventBoxes.filter(
		(b) =>
			b.partIndex === measure.partIndex &&
			y >= b.y0 &&
			y <= b.y1 &&
			b.x >= measure.x0 &&
			b.x <= measure.x1,
	);
	if (candidates.length === 0) {
		store.setCursor(measure.partIndex, measure.appendIndex);
		return;
	}
	let best = candidates[0];
	for (const c of candidates) {
		if (Math.abs(c.x - x) < Math.abs(best.x - x)) best = c;
	}
	// Clicking well past the last note selects the append position.
	if (x > best.x + 30 && best.eventIndex === measure.appendIndex - 1) {
		store.setCursor(measure.partIndex, measure.appendIndex);
	} else {
		store.setCursor(best.partIndex, best.eventIndex);
	}
}

function updatePlayhead() {
	const tick = store.playbackTick;
	if (tick < 0) {
		playheadStyle.value = null;
		return;
	}
	const span = tickSpans.find((s) => tick >= s.startTick && tick < s.endTick);
	if (!span) return;
	const t =
		span.endTick > span.startTick
			? (tick - span.startTick) / (span.endTick - span.startTick)
			: 0;
	const x = span.x0 + t * (span.x1 - span.x0);
	playheadStyle.value = {
		left: `${x - 8}px`,
		top: `${span.y0}px`,
		height: `${span.y1 - span.y0}px`,
	};
}

let resizeObserver: ResizeObserver | null = null;
let renderQueued = false;
function queueRender() {
	if (renderQueued) return;
	renderQueued = true;
	requestAnimationFrame(() => {
		renderQueued = false;
		render();
	});
}

onMounted(() => {
	nextTick(render);
	resizeObserver = new ResizeObserver(queueRender);
	if (container.value) resizeObserver.observe(container.value);
});
onBeforeUnmount(() => resizeObserver?.disconnect());

watch(() => store.score, queueRender, { deep: true });
watch(() => store.cursor, queueRender, { deep: true });
watch(() => store.playbackTick, updatePlayhead);
// Escape from a dialog or a text field hands the keyboard back here.
watch(
	() => ui.focusScoreRequest,
	() => sheet.value?.focus(),
);
</script>

<template>
	<div class="relative flex min-h-0 flex-1 flex-col">
		<div
			id="score"
			ref="sheet"
			tabindex="0"
			role="group"
			aria-label="Score. Press A to G to write notes, arrow keys to move."
			class="sheet score-canvas relative flex-1 rounded-[3px] pb-6"
			@click="onClick"
		>
			<div ref="container" class="w-full cursor-text overflow-x-hidden"></div>

			<!-- The first thing a new score should tell you is what to press. -->
			<p
				v-if="isEmpty"
				class="pointer-events-none px-4 text-center text-[12px] text-ink-3 print:hidden"
			>
				Press
				<kbd class="keycap">A</kbd>–<kbd class="keycap">G</kbd>
				to write your first note, or
				<kbd class="keycap">{{ MOD }}</kbd
				><kbd class="keycap">K</kbd>
				to see everything WebScore can do.
			</p>
		</div>
		<div
			v-if="caretStyle"
			class="pointer-events-none absolute w-[2.5px] bg-rubric print:hidden"
			:style="caretStyle"
		></div>
		<div
			v-if="playheadStyle"
			class="pointer-events-none absolute w-0.5 bg-saffron print:hidden"
			:style="playheadStyle"
		></div>
	</div>
</template>
