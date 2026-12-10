<script setup lang="ts">
import {
	Accidental,
	Articulation,
	Barline,
	Beam,
	Curve,
	Dot,
	Formatter,
	GhostNote,
	GraceNote,
	GraceNoteGroup,
	Metrics,
	Renderer,
	type RenderContext,
	Stave,
	StaveConnector,
	StaveNote,
	StaveTie,
	Stem,
	type StemmableNote,
	TabNote,
	TabStave,
	TextDynamics,
	TickContext,
	Tremolo,
	Tuplet,
	Voice,
} from "vexflow";
// Renders the whole score with VexFlow into systems that wrap to the
// container width. Every staff of every part gets its own notation stave and
// its own event timeline; a fretted part's upper staff also gets a linked tab
// stave. Maintains hit boxes for click-to-select and a tick -> x map for the
// playhead overlay.
import {
	computed,
	nextTick,
	onBeforeUnmount,
	onMounted,
	ref,
	watch,
} from "vue";

import { MOD } from "@/composables/useCommands";
import { barCount } from "@/core/bars";
import { chordForDisplay } from "@/core/chord-symbol";
import { performanceMeasures } from "@/core/form";
import { getDrum, getInstrument, tuningFor } from "@/core/instruments";
import { voiceFor } from "@/core/kits";
import { layoutFor, pageDimensions, planPrintPages } from "@/core/layout";
import {
	PPQ,
	type Clef,
	type MeasureMark,
	type Score,
	type ScoreEvent,
	eventTicks,
	partEvents,
	sliceMeasures,
	staffVoices,
} from "@/core/model";
import { midiToVexKey, vexKeySignature, writtenKeyFifths } from "@/core/pitch";
import { player } from "@/core/playback";
import {
	DOUBLE_TAP_MS,
	DOUBLE_TAP_SLOP_PX,
	LONG_PRESS_MS,
	TAP_SLOP_PX,
	pitchFromStaffTap,
} from "@/core/touch";
import { registerFullRenderer } from "@/lib/render-bus";
import { useScoreStore } from "@/stores/score";
import { SCORE_PAGES_MIN_VIEWPORT, useSettingsStore } from "@/stores/settings";
import { useUiStore } from "@/stores/ui";

const store = useScoreStore();
const settings = useSettingsStore();
const ui = useUiStore();
const container = ref<HTMLDivElement>();
const sheet = ref<HTMLDivElement>();
const root = ref<HTMLDivElement>();
const pagedView = ref(false);
const wideEnough = ref(
	typeof window !== "undefined" &&
		window.innerWidth >= SCORE_PAGES_MIN_VIEWPORT,
);
const playheadStyle = ref<Record<string, string> | null>(null);
const caretStyle = ref<Record<string, string> | null>(null);

const isEmpty = computed(() =>
	store.score.parts.every((part) => partEvents(part).length === 0),
);

const scoreAriaLabel = computed(
	() =>
		`Score editor. ${store.currentPart?.name ?? "No part"}, bar ${
			store.score.pickup ? store.currentMeasure : store.currentMeasure + 1
		}. ${
			store.selectionLabel || "No range selected"
		}. Press A to G to write notes, arrow keys to move, question mark for the keyboard map.`,
);

const MARGIN_X = 16;
const NOTATION_H = 110;
const TAB_H = 120;
const SYSTEM_GAP = 24;
/** Breathing room between one part and the next inside a system. */
const PART_GAP = 18;
const LYRIC_LINE_H = 14;
/** Space reserved above each system for endings, jumps and text. */
const ANNOTATION_H = 84;
/** One stacked line of above-staff text. */
const ANNOTATION_ROW = 14;

interface EventBox {
	partIndex: number;
	staffIndex: number;
	voiceIndex: number;
	eventIndex: number;
	x: number;
	y0: number;
	y1: number;
}
interface MeasureBox {
	partIndex: number;
	staffIndex: number;
	measureIndex: number;
	x0: number;
	x1: number;
	y0: number;
	y1: number;
	/** Clef this staff is drawn in, for mapping a tap to a pitch. */
	clef: Clef;
	/** The stave's top line, from `Stave.getYForLine(0)`. */
	lineY: number;
	/** The distance between two staff lines. */
	lineSpacing: number;
	/** Cursor position for empty-space clicks, one per declared voice. */
	appendIndex: number[];
}
interface TickSpan {
	startTick: number;
	endTick: number;
	x0: number;
	x1: number;
	y0: number;
	y1: number;
}
/** Where one written measure sits on the page, for the performance playhead. */
interface MeasureGeometry {
	x0: number;
	x1: number;
	refX: number;
	y0: number;
	y1: number;
}
/** An ending bracket as the form sees it: first and last written bar. */
interface EndingRange {
	start: number;
	stop: number;
	number: number;
}
/** An event together with its index in its own voice's flat event list. */
interface IndexedEvent {
	event: ScoreEvent;
	index: number;
}

/**
 * A note as drawn, kept so ties and slurs can be drawn after every system is
 * laid out. `system` is what lets a mark that would cross a system break be
 * skipped rather than drawn through another staff.
 */
interface DrawnNote {
	note: StaveNote;
	system: number;
}

/** One voice's notes drawn inside a measure, ready to be formatted together. */
interface VoiceLayer {
	voiceIndex: number;
	slice: IndexedEvent[];
	staveNotes: StaveNote[];
	voice: Voice;
	beams: Beam[];
	tuplets: Tuplet[];
}

let eventBoxes: EventBox[] = [];
let measureBoxes: MeasureBox[] = [];
let tickSpans: TickSpan[] = [];
let drawnNotes = new Map<string, DrawnNote>();
/**
 * One-shot switch for output. The score normally draws only the systems near
 * the viewport; print and image export need every system in the DOM.
 */
let renderEverything = false;
/** Half a viewport of margin, so a scroll does not show a blank system first. */
const WINDOW_BUFFER_PX = 320;
let renderedFirstSystem = 0;
let renderedLastSystem = 0;
let lastSystemHeight = 0;
let lastMeasuresPerSystem = 1;
/** Top of each system in canvas coordinates; pages are not a linear grid. */
let systemTops: number[] = [];
/** Left edge of each system, for a two-page spread. */
let systemLefts: number[] = [];
/** CSS zoom currently applied to the score root. */
let viewScale = 1;
/** The scroll position a follow move asked for, so the reader's scroll is not mistaken for it. */
let lastFollowScrollTop: number | null = null;
let lastFollowScrollAt = 0;
/** Where following last left the page; a different value means the reader moved it. */
let lastFollowViewTop: number | null = null;

// Rubric red: the colour reserved for "where you are". Ink for everything the
// engraver would have punched, grey for the parts you are not editing.
const RUBRIC = "#c1272d";
const INK = "#16181d";
const INK_MUTED = "#5f6672";

/** Which event a drawn note belongs to, for cursor and selection styling. */
interface NotePoint {
	partIndex: number;
	staffIndex: number;
	voiceIndex: number;
	eventIndex: number;
}

function pointOf(note: NotePoint): NotePoint {
	return {
		partIndex: note.partIndex,
		staffIndex: note.staffIndex,
		voiceIndex: note.voiceIndex,
		eventIndex: note.eventIndex,
	};
}

/**
 * Tag a VexFlow note's SVG group with the event it draws.
 *
 * Cursor moves used to redraw the whole score because the selected note was
 * styled during layout. A data attribute lets the same note be restyled by a
 * class toggle, which is what makes a 96-bar score feel immediate to walk
 * through even though the engraving itself is expensive.
 */
function tagNote(note: StaveNote | TabNote, point: NotePoint): void {
	const el = note.getSVGElement() as SVGElement | undefined;
	if (!el) return;
	el.classList.add("vf-note");
	el.dataset.partIndex = String(point.partIndex);
	el.dataset.staffIndex = String(point.staffIndex);
	el.dataset.voiceIndex = String(point.voiceIndex);
	el.dataset.eventIndex = String(point.eventIndex);
}

/** Apply the cursor and selection classes without re-engraving. */
function updateEmphasis(): void {
	const root = container.value;
	if (!root) return;
	const cursor = store.cursor;
	root.querySelectorAll<SVGElement>(".vf-note").forEach((el) => {
		const point: NotePoint = {
			partIndex: Number(el.dataset.partIndex),
			staffIndex: Number(el.dataset.staffIndex),
			voiceIndex: Number(el.dataset.voiceIndex),
			eventIndex: Number(el.dataset.eventIndex),
		};
		el.classList.toggle(
			"is-cursor",
			point.partIndex === cursor.partIndex &&
				point.staffIndex === cursor.staffIndex &&
				point.voiceIndex === cursor.voiceIndex &&
				point.eventIndex === cursor.eventIndex,
		);
		el.classList.toggle("is-selected", store.isSelected(pointOf(point)));
	});
	updateSelectionBand();
	if (!cursorIsRendered()) queueRender();
}

/** Whether the caret's lane and bar are part of the systems currently drawn. */
function cursorIsRendered(): boolean {
	if (eventBoxes.length === 0 && measureBoxes.length === 0) return true;
	const cursor = store.cursor;
	return measureBoxes.some(
		(box) =>
			box.partIndex === cursor.partIndex &&
			box.staffIndex === cursor.staffIndex &&
			box.measureIndex === store.currentMeasure,
	);
}

/** A translucent band behind every selected event in the drawn systems. */
function updateSelectionBand(): void {
	const root = container.value;
	const svg = root?.querySelector<SVGSVGElement>("svg");
	if (!svg) return;
	svg.querySelector("[data-selection-band]")?.remove();
	if (!store.hasSelection) return;

	const group = document.createElementNS("http://www.w3.org/2000/svg", "g");
	group.setAttribute("data-selection-band", "true");
	group.setAttribute("pointer-events", "none");
	for (const box of eventBoxes) {
		if (!store.isSelected(pointOf(box))) continue;
		const rect = document.createElementNS("http://www.w3.org/2000/svg", "rect");
		rect.setAttribute("x", String(box.x - 8));
		rect.setAttribute("y", String(box.y0 + 16));
		rect.setAttribute("width", "20");
		rect.setAttribute("height", String(Math.max(8, box.y1 - box.y0 - 24)));
		rect.setAttribute("rx", "2");
		rect.setAttribute("class", "selection-band");
		group.append(rect);
	}
	svg.append(group);
}

/** VexFlow's articulation codes for the marks the model can write. */
const ARTICULATION_CODES: Record<string, string> = {
	staccato: "a.",
	accent: "a>",
	tenuto: "a-",
	marcato: "a^",
};

function restKey(clef: string): string {
	if (clef === "bass") return "d/3";
	if (clef === "alto") return "c/4";
	if (clef === "tenor") return "a/3";
	return "b/4";
}

function vexNoteClef(clef: string): string {
	// The stave shows the percussion clef, but VexFlow's note shapes are the
	// same as treble, so the keys read against that.
	return clef === "percussion" ? "treble" : clef;
}

function buildStaveNote(
	event: ScoreEvent,
	clef: string,
	isDrums: boolean,
	writtenOffset: number,
	keyFifths: number,
	stemDirection?: number,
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
			midiToVexKey(n.midi + writtenOffset, keyFifths),
		);
		keys = mapped.map((m) => m.key);
		accidentals = mapped.map((m) => m.accidental);
	}
	const isRest = event.rest || event.notes.length === 0;
	const note = new StaveNote({
		keys,
		duration: event.duration + (isRest ? "r" : ""),
		clef: vexNoteClef(clef),
		autoStem: stemDirection === undefined,
	});
	if (stemDirection !== undefined) note.setStemDirection(stemDirection);
	accidentals.forEach((acc, i) => {
		if (acc) note.addModifier(new Accidental(acc), i);
	});
	if (event.dotted) Dot.buildAndAttach([note], { all: true });
	for (const articulation of event.articulations ?? []) {
		const code = ARTICULATION_CODES[articulation];
		if (code) note.addModifier(new Articulation(code), 0);
	}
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
				key = midiToVexKey(n.midi + writtenOffset, keyFifths).key;
			}
			return new GraceNote({
				keys: [key],
				duration: "8",
				slash: true,
				clef: vexNoteClef(clef),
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

/**
 * Draw the syllables for one staff's measure just below the stave.
 *
 * Verse 1 sits nearest the staff; later verses stack under it, keeping the
 * same line across every note so a missing syllable leaves a gap rather than
 * pulling the line up. A melisma gets a short extender after the word.
 */
function drawLyrics(
	ctx: RenderContext,
	slice: IndexedEvent[],
	staveNotes: StaveNote[],
	bottomY: number,
	hasDynamics = false,
	voiceIndex = 0,
) {
	// `getBottomY` includes VexFlow's below-staff margin, which would push the
	// first verse into the next staff of a grand staff. Anchor to the last line
	// instead and keep the stacking tight. A dynamic sits immediately below the
	// staff, so the words move down one line when both are present. A second
	// voice's words move further down so the two lines do not sit on each other.
	const baseline =
		bottomY + (hasDynamics ? 28 : 12) + voiceIndex * LYRIC_LINE_H * 2;
	ctx.save();
	ctx.setFont("IBM Plex Sans, system-ui", 11, "normal");
	ctx.setFillStyle(INK);
	slice.forEach(({ event }, i) => {
		if (event.rest || event.notes.length === 0 || !event.lyrics?.length) return;
		const x = staveNotes[i].getAbsoluteX();
		for (const lyric of event.lyrics) {
			const text = lyric.text;
			const width = text ? ctx.measureText(text).width : 0;
			const y = baseline + (lyric.verse - 1) * LYRIC_LINE_H;
			if (text) ctx.fillText(text, x - width / 2, y);
			if (lyric.melisma) {
				ctx.fillRect(x + width / 2 + 2, y + 2, 12, 1);
			}
		}
	});
	ctx.restore();
}

/**
 * Draw the written dynamics under a staff.
 *
 * `TextDynamics` needs a tick context to find its x, and is normally formatted
 * inside a voice. Here the notes are already placed, so it is given a context
 * at the matching note's x and drawn directly. `setLine(9)` puts it one space
 * below the staff rather than above it, which also clears a six-line tab.
 */
function drawDynamics(
	ctx: RenderContext,
	slice: IndexedEvent[],
	staveNotes: StaveNote[],
	stave: Stave,
	voiceIndex = 0,
) {
	const padding = Metrics.get("Stave.padding", 0);
	slice.forEach(({ event }, i) => {
		if (event.rest || !event.dynamic) return;
		const dynamics = new TextDynamics({
			duration: "q",
			text: event.dynamic,
		}).setLine(9 + voiceIndex * 4);
		dynamics.setStave(stave);
		const tickContext = new TickContext();
		tickContext.setX(
			staveNotes[i].getAbsoluteX() - stave.getNoteStartX() - padding,
		);
		dynamics.setTickContext(tickContext);
		dynamics.preFormat();
		dynamics.setContext(ctx).draw();
	});
}

/**
 * Draw chord symbols above a staff.
 *
 * The text is stored at concert pitch, so the same offset that moves the notes
 * moves the chord. A chord and a note at the same tick sit over one another;
 * the chord is centred on the notehead and kept on the first line above the
 * staff rather than colliding with the notes.
 */
function drawChords(
	ctx: RenderContext,
	slice: IndexedEvent[],
	staveNotes: StaveNote[],
	stave: Stave,
	writtenKey: number,
	writtenOffset: number,
) {
	ctx.save();
	ctx.setFont("IBM Plex Sans, system-ui", 11, "bold");
	ctx.setFillStyle(INK);
	const drawn = new Set<number>();
	slice.forEach(({ event }, i) => {
		if (!event.chord) return;
		const text = chordForDisplay(event.chord, writtenOffset, writtenKey);
		const x = staveNotes[i].getAbsoluteX();
		const key = Math.round(x);
		// Both voices can carry the same chord at the same tick; one label is
		// enough, and two would look like a misprint.
		if (drawn.has(key)) return;
		drawn.add(key);
		const width = ctx.measureText(text).width;
		ctx.fillText(text, x - width / 2, stave.getYForLine(0) - 7);
	});
	ctx.restore();
}

/**
 * Draw the written ties after every system is on the page.
 *
 * A tie is a curve between two drawn noteheads, so it cannot be drawn while a
 * measure is still being formatted. A tie whose ends fall in different systems
 * is skipped rather than drawn across the page; playback still holds the note,
 * which is the important half.
 */
function drawTies(ctx: RenderContext, score: Score) {
	score.parts.forEach((part) => {
		part.staves.forEach((staff) => {
			staffVoices(staff).forEach((voice) => {
				voice.forEach((event, i) => {
					if (!event.tieToNext || event.rest || event.notes.length === 0) {
						return;
					}
					const next = voice[i + 1];
					if (!next || next.rest) return;
					const from = drawnNotes.get(event.id);
					const to = drawnNotes.get(next.id);
					if (!from || !to || from.system !== to.system) return;

					const firstIndexes: number[] = [];
					const lastIndexes: number[] = [];
					event.notes.forEach((note, index) => {
						const match = next.notes.findIndex(
							(candidate) => candidate.midi === note.midi,
						);
						if (match !== -1) {
							firstIndexes.push(index);
							lastIndexes.push(match);
						}
					});
					if (firstIndexes.length === 0) return;

					ctx.save();
					ctx.setStrokeStyle(INK);
					ctx.setFillStyle(INK);
					new StaveTie({
						firstNote: from.note,
						lastNote: to.note,
						firstIndexes,
						lastIndexes,
					})
						.setContext(ctx)
						.draw();
					ctx.restore();
				});
			});
		});
	});
}

/**
 * Draw slurs between the nearest end marker after each start.
 *
 * Slurs are stored as two independent flags rather than as a pair, so a later
 * edit can leave one dangling. Drawing the nearest sensible pair is the honest
 * reading of what is left; a slur crossing a system break is skipped.
 */
function drawSlurs(ctx: RenderContext, score: Score) {
	score.parts.forEach((part) => {
		part.staves.forEach((staff) => {
			staffVoices(staff).forEach((voice) => {
				voice.forEach((event, i) => {
					if (!event.slurStart || event.rest || event.notes.length === 0) {
						return;
					}
					const end = voice
						.slice(i + 1)
						.find((candidate) => candidate.slurEnd && !candidate.rest);
					if (!end) return;
					const from = drawnNotes.get(event.id);
					const to = drawnNotes.get(end.id);
					if (!from || !to || from.system !== to.system) return;

					ctx.save();
					ctx.setStrokeStyle(INK);
					ctx.setFillStyle(INK);
					if (from.note.hasStem() && to.note.hasStem()) {
						new Curve(from.note, to.note, {
							thickness: 2,
							cps: [
								{ x: 0, y: 10 },
								{ x: 0, y: 10 },
							],
						})
							.setContext(ctx)
							.draw();
					} else {
						// A whole note has no stem, so VexFlow's curve has no stem
						// extent to hang from. Draw the same arc from the noteheads.
						const firstX = from.note.getTieRightX();
						const lastX = to.note.getTieLeftX();
						const firstY = Math.min(...from.note.getYs()) - 10;
						const lastY = Math.min(...to.note.getYs()) - 10;
						const reach = Math.max(16, (lastX - firstX) * 0.35);
						ctx.beginPath();
						ctx.moveTo(firstX, firstY);
						ctx.bezierCurveTo(
							firstX + reach,
							firstY - 12,
							lastX - reach,
							lastY - 12,
							lastX,
							lastY,
						);
						ctx.stroke();
						ctx.closePath();
					}
					ctx.restore();
				});
			});
		});
	});
}

/**
 * Group ending starts with the bar their bracket closes on.
 *
 * A one-bar ending carries both flags; a longer one starts on one bar and is
 * stopped by the next mark that says so. This is the same shape `core/form.ts`
 * uses, repeated here because the renderer needs bar positions, not a count.
 */
function endingRanges(marks: MeasureMark[]): EndingRange[] {
	const sorted = [...marks].sort((a, b) => a.measure - b.measure);
	const ranges: EndingRange[] = [];
	for (let i = 0; i < sorted.length; i++) {
		const mark = sorted[i];
		if (mark.endingStart === undefined) continue;
		const stop = mark.endingStop
			? mark.measure
			: (sorted.slice(i + 1).find((candidate) => candidate.endingStop)
					?.measure ?? mark.measure);
		ranges.push({ start: mark.measure, stop, number: mark.endingStart });
	}
	return ranges;
}

/** The jump instructions written on one bar, as readable text. */
function jumpLabels(mark: MeasureMark): string[] {
	const labels: string[] = [];
	if (mark.segno) labels.push("Segno");
	if (mark.coda) labels.push("Coda");
	if (mark.toCoda) labels.push("To Coda");
	if (mark.fine) labels.push("Fine");
	if (mark.dcAlFine) labels.push("D.C. al Fine");
	if (mark.dsAlCoda) labels.push("D.S. al Coda");
	return labels;
}

/**
 * Draw endings, jumps, rehearsal marks and text above one system.
 *
 * The generic notation font cannot be trusted to carry the Segno and Coda
 * glyphs, so those are named in words: a clear label is better than an empty
 * box. Each kind of mark owns a row, which keeps a bar that happens to have a
 * repeat, a rehearsal letter and a tempo from stacking them on top of each
 * other.
 */
function drawSystemAnnotations(
	ctx: RenderContext,
	marks: Map<number, MeasureMark>,
	endings: EndingRange[],
	firstMeasure: number,
	lastMeasure: number,
	measureW: number,
	left: number,
	staffTop: number,
) {
	const xOf = (measure: number) => left + (measure - firstMeasure) * measureW;
	const topY = staffTop - 6;
	ctx.save();
	ctx.setFillStyle(INK);
	ctx.setStrokeStyle(INK);

	// Ending brackets, with a number only where the bracket truly begins.
	ctx.setFont("IBM Plex Sans, system-ui", 10, "normal");
	for (const ending of endings) {
		const segmentStart = Math.max(ending.start, firstMeasure);
		const segmentEnd = Math.min(ending.stop, lastMeasure - 1);
		if (segmentStart > segmentEnd) continue;
		const x0 = xOf(segmentStart) + 3;
		const x1 = xOf(segmentEnd) + measureW - 3;
		ctx.beginPath();
		ctx.moveTo(x0, topY);
		ctx.lineTo(x1, topY);
		ctx.moveTo(x0, topY);
		ctx.lineTo(x0, topY + 6);
		ctx.moveTo(x1, topY);
		ctx.lineTo(x1, topY + 6);
		ctx.stroke();
		if (segmentStart === ending.start) {
			ctx.setFont("IBM Plex Sans, system-ui", 10, "bold");
			ctx.fillText(String(ending.number), x0 + 4, topY - 3);
		}
	}

	for (let m = Math.max(0, firstMeasure); m < lastMeasure; m++) {
		const mark = marks.get(m);
		if (!mark) continue;
		const x = xOf(m) + 6;

		const jumps = jumpLabels(mark);
		if (jumps.length > 0) {
			ctx.setFont("IBM Plex Sans, system-ui", 10, "normal");
			ctx.fillText(jumps.join("  ·  "), x, topY - ANNOTATION_ROW);
		}

		if (mark.rehearsal) {
			ctx.setFont("IBM Plex Sans, system-ui", 11, "bold");
			const y = topY - ANNOTATION_ROW * 2;
			const width = ctx.measureText(mark.rehearsal).width;
			ctx.beginPath();
			ctx.rect(x - 3, y - 12, width + 6, 16);
			ctx.stroke();
			ctx.fillText(mark.rehearsal, x, y);
		}

		if (mark.section) {
			ctx.setFont("IBM Plex Sans, system-ui", 10, "normal", "italic");
			ctx.fillText(mark.section, x, topY - ANNOTATION_ROW * 3);
		}

		if (mark.text) {
			ctx.setFont("IBM Plex Sans, system-ui", 10, "normal");
			ctx.fillText(mark.text, x, topY - ANNOTATION_ROW * 4);
		}

		if (mark.tempo !== undefined) {
			ctx.setFont("IBM Plex Sans, system-ui", 10, "normal");
			ctx.fillText(`♩=${mark.tempo}`, x, topY - ANNOTATION_ROW * 5);
		}
	}
	ctx.restore();
}

/** Apply the view scale, and the fixed grid width when pages are showing. */
function applyRootView(paged: boolean, width: number) {
	const el = root.value;
	if (!el) return;
	if (paged) {
		el.style.zoom = String(viewScale);
		el.style.width = `${width}px`;
		el.style.marginInline = "auto";
	} else {
		el.style.zoom = viewScale === 1 ? "" : String(viewScale);
		el.style.width = "";
		el.style.marginInline = "";
	}
}

function render() {
	const el = container.value;
	if (!el) return;

	const score = store.score;
	// A full pass is output-only: print and image export crop a continuous
	// score, so the page spread must not leak into it.
	const full = renderEverything;
	renderEverything = false;
	const paged = !full && settings.scorePages && wideEnough.value;
	pagedView.value = paged;

	const layout = layoutFor(score);
	const page = pageDimensions(layout);
	const pageWidth = page.width;
	let pageHeight = page.height;
	const pageMargin = Math.min(
		layout.margin,
		Math.floor(Math.min(pageWidth, page.height) / 3),
	);
	const pageGap = 24;
	const pageOuter = 16;
	const titleSpace = layout.titleBlock ? 56 : 0;

	let width = 0;
	let usable = 0;
	let measuresPerSystem = 1;
	let measureW = 1;
	if (paged) {
		usable = pageWidth - pageMargin * 2;
		measuresPerSystem = Math.max(1, Math.floor(usable / 300));
		measureW = Math.floor(usable / measuresPerSystem);
	} else {
		// Output always engraves at 100%; the reader's zoom returns on the next
		// frame, after print or image export has cloned the SVG.
		viewScale = full ? 1 : settings.scoreZoom;
		applyRootView(false, 0);
		width = Math.max(360 / viewScale, el.clientWidth);
		usable = width - MARGIN_X * 2;
		measuresPerSystem = Math.max(1, Math.floor(usable / 300));
		measureW = Math.floor(usable / measuresPerSystem);
	}

	// Slice every voice of every staff into measures, keeping each event's index
	// within its own voice so the cursor and click handling stay local to the
	// line being edited. Shape: part -> staff -> voice -> measure -> events.
	const partMeasures: IndexedEvent[][][][][] = score.parts.map((part) =>
		part.staves.map((staff) =>
			staffVoices(staff).map((events) => {
				let idx = 0;
				return sliceMeasures(events, score.timeSig, score.pickup).map(
					(measure) => measure.map((event) => ({ event, index: idx++ })),
				);
			}),
		),
	);

	// The score is as long as its longest voice; every other voice is padded so
	// systems align. One extra empty measure is room to append into, and the
	// written count comes from the bar engine so a pickup does not add a bar.
	const measureCount = barCount(score) + 1;
	for (const staves of partMeasures) {
		for (const staffVoicesMeasures of staves) {
			for (const voiceMeasures of staffVoicesMeasures) {
				while (voiceMeasures.length < measureCount) voiceMeasures.push([]);
			}
		}
	}

	// A staff is one notation line; the upper staff of a fretted part also
	// carries a tab line beneath it. A grand-staff part is simply two staffs.
	const partHeights = score.parts.map((part) => {
		const hasTab = !!getInstrument(part.instrumentId).strings;
		return part.staves.reduce(
			(height, _staff, staffIndex) =>
				height + NOTATION_H + (hasTab && staffIndex === 0 ? TAB_H : 0),
			0,
		);
	});
	const systemHeight =
		partHeights.reduce((total, height) => total + height, 0) +
		PART_GAP * Math.max(0, score.parts.length - 1) +
		SYSTEM_GAP +
		ANNOTATION_H;
	const systemCount = Math.ceil(measureCount / measuresPerSystem);
	// A dense score may be taller than a sheet of paper. Keep it whole rather
	// than clipping the bottom staff: the screen page grows to one system.
	if (paged && systemHeight + pageMargin * 2 + titleSpace > pageHeight) {
		pageHeight = systemHeight + pageMargin * 2 + titleSpace + 12;
	}
	let totalHeight = 0;
	let pagePlans: ReturnType<typeof planPrintPages> = [];
	let pageColumns = 1;
	if (paged) {
		const systemsPerPage = Math.max(
			1,
			Math.min(
				layout.systemsPerPage,
				Math.floor((pageHeight - pageMargin * 2 - titleSpace) / systemHeight),
			),
		);
		pagePlans = planPrintPages(systemCount, {
			...layout,
			systemsPerPage,
			// The title takes its own space above the music; it does not cost a
			// system on the screen spread, where the reader wants both pages full.
			titleBlock: false,
		});
		pageColumns = Math.min(2, Math.max(1, pagePlans.length));
		width =
			pageWidth * pageColumns + pageGap * (pageColumns - 1) + pageOuter * 2;
		const scroller = scrollContainer();
		const available = Math.max(
			280,
			(scroller?.clientWidth ?? window.innerWidth) - 48,
		);
		// Fit the two pages into the window at 100%; the reader's zoom then
		// acts on top, and horizontal scrolling takes over when it no longer fits.
		viewScale = Math.min(1, available / width) * settings.scoreZoom;
		applyRootView(true, width);
		const rows = Math.ceil(pagePlans.length / pageColumns);
		totalHeight =
			pageOuter * 2 + rows * pageHeight + Math.max(0, rows - 1) * pageGap;
		systemTops = [];
		systemLefts = [];
		const titleHeight = layout.titleBlock ? 56 : 0;
		for (let p = 0; p < pagePlans.length; p++) {
			const plan = pagePlans[p];
			const column = p % pageColumns;
			const row = Math.floor(p / pageColumns);
			const pageX = pageOuter + column * (pageWidth + pageGap);
			const pageY = pageOuter + row * (pageHeight + pageGap);
			const header = p === 0 ? titleHeight : 0;
			const top = pageY + pageMargin + header + 10;
			for (let i = 0; i < plan.systems; i++) {
				const system = plan.firstSystem + i;
				systemTops[system] = top + i * systemHeight;
				systemLefts[system] = pageX + pageMargin;
			}
		}
	} else {
		totalHeight = systemCount * systemHeight + 40;
		systemTops = Array.from(
			{ length: systemCount },
			(_, system) => 10 + system * systemHeight,
		);
		systemLefts = Array.from({ length: systemCount }, () => MARGIN_X);
	}

	// The editor is a long, scrollable score. Drawing every system on every
	// change is what made a 96-bar, six-part score take seconds to move through,
	// so only the systems near the viewport are engraved. The caret and any
	// selection end are always included, and output asks for one full pass.
	const viewportTop = -el.getBoundingClientRect().top / viewScale;
	const viewportBottom = viewportTop + (window.innerHeight || 900) / viewScale;
	let firstSystem = 0;
	let lastSystem = systemCount - 1;
	if (!full) {
		firstSystem = systemCount;
		for (let system = 0; system < systemCount; system++) {
			if (systemTops[system] + systemHeight >= viewportTop - WINDOW_BUFFER_PX) {
				firstSystem = system;
				break;
			}
		}
		lastSystem = 0;
		for (let system = 0; system < systemCount; system++) {
			if (systemTops[system] <= viewportBottom + WINDOW_BUFFER_PX) {
				lastSystem = system;
			} else {
				break;
			}
		}
	}
	const includeMeasure = (measure: number) => {
		const system = Math.max(
			0,
			Math.min(systemCount - 1, Math.floor(measure / measuresPerSystem)),
		);
		firstSystem = Math.min(firstSystem, system);
		lastSystem = Math.max(lastSystem, system);
	};
	includeMeasure(store.currentMeasure);
	const selectedBars = store.selectionMeasures;
	if (selectedBars) {
		includeMeasure(selectedBars.startMeasure);
		includeMeasure(selectedBars.endMeasure);
	}
	if (lastSystem < firstSystem) {
		firstSystem = Math.max(0, lastSystem);
		lastSystem = Math.min(systemCount - 1, firstSystem);
	}
	renderedFirstSystem = firstSystem;
	renderedLastSystem = lastSystem;
	lastSystemHeight = systemHeight;
	lastMeasuresPerSystem = measuresPerSystem;

	// Emptying the canvas briefly collapses the scroll height. Chrome then
	// clamps a phone's page scroll to the top, so every redraw would undo the
	// scroll that triggered it. Hold the old height until the new engraving is
	// in place, then let the container take its natural height again.
	const heldHeight = el.offsetHeight;
	if (heldHeight > 0) el.style.minHeight = `${heldHeight}px`;
	el.innerHTML = "";
	eventBoxes = [];
	measureBoxes = [];
	tickSpans = [];
	drawnNotes = new Map();
	el.dataset.paged = paged ? "1" : "0";
	el.dataset.pages = String(paged ? pagePlans.length : 0);

	// The print sheet crops this drawing into pages instead of engraving a
	// second time, so it needs the geometry rather than the DOM's opinion of it.
	// The count leaves out the blank measure kept for appending: a last written
	// bar that fills a system exactly must not add an empty one to the paper.
	el.dataset.systemHeight = String(systemHeight);
	el.dataset.systemTop = "10";
	el.dataset.renderWidth = String(width);
	el.dataset.systemCount = String(
		Math.max(1, Math.ceil(barCount(score) / measuresPerSystem)),
	);
	el.dataset.renderedSystems = String(
		Math.max(0, lastSystem - firstSystem + 1),
	);
	el.dataset.firstRenderedSystem = String(firstSystem);

	const renderer = new Renderer(el, Renderer.Backends.SVG);
	renderer.resize(width, totalHeight);
	const ctx = renderer.getContext();

	if (paged) {
		const svg = el.querySelector<SVGSVGElement>("svg");
		for (let p = 0; p < pagePlans.length; p++) {
			const column = p % pageColumns;
			const row = Math.floor(p / pageColumns);
			const pageX = pageOuter + column * (pageWidth + pageGap);
			const pageY = pageOuter + row * (pageHeight + pageGap);
			if (svg) {
				// A real white sheet behind the notation. SVGContext's rect() adds
				// an element with a canvas-style fill, so set the sheet directly.
				const sheet = document.createElementNS(
					"http://www.w3.org/2000/svg",
					"rect",
				);
				sheet.setAttribute("x", String(pageX));
				sheet.setAttribute("y", String(pageY));
				sheet.setAttribute("width", String(pageWidth));
				sheet.setAttribute("height", String(pageHeight));
				sheet.setAttribute("fill", "#ffffff");
				sheet.setAttribute("stroke", "#b4bac1");
				sheet.setAttribute("stroke-width", "1");
				svg.append(sheet);
			}

			if (p === 0 && layout.titleBlock) {
				ctx.save();
				ctx.setFillStyle(INK);
				ctx.setFont("Bodoni Moda, Georgia, serif", 22, "bold");
				const title = score.title || "Untitled Score";
				const titleWidth = ctx.measureText(title).width;
				ctx.fillText(
					title,
					pageX + pageWidth / 2 - titleWidth / 2,
					pageY + pageMargin + 24,
				);
				if (score.composer.trim()) {
					ctx.setFont("IBM Plex Sans, system-ui", 11, "normal");
					const composerWidth = ctx.measureText(score.composer).width;
					ctx.fillText(
						score.composer,
						pageX + pageWidth / 2 - composerWidth / 2,
						pageY + pageMargin + 42,
					);
				}
				ctx.restore();
			}

			if (layout.pageNumbers) {
				ctx.save();
				ctx.setFillStyle(INK_MUTED);
				ctx.setFont("IBM Plex Sans, system-ui", 10, "normal");
				const label = `${p + 1} / ${pagePlans.length}`;
				const labelWidth = ctx.measureText(label).width;
				ctx.fillText(
					label,
					pageX + pageWidth / 2 - labelWidth / 2,
					pageY + pageHeight - pageMargin / 2,
				);
				ctx.restore();
			}
		}
	}

	const marks = new Map<number, MeasureMark>();
	for (const mark of score.marks ?? []) marks.set(mark.measure, mark);
	const endings = endingRanges(score.marks ?? []);
	const measureGeometry = new Map<number, MeasureGeometry>();

	const refPartIndex = (() => {
		let bestPart = 0;
		let bestStaff = 0;
		let bestVoice = 0;
		let bestCount = -1;
		score.parts.forEach((part, partIndex) => {
			part.staves.forEach((staff, staffIndex) => {
				staffVoices(staff).forEach((voice, voiceIndex) => {
					if (voice.length > bestCount) {
						bestCount = voice.length;
						bestPart = partIndex;
						bestStaff = staffIndex;
						bestVoice = voiceIndex;
					}
				});
			});
		});
		return { part: bestPart, staff: bestStaff, voice: bestVoice };
	})();

	for (let sys = 0; sys < systemCount; sys++) {
		if (sys < firstSystem || sys > lastSystem) continue;
		const firstMeasure = sys * measuresPerSystem;
		const lastMeasure = Math.min(
			firstMeasure + measuresPerSystem,
			measureCount,
		);
		const sysY = systemTops[sys] ?? 10 + sys * systemHeight;
		const left = systemLefts[sys] ?? MARGIN_X;

		const systemStaves: Stave[] = [];
		// First note x in each measure of the reference staff, for the playhead.
		const refXs = new Map<number, number>();

		let partY = sysY + ANNOTATION_H;
		score.parts.forEach((part, partIndex) => {
			const instr = getInstrument(part.instrumentId);
			const hasTab = !!instr.strings;
			const tabLines = tuningFor(part)?.length ?? instr.strings?.length ?? 6;
			// Written pitch, or concert pitch when that view is on. A part with
			// no transposition has the same offset either way. The key signature
			// moves with the offset, so notes and signature agree on the page.
			const displayOffset = store.displayOffsetFor(part);
			const partKeyFifths = writtenKeyFifths(score.keyFifths, displayOffset);
			const partTop = partY;
			const partFirstStaves: Stave[] = [];

			if (sys === 0) {
				ctx.save();
				ctx.setFont("IBM Plex Sans, system-ui", 11, "normal");
				ctx.setFillStyle(
					partIndex === store.cursor.partIndex ? RUBRIC : INK_MUTED,
				);
				// Leave room for the first system's bar number at the margin.
				ctx.fillText(
					part.name,
					left + (partIndex === 0 ? 30 : 0),
					partTop + 14,
				);
				ctx.restore();
			}

			part.staves.forEach((staff, staffIndex) => {
				const staffTop = partY;
				// The instrument, not a possibly imported clef, decides whether
				// this is percussion notation.
				const isDrums = instr.playback === "drums";
				const clef = isDrums ? "percussion" : staff.clef;
				// Tab belongs to the upper staff of a fretted part only.
				const isTabStaff = hasTab && staffIndex === 0;
				const staffHeight = NOTATION_H + (isTabStaff ? TAB_H : 0);

				for (let m = firstMeasure; m < lastMeasure; m++) {
					const x = left + (m - firstMeasure) * measureW;
					const stave = new Stave(x, staffTop + 20, measureW);
					const mark = marks.get(m);
					stave.setBegBarType(
						mark?.repeatStart ? Barline.type.REPEAT_BEGIN : Barline.type.SINGLE,
					);
					stave.setEndBarType(
						mark?.repeatEnd !== undefined
							? Barline.type.REPEAT_END
							: Barline.type.SINGLE,
					);
					if (m === firstMeasure) {
						stave.addClef(clef);
						if (!isDrums) {
							stave.addKeySignature(vexKeySignature(partKeyFifths));
						}
						partFirstStaves.push(stave);
						systemStaves.push(stave);
					}
					if (m === 0) {
						stave.addTimeSignature(
							`${score.timeSig.beats}/${score.timeSig.beatValue}`,
						);
					}
					stave.setContext(ctx).draw();

					let tabStave: TabStave | null = null;
					if (isTabStaff) {
						tabStave = new TabStave(x, staffTop + NOTATION_H, measureW, {
							numLines: tabLines,
						});
						tabStave.setBegBarType(
							mark?.repeatStart
								? Barline.type.REPEAT_BEGIN
								: Barline.type.SINGLE,
						);
						tabStave.setEndBarType(
							mark?.repeatEnd !== undefined
								? Barline.type.REPEAT_END
								: Barline.type.SINGLE,
						);
						if (m === firstMeasure) tabStave.addClef("tab");
						tabStave.setContext(ctx).draw();
					}

					const voiceMeasures = partMeasures[partIndex][staffIndex];
					const slices = voiceMeasures.map((measures) => measures[m] ?? []);
					measureBoxes.push({
						partIndex,
						staffIndex,
						measureIndex: m,
						x0: x,
						x1: x + measureW,
						y0: staffTop,
						y1: staffTop + staffHeight,
						clef,
						lineY: stave.getYForLine(0),
						lineSpacing: stave.getSpacingBetweenLines(),
						appendIndex: slices.map((slice, voiceIndex) =>
							slice.length > 0
								? slice[slice.length - 1].index + 1
								: (staffVoices(staff)[voiceIndex]?.length ?? 0),
						),
					});

					if (slices.every((slice) => slice.length === 0)) {
						// Nothing is written on any voice: one whole-measure rest is
						// the whole measure.
						const rest = new StaveNote({
							keys: [restKey(clef)],
							duration: "wr",
							clef: vexNoteClef(clef),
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

					const multiVoice = voiceMeasures.length > 1;
					const layers: VoiceLayer[] = [];

					slices.forEach((slice, voiceIndex) => {
						const voice = new Voice({
							numBeats: score.timeSig.beats,
							beatValue: score.timeSig.beatValue,
						});
						voice.setMode(Voice.Mode.SOFT);
						if (slice.length === 0) {
							// A declared voice with nothing written here still owns its
							// timeline: a whole rest says so without pretending it is
							// the only line on the staff.
							const rest = new StaveNote({
								keys: [restKey(clef)],
								duration: "wr",
								clef: vexNoteClef(clef),
								autoStem: !multiVoice,
							});
							if (multiVoice) {
								rest.setStemDirection(voiceIndex === 0 ? Stem.UP : Stem.DOWN);
							}
							voice.addTickables([rest]);
							layers.push({
								voiceIndex,
								slice,
								staveNotes: [rest],
								voice,
								beams: [],
								tuplets: [],
							});
							return;
						}

						const stemDirection = multiVoice
							? voiceIndex === 0
								? Stem.UP
								: Stem.DOWN
							: undefined;
						const staveNotes = slice.map(({ event, index }) => {
							const note = buildStaveNote(
								event,
								clef,
								isDrums,
								displayOffset,
								partKeyFifths,
								stemDirection,
							);
							return note;
						});
						// Before formatting: the bracket rescales its notes' ticks, which
						// is what makes three triplet eighths take one beat of width.
						const tuplets = buildTuplets(slice, staveNotes);
						voice.addTickables(staveNotes);
						layers.push({
							voiceIndex,
							slice,
							staveNotes,
							voice,
							beams: Beam.generateBeams(
								staveNotes.filter(
									(n, i) =>
										!slice[i].event.rest && slice[i].event.notes.length > 0,
								) as StemmableNote[],
							),
							tuplets,
						});
					});

					// Tab belongs to voice 1 only; other voices still draw on the
					// notation staff, which is what the docs say.
					let tabVoice: Voice | null = null;
					let tabTagged: { note: TabNote; point: NotePoint }[] = [];
					if (isTabStaff && tabStave && slices[0].length > 0) {
						const tabNotes = slices[0].map(({ event }) => {
							const note = buildTabNote(event);
							return note;
						});
						tabTagged = slices[0].flatMap(({ index }, i) =>
							tabNotes[i] instanceof TabNote
								? [
										{
											note: tabNotes[i] as TabNote,
											point: {
												partIndex,
												staffIndex,
												voiceIndex: 0,
												eventIndex: index,
											},
										},
									]
								: [],
						);
						tabVoice = new Voice({
							numBeats: score.timeSig.beats,
							beatValue: score.timeSig.beatValue,
						});
						tabVoice.setMode(Voice.Mode.SOFT);
						tabVoice.addTickables(tabNotes);
					}

					const formatVoices = layers.map((layer) => layer.voice);
					if (tabVoice) formatVoices.push(tabVoice);
					const formatter = new Formatter();
					formatter.joinVoices(formatVoices);
					const formatWidth = measureW - (stave.getNoteStartX() - x) - 20;
					formatter.format(formatVoices, Math.max(40, formatWidth));

					for (const layer of layers) {
						layer.voice.draw(ctx, stave);
						for (const beam of layer.beams) beam.setContext(ctx).draw();
						for (const tuplet of layer.tuplets) {
							tuplet.setContext(ctx).draw();
						}
					}
					if (tabVoice && tabStave) tabVoice.draw(ctx, tabStave);
					for (const tagged of tabTagged) {
						tagNote(tagged.note, tagged.point);
					}

					// A fretted staff's words sit under the tab line, which is the
					// bottom of that staff's block. Dynamics go immediately below the
					// staff and lyrics move down a line so the two do not collide.
					// A second voice stacks below the first rather than sharing a line.
					const lyricStave = tabStave ?? stave;
					for (const layer of layers) {
						const hasDynamics = layer.slice.some(
							({ event }) => !event.rest && !!event.dynamic,
						);
						drawDynamics(
							ctx,
							layer.slice,
							layer.staveNotes,
							lyricStave,
							layer.voiceIndex,
						);
						drawLyrics(
							ctx,
							layer.slice,
							layer.staveNotes,
							lyricStave.getBottomLineY(),
							hasDynamics,
							layer.voiceIndex,
						);
						if (!isDrums) {
							drawChords(
								ctx,
								layer.slice,
								layer.staveNotes,
								stave,
								partKeyFifths,
								displayOffset,
							);
						}
					}

					for (const layer of layers) {
						layer.slice.forEach(({ event, index }, i) => {
							const point = {
								partIndex,
								staffIndex,
								voiceIndex: layer.voiceIndex,
								eventIndex: index,
							};
							tagNote(layer.staveNotes[i], point);
							eventBoxes.push({
								...point,
								x: layer.staveNotes[i].getAbsoluteX(),
								y0: staffTop,
								y1: staffTop + staffHeight,
							});
							drawnNotes.set(event.id, {
								note: layer.staveNotes[i],
								system: sys,
							});
						});
					}

					if (
						partIndex === refPartIndex.part &&
						staffIndex === refPartIndex.staff
					) {
						const refLayer = layers.find(
							(layer) =>
								layer.voiceIndex === refPartIndex.voice &&
								layer.slice.length > 0,
						);
						if (refLayer) {
							refXs.set(m, refLayer.staveNotes[0].getAbsoluteX());
						}
					}
				}

				partY += staffHeight;
			});

			// A grand-staff part gets a brace across its own staves. The
			// system-wide singleLeft line below is the left connector; drawing
			// another here would put two lines in the same place.
			if (partFirstStaves.length > 1) {
				const brace = new StaveConnector(
					partFirstStaves[0],
					partFirstStaves[partFirstStaves.length - 1],
				);
				brace.setType("brace").setContext(ctx).draw();
			}

			if (partIndex < score.parts.length - 1) partY += PART_GAP;
		});

		// Connect the system's staves with a left line.
		if (systemStaves.length > 1) {
			const connector = new StaveConnector(
				systemStaves[0],
				systemStaves[systemStaves.length - 1],
			);
			connector.setType("singleLeft").setContext(ctx).draw();
		}

		// The bar number marks each system's first bar; a pickup is 0, so the
		// number a musician reads matches the rail and the exports.
		ctx.save();
		ctx.setFont("IBM Plex Sans, system-ui", 9, "normal");
		ctx.setFillStyle(INK_MUTED);
		const systemBarNumber = score.pickup ? firstMeasure : firstMeasure + 1;
		ctx.fillText(String(systemBarNumber), left + 4, sysY + ANNOTATION_H + 13);
		ctx.restore();

		drawSystemAnnotations(
			ctx,
			marks,
			endings,
			firstMeasure,
			lastMeasure,
			measureW,
			left,
			sysY + ANNOTATION_H,
		);

		// Remember where each written bar sits. The playhead is built later
		// from the performance order, so a repeat can point back here.
		for (let m = firstMeasure; m < lastMeasure; m++) {
			const x = left + (m - firstMeasure) * measureW;
			measureGeometry.set(m, {
				x0: x,
				x1: x + measureW,
				refX: refXs.get(m) ?? x + measureW * 0.12,
				y0: sysY,
				y1: sysY + systemHeight - SYSTEM_GAP,
			});
		}
	}

	// One span per performance occurrence. Two spans can share a written bar;
	// their x positions are the same, but their ticks are not, which is what
	// makes the playhead jump back on a repeat.
	tickSpans = performanceMeasures(score)
		.map((span) => {
			const geometry = measureGeometry.get(span.measure);
			if (!geometry) return null;
			return {
				startTick: span.startTick,
				endTick: span.endTick,
				x0: geometry.refX,
				x1: geometry.x1,
				y0: geometry.y0,
				y1: geometry.y1,
			};
		})
		.filter((span): span is TickSpan => span !== null);

	// Ties and slurs need every note's final position, so they are drawn after
	// the systems that carry them.
	drawTies(ctx, score);
	drawSlurs(ctx, score);

	updateCaret();
	updatePlayhead();
	updateEmphasis();
	el.style.minHeight = "";
}

/**
 * The insertion caret, drawn as an overlay rather than into the SVG. It marks
 * where you are, which is a fact about the editor and not about the music — so
 * it must not end up on the printed page. It follows the staff being edited,
 * not the part as a whole.
 */
function updateCaret() {
	caretStyle.value = null;
	const part = store.currentPart;
	const staff = store.currentStaff;
	if (!part || !staff) return;
	if (store.cursor.eventIndex < store.currentVoiceEvents.length) return;

	let x: number;
	let y0: number;
	let y1: number;
	const boxes = eventBoxes.filter(
		(b) =>
			b.partIndex === store.cursor.partIndex &&
			b.staffIndex === store.cursor.staffIndex &&
			b.voiceIndex === store.cursor.voiceIndex,
	);
	if (boxes.length > 0) {
		const last = boxes[boxes.length - 1];
		x = last.x + 26;
		y0 = last.y0 + 24;
		y1 = last.y1 - 12;
	} else {
		const box = measureBoxes.find(
			(b) =>
				b.partIndex === store.cursor.partIndex &&
				b.staffIndex === store.cursor.staffIndex &&
				b.measureIndex === 0,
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

/** Click or shift-click at one point in a staff. */
function commitPoint(
	point: {
		partIndex: number;
		staffIndex: number;
		voiceIndex: number;
		eventIndex: number;
	},
	extend: boolean,
) {
	if (extend) {
		store.selectPoint(point, true);
		return;
	}
	store.setCursor(
		point.partIndex,
		point.eventIndex,
		point.staffIndex,
		point.voiceIndex,
	);
	store.clearSelection();
}

/** The measure under a point in the score's own coordinates. */
function measureAt(x: number, y: number): MeasureBox | null {
	return (
		measureBoxes.find(
			(b) => x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1,
		) ?? null
	);
}

/** Click or tap at one point in a staff. */
function commitAt(x: number, y: number, extend: boolean) {
	const measure = measureAt(x, y);
	if (!measure) return;

	const candidates = eventBoxes.filter(
		(b) =>
			b.partIndex === measure.partIndex &&
			b.staffIndex === measure.staffIndex &&
			y >= b.y0 &&
			y <= b.y1 &&
			b.x >= measure.x0 &&
			b.x <= measure.x1,
	);
	if (candidates.length === 0) {
		// Empty space belongs to the voice being written, unless that voice has
		// nothing anywhere yet — then voice 1 is the sensible landing place.
		const voice =
			store.currentVoiceEvents.length > 0 ? store.cursor.voiceIndex : 0;
		const append = measure.appendIndex[voice] ?? measure.appendIndex[0] ?? 0;
		commitPoint(
			{
				partIndex: measure.partIndex,
				staffIndex: measure.staffIndex,
				voiceIndex: voice,
				eventIndex: append,
			},
			extend,
		);
		return;
	}
	let best = candidates[0];
	for (const c of candidates) {
		if (Math.abs(c.x - x) < Math.abs(best.x - x)) best = c;
	}
	// Clicking well past the last note selects the append position.
	const append = measure.appendIndex[best.voiceIndex] ?? 0;
	if (x > best.x + 30 && best.eventIndex === append - 1) {
		commitPoint(
			{
				partIndex: measure.partIndex,
				staffIndex: measure.staffIndex,
				voiceIndex: best.voiceIndex,
				eventIndex: append,
			},
			extend,
		);
	} else {
		commitPoint(
			{
				partIndex: best.partIndex,
				staffIndex: best.staffIndex,
				voiceIndex: best.voiceIndex,
				eventIndex: best.eventIndex,
			},
			extend,
		);
	}
}

/** A pointer's position in the score's own coordinates. */
function localPoint(e: PointerEvent): { x: number; y: number } | null {
	const el = container.value;
	if (!el) return null;
	const rect = el.getBoundingClientRect();
	return {
		x: (e.clientX - rect.left) / viewScale,
		y: (e.clientY - rect.top + el.scrollTop) / viewScale,
	};
}

/**
 * Clicks made by a finger are handled from `pointerup` instead, so the same tap
 * cannot move the caret twice. This window also stops the browser's synthetic
 * click from undoing a touch selection.
 */
let ignoreClickUntil = 0;

function onClick(e: MouseEvent) {
	if (performance.now() < ignoreClickUntil) return;
	const el = container.value;
	if (!el) return;
	const rect = el.getBoundingClientRect();
	commitAt(
		(e.clientX - rect.left) / viewScale,
		(e.clientY - rect.top + el.scrollTop) / viewScale,
		e.shiftKey,
	);
}

/** The note a long press landed on, or null when it missed one. */
function noteNear(x: number, y: number): EventBox | null {
	const measure = measureAt(x, y);
	if (!measure) return null;
	let best: EventBox | null = null;
	for (const box of eventBoxes) {
		if (
			box.partIndex !== measure.partIndex ||
			box.staffIndex !== measure.staffIndex ||
			y < box.y0 ||
			y > box.y1
		) {
			continue;
		}
		const distance = Math.abs(box.x - x);
		if (distance > 32) continue;
		if (!best || distance < Math.abs(best.x - x)) best = box;
	}
	return best;
}

/** Extend a touch selection to the note nearest the finger's x. */
function extendTouchSelection(x: number) {
	const anchor = store.selectionAnchor;
	if (!anchor) return;
	let best: EventBox | null = null;
	for (const box of eventBoxes) {
		if (
			box.partIndex !== anchor.partIndex ||
			box.staffIndex !== anchor.staffIndex ||
			box.voiceIndex !== anchor.voiceIndex
		) {
			continue;
		}
		if (!best || Math.abs(box.x - x) < Math.abs(best.x - x)) best = box;
	}
	if (!best) return;
	store.selectPoint(pointOf(best), true);
}

/**
 * Place a note at the pitch the tapped staff position denotes.
 *
 * The first tap of a double-tap has already moved the caret, so a note lands
 * at that insertion point. If the tap is on a different part or hand than the
 * caret, the caret moves there first rather than writing into the wrong staff.
 */
function insertAtTap(x: number, y: number) {
	const measure = measureAt(x, y);
	if (!measure) return;
	const tappedPart = store.score.parts[measure.partIndex];
	if (!tappedPart) return;
	const instrument = getInstrument(tappedPart.instrumentId);
	if (instrument.playback === "drums") return;

	if (
		store.cursor.partIndex !== measure.partIndex ||
		store.cursor.staffIndex !== measure.staffIndex
	) {
		const voice = Math.min(
			store.cursor.voiceIndex,
			Math.max(0, measure.appendIndex.length - 1),
		);
		const append = measure.appendIndex[voice] ?? measure.appendIndex[0] ?? 0;
		store.setCursor(measure.partIndex, append, measure.staffIndex, voice);
	}

	const writtenOffset = store.displayOffsetFor(tappedPart);
	// The tap must land on the notation staff, not the tab lines below it or
	// the annotation space above: two ledger lines either side is as far as a
	// position still visibly belongs to this staff.
	if (
		y < measure.lineY - measure.lineSpacing * 2 ||
		y > measure.lineY + measure.lineSpacing * 6
	) {
		return;
	}
	const pitch = pitchFromStaffTap({
		y,
		topLineY: measure.lineY,
		lineSpacing: measure.lineSpacing,
		clef: measure.clef,
		keyFifths: writtenKeyFifths(store.score.keyFifths, writtenOffset),
		writtenOffset,
	});
	if (!pitch) return;
	player.preview(
		voiceFor(tappedPart.instrumentId, tappedPart.kitId),
		pitch.soundingMidi,
		100,
	);
	store.inputMidiNote(pitch.soundingMidi);
}

interface TouchPress {
	pointerId: number;
	startX: number;
	startY: number;
	startedAt: number;
	moved: boolean;
	selecting: boolean;
	timer: number | null;
	capture: HTMLElement;
}

let touchPress: TouchPress | null = null;
let lastTap: { x: number; y: number; at: number } | null = null;

function clearPressTimer() {
	const press = touchPress;
	if (!press || press.timer === null) return;
	window.clearTimeout(press.timer);
	press.timer = null;
}

function finishTouchPress() {
	clearPressTimer();
	touchPress = null;
}

function onTouchPointerDown(e: PointerEvent) {
	// Mouse and trackpad keep the click path untouched. Multi-touch is left to
	// the browser, which is what pinch-zoom needs.
	if (e.pointerType !== "touch" || !e.isPrimary || e.button !== 0) return;
	const point = localPoint(e);
	if (!point) return;
	finishTouchPress();
	const press: TouchPress = {
		pointerId: e.pointerId,
		startX: point.x,
		startY: point.y,
		startedAt: performance.now(),
		moved: false,
		selecting: false,
		timer: null,
		capture: e.currentTarget as HTMLElement,
	};
	touchPress = press;
	press.timer = window.setTimeout(() => {
		if (!touchPress || touchPress !== press || press.moved) return;
		const hit = noteNear(press.startX, press.startY);
		if (!hit) return;
		press.selecting = true;
		// A long press is a selection, not a request for the browser's
		// context menu.
		ignoreClickUntil = performance.now() + 1500;
		store.selectPoint(pointOf(hit), false);
		sheet.value?.focus();
		try {
			press.capture.setPointerCapture(press.pointerId);
		} catch {
			// Pointer capture is a convenience; the release still ends the range.
		}
	}, LONG_PRESS_MS);
}

function onTouchPointerMove(e: PointerEvent) {
	if (e.pointerType !== "touch" || !touchPress) return;
	if (e.pointerId !== touchPress.pointerId) return;
	const point = localPoint(e);
	if (!point) return;
	if (touchPress.selecting) {
		if (e.cancelable) e.preventDefault();
		extendTouchSelection(point.x);
		return;
	}
	const dx = point.x - touchPress.startX;
	const dy = point.y - touchPress.startY;
	if (Math.hypot(dx, dy) > TAP_SLOP_PX) {
		touchPress.moved = true;
		clearPressTimer();
	}
}

function onTouchPointerUp(e: PointerEvent) {
	if (e.pointerType !== "touch" || !touchPress) return;
	if (e.pointerId !== touchPress.pointerId) return;
	const press = touchPress;
	const point = localPoint(e);
	clearPressTimer();
	ignoreClickUntil = performance.now() + 500;

	if (press.selecting) {
		try {
			press.capture.releasePointerCapture(press.pointerId);
		} catch {
			// Nothing to release if the browser already took the pointer away.
		}
		touchPress = null;
		return;
	}

	const elapsed = performance.now() - press.startedAt;
	const moved =
		press.moved ||
		!point ||
		Math.hypot(point.x - press.startX, point.y - press.startY) > TAP_SLOP_PX;
	touchPress = null;
	if (!point || moved || elapsed > LONG_PRESS_MS - 50) {
		lastTap = null;
		return;
	}

	const now = performance.now();
	if (
		lastTap &&
		now - lastTap.at <= DOUBLE_TAP_MS &&
		Math.hypot(point.x - lastTap.x, point.y - lastTap.y) <= DOUBLE_TAP_SLOP_PX
	) {
		lastTap = null;
		insertAtTap(point.x, point.y);
		return;
	}
	lastTap = { x: point.x, y: point.y, at: now };
	commitAt(point.x, point.y, false);
	sheet.value?.focus();
}

function onTouchPointerCancel(e: PointerEvent) {
	if (e.pointerType !== "touch") return;
	ignoreClickUntil = performance.now() + 500;
	finishTouchPress();
}

/** A long press is a selection, not a request for the browser's menu. */
function onTouchContextMenu(e: MouseEvent) {
	if (touchPress?.selecting || performance.now() < ignoreClickUntil) {
		e.preventDefault();
	}
}

/** The page scroller the score lives in; `main` owns the vertical scroll. */
function scrollContainer(): HTMLElement | null {
	return container.value?.closest("main") ?? null;
}

/**
 * Bring a slice of the engraved score into view when playback leaves the
 * comfortable part of the viewport. The playhead moves down the system, so it
 * only needs a scroll when it crosses the lower margin (or jumps back on a
 * repeat). A reader who scrolls away turns this off before the next tick.
 */
function revealDuringPlayback(top: number, bottom: number) {
	if (!store.isPlaying || !ui.followPlayhead) return;
	const main = scrollContainer();
	const el = container.value;
	if (!main || !el) return;
	// `top` is in canvas pixels; add the canvas offset inside the scroller.
	const contentTop =
		el.getBoundingClientRect().top -
		main.getBoundingClientRect().top +
		main.scrollTop;
	const y0 = contentTop + top * viewScale;
	const y1 = contentTop + bottom * viewScale;
	const viewHeight = main.clientHeight;
	const margin = Math.min(96, viewHeight * 0.2);
	const viewTop = main.scrollTop;
	// A playhead tick can arrive before the browser dispatches the scroll event
	// that the reader's gesture caused. Compare against where following left
	// the page so a manual move wins before the next tick scrolls it back.
	if (lastFollowViewTop !== null && Math.abs(viewTop - lastFollowViewTop) > 2) {
		ui.pauseFollowPlayhead();
		return;
	}
	if (y0 >= viewTop + margin && y1 <= viewTop + viewHeight - margin) {
		lastFollowViewTop = viewTop;
		return;
	}
	const target = Math.max(
		0,
		Math.min(y0 - viewHeight * 0.3, main.scrollHeight - main.clientHeight),
	);
	if (Math.abs(target - viewTop) < 2) {
		lastFollowViewTop = viewTop;
		return;
	}
	lastFollowScrollTop = target;
	lastFollowScrollAt = performance.now();
	main.scrollTop = target;
	lastFollowViewTop = target;
}

/**
 * A playhead can sit in a system that the windowed engraver left out because
 * the reader scrolled away. Derive that system from the performance order and
 * scroll there; the scroll event then asks for the system to be drawn.
 */
function revealPlaybackMeasure(tick: number) {
	if (!store.isPlaying || !ui.followPlayhead) return;
	if (lastSystemHeight <= 0 || lastMeasuresPerSystem <= 0) return;
	const span = performanceMeasures(store.score).find(
		(s) => tick >= s.startTick && tick < s.endTick,
	);
	if (!span) return;
	const system = Math.floor(span.measure / lastMeasuresPerSystem);
	const top = systemTops[system] ?? 10 + system * lastSystemHeight;
	revealDuringPlayback(top, top + lastSystemHeight);
}

function updatePlayhead() {
	const tick = store.playbackTick;
	if (tick < 0) {
		playheadStyle.value = null;
		return;
	}
	const span = tickSpans.find((s) => tick >= s.startTick && tick < s.endTick);
	if (!span) {
		// A stale overlay would sit on top of a system that no longer holds the
		// playhead. Hide it and, when following, ask for that system to be drawn.
		playheadStyle.value = null;
		revealPlaybackMeasure(tick);
		return;
	}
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
	revealDuringPlayback(span.y0, span.y1);
}

/**
 * A wheel, touch drag or scrollbar grab is a deliberate move away from the
 * playhead. Listening to the gesture catches it before the next playback tick,
 * which would otherwise scroll the page back first.
 */
function onManualScroll(event: Event) {
	if (!store.isPlaying || !ui.followPlayhead) return;
	if (event.type === "pointerdown" && event.target !== event.currentTarget) {
		return;
	}
	ui.pauseFollowPlayhead();
}

let resizeObserver: ResizeObserver | null = null;
let unregisterFullRenderer: (() => void) | null = null;
let scrollElement: HTMLElement | null = null;
let pageBreakpoint: MediaQueryList | null = null;

function syncPageBreakpoint() {
	wideEnough.value = pageBreakpoint?.matches ?? false;
	queueRender();
}

let renderQueued = false;
function queueRender() {
	if (renderQueued) return;
	renderQueued = true;
	requestAnimationFrame(() => {
		renderQueued = false;
		render();
	});
}

/**
 * A scroll only needs a redraw when the set of visible systems changes. The
 * score can be tens of thousands of pixels tall; redrawing on every scroll
 * event would make the page fight the wheel.
 */
function onScroll(event: Event) {
	const main = scrollContainer();
	if (main && event.target === main && store.isPlaying && ui.followPlayhead) {
		const expected = lastFollowScrollTop;
		lastFollowScrollTop = null;
		if (
			performance.now() - lastFollowScrollAt > 200 &&
			(expected === null || Math.abs(main.scrollTop - expected) > 2)
		) {
			ui.pauseFollowPlayhead();
		}
	}

	const el = container.value;
	if (!el || systemTops.length === 0 || lastSystemHeight <= 0) return;
	const viewportTop = -el.getBoundingClientRect().top / viewScale;
	const viewportBottom = viewportTop + (window.innerHeight || 900) / viewScale;
	let first = systemTops.length;
	for (let system = 0; system < systemTops.length; system++) {
		if (
			systemTops[system] + lastSystemHeight >=
			viewportTop - WINDOW_BUFFER_PX
		) {
			first = system;
			break;
		}
	}
	let last = 0;
	for (let system = 0; system < systemTops.length; system++) {
		if (systemTops[system] <= viewportBottom + WINDOW_BUFFER_PX) {
			last = system;
		} else {
			break;
		}
	}
	if (first !== renderedFirstSystem || last !== renderedLastSystem) {
		queueRender();
	}
}

onMounted(() => {
	nextTick(render);
	resizeObserver = new ResizeObserver(queueRender);
	if (container.value) resizeObserver.observe(container.value);
	unregisterFullRenderer = registerFullRenderer(() => {
		renderEverything = true;
		render();
		// Print and image export clone the continuous drawing synchronously.
		// Restore the reader's view on the next frame, after the clone is made.
		if (settings.scorePages || settings.scoreZoom !== 1) {
			requestAnimationFrame(queueRender);
		}
	});
	scrollElement = scrollContainer();
	scrollElement?.addEventListener("wheel", onManualScroll, { passive: true });
	scrollElement?.addEventListener("touchmove", onManualScroll, {
		passive: true,
	});
	scrollElement?.addEventListener("pointerdown", onManualScroll, {
		passive: true,
	});
	pageBreakpoint = window.matchMedia(
		`(min-width: ${SCORE_PAGES_MIN_VIEWPORT}px)`,
	);
	wideEnough.value = pageBreakpoint.matches;
	pageBreakpoint.addEventListener("change", syncPageBreakpoint);
	window.addEventListener("resize", queueRender);
	window.addEventListener("scroll", onScroll, {
		passive: true,
		capture: true,
	});
});
onBeforeUnmount(() => {
	resizeObserver?.disconnect();
	unregisterFullRenderer?.();
	scrollElement?.removeEventListener("wheel", onManualScroll);
	scrollElement?.removeEventListener("touchmove", onManualScroll);
	scrollElement?.removeEventListener("pointerdown", onManualScroll);
	pageBreakpoint?.removeEventListener("change", syncPageBreakpoint);
	window.removeEventListener("resize", queueRender);
	window.removeEventListener("scroll", onScroll, { capture: true });
});

watch(() => store.score, queueRender, { deep: true });
watch(() => store.cursor, updateEmphasis, { deep: true });
watch(() => store.selection, updateEmphasis, { deep: true });
watch(() => settings.concertPitch, queueRender);
watch([() => settings.scoreZoom, () => settings.scorePages], () => {
	// Re-engraving changes the scroll height. Keep the same relative place,
	// unless playback is holding the view on the playhead already.
	const main = scrollContainer();
	const keepPlace = !store.isPlaying || !ui.followPlayhead;
	const ratio =
		main && main.scrollHeight > main.clientHeight
			? main.scrollTop / (main.scrollHeight - main.clientHeight)
			: 0;
	queueRender();
	if (keepPlace) {
		requestAnimationFrame(() => {
			if (!main) return;
			const range = main.scrollHeight - main.clientHeight;
			if (range > 0) main.scrollTop = ratio * range;
		});
	}
});
watch(() => store.playbackTick, updatePlayhead);
// A fresh playback starts in follow mode. Manual scrolling can turn it off
// without stopping the music; the visible control turns it back on.
watch(
	() => store.isPlaying,
	(playing, wasPlaying) => {
		if (!playing) {
			lastFollowViewTop = null;
			return;
		}
		if (!wasPlaying) {
			lastFollowViewTop = null;
			ui.followPlayhead = true;
		}
	},
);
watch(
	() => ui.followPlayhead,
	(following) => {
		if (following && store.isPlaying) {
			lastFollowViewTop = null;
			updatePlayhead();
		}
	},
);
// Escape from a dialog or a text field hands the keyboard back here.
watch(
	() => ui.focusScoreRequest,
	() => sheet.value?.focus(),
);
</script>

<template>
	<div ref="root" class="relative flex min-h-0 flex-1 flex-col">
		<div
			id="score"
			ref="sheet"
			tabindex="0"
			role="group"
			aria-roledescription="score editor"
			:aria-label="scoreAriaLabel"
			aria-keyshortcuts="A B C D E F G"
			:class="[
				'sheet score-canvas relative flex-1 rounded-[3px] pb-6',
				pagedView ? 'sheet-paged' : '',
			]"
			style="touch-action: pan-y pinch-zoom"
			@click="onClick"
			@pointerdown="onTouchPointerDown"
			@pointermove="onTouchPointerMove"
			@pointerup="onTouchPointerUp"
			@pointercancel="onTouchPointerCancel"
			@contextmenu="onTouchContextMenu"
		>
			<div
				ref="container"
				aria-hidden="true"
				class="w-full cursor-text overflow-x-hidden"
			></div>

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
			data-playhead
			:style="playheadStyle"
		></div>
	</div>
</template>
