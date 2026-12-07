import { defineStore } from "pinia";
import { markRaw } from "vue";
import { toast } from "vue-sonner";

import {
	barCount as scoreBarCount,
	barIsEmpty,
	deleteBar as deleteBarAt,
	insertBar as insertBarAt,
	joinNextBar as joinBarAt,
	measureOfEvent,
	measureStartIndices,
	setPickup as setPickupTicks,
	splitBarAtEvent,
	tidyMarks,
} from "@/core/bars";
import { chordTextFromNotes, normalizeChord } from "@/core/chord-symbol";
import { type CloudConflict, CloudConflictError } from "@/core/cloud-sync";
import {
	MAX_HISTORY_ENTRIES,
	MAX_HISTORY_BYTES,
	trimHistory,
} from "@/core/history";
import {
	DRUMS,
	type DrumDef,
	drumForDeviceNote,
	getDrum,
	getInstrument,
	tuningFor,
	writtenTransposeFor,
} from "@/core/instruments";
import { kitFits } from "@/core/kits";
import { layoutFor } from "@/core/layout";
import {
	normalizeScore,
	stavesForInstrument,
	stavesForPart,
} from "@/core/migrate";
import { clampVolume, hasAudiblePart } from "@/core/mix";
import {
	type Articulation,
	type DrumKey,
	type Duration,
	type Dynamic,
	type Lyric,
	type MeasureMark,
	type NotePitch,
	type Part,
	PPQ,
	type Score,
	type ScoreEvent,
	type ScoreLayout,
	type Staff,
	eventStartTicks,
	newId,
	partEvents,
	sliceMeasures,
	staffVoice,
	staffVoices,
} from "@/core/model";
import {
	findStringFret,
	nearestSoundingForLetter,
	soundingFretMidi,
	writtenViewOffset,
} from "@/core/pitch";
import { player } from "@/core/playback";
import {
	performanceRangeForLoop,
	performanceTickForSource,
} from "@/core/practice";
import {
	type ClipboardPayload,
	type SelectionPoint,
	type SelectionRange,
	adaptEventsForPart,
	cloneEvent,
	copyEvents,
	selectedEvents as eventsInSelection,
	selectionContains,
	selectionMeasureSpan as measureSpanOf,
	selectionRange as rangeOf,
} from "@/core/selection";
import { soundbank } from "@/core/soundbank";
import { updateLocalScoreCloud } from "@/lib/local-store";
import {
	createCloudScore,
	deleteCloudScore,
	fetchCloudScore,
	getCloudScoreMeta,
	overwriteCloudScore,
	updateCloudScore,
} from "@/lib/scores";
import { isCloudConfigured } from "@/lib/supabase";
import { useAuthStore } from "@/stores/auth";
import { useDiagnosticsStore } from "@/stores/diagnostics";
import { usePracticeStore } from "@/stores/practice";
import {
	readDefaultInstrumentId,
	readKitFor,
	useSettingsStore,
} from "@/stores/settings";
import { useUiStore } from "@/stores/ui";

/**
 * The recording a transcription came from, kept so it can be played under the
 * score. Session-only: an AudioBuffer cannot be serialized, so this never
 * reaches the cloud, undo history, or localStorage.
 */
export interface SourceAudio {
	buffer: AudioBuffer;
	/** Seconds into the recording that score tick 0 corresponds to. */
	offsetSec: number;
	/** Tempo the alignment was computed at — playback rate-compensates edits. */
	tempo: number;
	name: string;
}

export interface Cursor {
	partIndex: number;
	/**
	 * Which staff of the part is being written. Always 0 for a one-staff
	 * instrument; piano is where it moves between the hands.
	 */
	staffIndex: number;
	/**
	 * Which independent voice on the staff is being written. Voice 1 is 0;
	 * additional voices live in `staff.voices` in the same order.
	 */
	voiceIndex: number;
	/** Index into the current voice's events. Equal to length = append position. */
	eventIndex: number;
}

/** A crashed session's record, held until the banner is answered. */
export interface PendingRecovery {
	id: string;
	title: string;
}

/** How the current score stands with the copy on this device. */
export type SaveState = "saved" | "saving" | "unsaved";

/**
 * One undo step: the score before an edit, where it was stored, and what the
 * edit was.
 *
 * The label travels with the snapshot rather than being looked up when the
 * command is built, so the palette can say what Undo will actually take back
 * even after a dozen edits have pushed the original action out of reach.
 * The storage ids travel too: undoing back across opening another score must
 * put autosave back on the record it came from, or the next write lands in the
 * wrong score's file.
 */
export interface HistoryEntry {
	snapshot: string;
	label: string;
	localId: string | null;
	cloudId: string | null;
	cloudVersion: number | null;
	cloudOwnerId: string | null;
}

interface ScoreState {
	score: Score;
	cursor: Cursor;
	/**
	 * The two ends of a range selection. The anchor stays where the selection
	 * began; the focus follows shift-click and shift-arrow. Both live in one
	 * staff and voice; see `core/selection.ts` for why a range does not span
	 * independent timelines.
	 */
	selectionAnchor: SelectionPoint | null;
	selectionFocus: SelectionPoint | null;
	/** The last copied passage, kept in this session rather than the OS clipboard. */
	clipboard: ClipboardPayload | null;
	selectedDuration: Duration;
	dotted: boolean;
	isPlaying: boolean;
	playbackTick: number;
	undoStack: HistoryEntry[];
	redoStack: HistoryEntry[];
	/** Pending multi-digit fret entry on tab. */
	fretBuffer: string;
	fretBufferAt: number;
	/** Supabase row id when the score came from / was saved to the cloud. */
	cloudId: string | null;
	/** The row version this device last saw, for an optimistic save. */
	cloudVersion: number | null;
	/** The account that owns `cloudId`, so an account switch can drop it. */
	cloudOwnerId: string | null;
	/** A save that lost the version race, waiting for a choice. */
	cloudConflict: CloudConflict | null;
	saving: boolean;
	/** A cloud save that failed offline, waiting for the connection to return. */
	cloudDirty: boolean;
	/** IndexedDB record behind this score, once autosave has written one. */
	localId: string | null;
	saveState: SaveState;
	/** A crashed session's record, waiting for Restore or Discard. */
	pendingRecovery: PendingRecovery | null;
	/** Recording behind the current score, when it came from Transcribe audio. */
	sourceAudio: SourceAudio | null;
	/** Whether Play also runs the recording underneath the score. */
	playAlong: boolean;
}

/**
 * A blank score, written for whichever instrument this person plays.
 *
 * The default is read rather than passed at construction time because the very
 * first score exists before anything has had a chance to hand it one.
 */
function makeDefaultScore(
	instrumentId = readDefaultInstrumentId(),
	kitId = readKitFor(instrumentId),
): Score {
	const instr = getInstrument(instrumentId);
	return {
		title: "Untitled Score",
		composer: "",
		tempo: 120,
		timeSig: { beats: 4, beatValue: 4 },
		keyFifths: 0,
		parts: [
			{
				id: newId(),
				instrumentId: instr.id,
				name: instr.name,
				kitId,
				staves: stavesForInstrument(instr.id),
			},
		],
	};
}

const FRET_BUFFER_MS = 600;

/**
 * The drum voice closest to a pitch, for turning a melody into a kit part.
 *
 * There is no right answer here — a pitch is not a drum — but dropping the
 * notes would be worse than reading them as the voice that sits nearest on the
 * staff. An exact or aliased device note wins before this is consulted.
 */
function nearestDrum(midi: number): DrumDef {
	return DRUMS.reduce((best, drum) =>
		Math.abs(drum.gmMidi - midi) < Math.abs(best.gmMidi - midi) ? drum : best,
	);
}

/** Boolean marks the palette and rail can toggle on the current bar. */
export type MeasureFlag =
	| "repeatStart"
	| "segno"
	| "coda"
	| "toCoda"
	| "fine"
	| "dcAlFine"
	| "dsAlCoda";

/**
 * Keep the mark list ordered and free of placeholder objects.
 *
 * A mark exists only while it carries a fact. Merging two edits to the same bar
 * is `tidyMarks`' job; dropping the shell left after the last fact is removed
 * belongs here, so a cleared bar vanishes from the file rather than lingering
 * as `{ measure: 4 }`.
 */
function pruneMarks(score: Score): void {
	tidyMarks(score);
	const kept = (score.marks ?? []).filter((mark) =>
		Object.keys(mark).some((key) => key !== "measure"),
	);
	score.marks = kept.length > 0 ? kept : undefined;
}

/** Merge one patch into the mark on a bar, removing fields set to undefined. */
function writeMark(
	score: Score,
	measure: number,
	patch: Partial<MeasureMark>,
): void {
	const marks = (score.marks ?? []).filter((mark) => mark.measure !== measure);
	const existing = (score.marks ?? []).find(
		(mark) => mark.measure === measure,
	) ?? { measure };
	const merged = { ...existing, ...patch, measure } as MeasureMark;
	for (const key of Object.keys(merged)) {
		if (
			key !== "measure" &&
			(merged as unknown as Record<string, unknown>)[key] === undefined
		) {
			delete (merged as unknown as Record<string, unknown>)[key];
		}
	}
	marks.push(merged);
	score.marks = marks;
	pruneMarks(score);
}

export const useScoreStore = defineStore("score", {
	state: (): ScoreState => ({
		score: makeDefaultScore(),
		cursor: { partIndex: 0, staffIndex: 0, eventIndex: 0, voiceIndex: 0 },
		selectionAnchor: null,
		selectionFocus: null,
		clipboard: null,
		selectedDuration: "q",
		dotted: false,
		isPlaying: false,
		playbackTick: -1,
		undoStack: [],
		redoStack: [],
		fretBuffer: "",
		fretBufferAt: 0,
		cloudId: null,
		cloudVersion: null,
		cloudOwnerId: null,
		cloudConflict: null,
		saving: false,
		cloudDirty: false,
		localId: null,
		saveState: "saved",
		pendingRecovery: null,
		sourceAudio: null,
		playAlong: false,
	}),

	getters: {
		currentPart(state): Part | null {
			return state.score.parts[state.cursor.partIndex] ?? null;
		},
		/** The staff the cursor is on: the upper hand of a piano, usually. */
		currentStaff(state): Staff | null {
			const part = state.score.parts[state.cursor.partIndex];
			return part?.staves[state.cursor.staffIndex] ?? null;
		},
		/**
		 * The events of the voice being written.
		 *
		 * Voice 1 is the staff's own `events`; every edit reads and writes through
		 * this getter so a second voice cannot quietly land in the first.
		 */
		currentVoiceEvents(state): ScoreEvent[] {
			const part = state.score.parts[state.cursor.partIndex];
			const staff = part?.staves[state.cursor.staffIndex];
			return staff ? staffVoice(staff, state.cursor.voiceIndex) : [];
		},
		/** The normalized range, or null when the two ends are in different lanes. */
		selection(state): SelectionRange | null {
			return rangeOf(state.selectionAnchor, state.selectionFocus);
		},
		hasSelection(state): boolean {
			const range = rangeOf(state.selectionAnchor, state.selectionFocus);
			if (!range) return false;
			const part = state.score.parts[range.partIndex];
			return eventsInSelection(part, range).length > 0;
		},
		/** The events inside the selection, in written order. */
		selectionEvents(state): ScoreEvent[] {
			const range = rangeOf(state.selectionAnchor, state.selectionFocus);
			const part = range ? state.score.parts[range.partIndex] : null;
			return eventsInSelection(part, range);
		},
		/** A short sentence for the status line and rail. */
		selectionLabel(state): string {
			const range = rangeOf(state.selectionAnchor, state.selectionFocus);
			const part = range ? state.score.parts[range.partIndex] : null;
			const selected = eventsInSelection(part, range);
			const count = selected.length;
			if (!range || count === 0) return "";
			const staff = part?.staves[range.staffIndex];
			const events = staff ? staffVoice(staff, range.voiceIndex) : [];
			const span = measureSpanOf(
				events,
				range,
				state.score.timeSig,
				state.score.pickup,
			);
			const bars = span
				? span.startMeasure === span.endMeasure
					? `Bar ${span.startMeasure + 1}`
					: `Bars ${span.startMeasure + 1}–${span.endMeasure + 1}`
				: "";
			return `${bars ? `${bars} · ` : ""}${count} ${
				count === 1 ? "event" : "events"
			} selected`;
		},
		/** The written bars the selection touches, for the practice loop. */
		selectionMeasures(
			state,
		): { startMeasure: number; endMeasure: number } | null {
			const range = rangeOf(state.selectionAnchor, state.selectionFocus);
			if (!range) return null;
			const part = state.score.parts[range.partIndex];
			const staff = part?.staves[range.staffIndex];
			const events = staff ? staffVoice(staff, range.voiceIndex) : [];
			return measureSpanOf(
				events,
				range,
				state.score.timeSig,
				state.score.pickup,
			);
		},
		/** Whether a point is inside the current selection. */
		isSelected(state): (point: SelectionPoint) => boolean {
			const range = rangeOf(state.selectionAnchor, state.selectionFocus);
			return (point) => selectionContains(range, point);
		},
		/** How many independent voices the current staff carries, voice 1 included. */
		currentVoiceCount(state): number {
			const part = state.score.parts[state.cursor.partIndex];
			const staff = part?.staves[state.cursor.staffIndex];
			return staff ? staffVoices(staff).length : 1;
		},
		currentEvent(state): ScoreEvent | null {
			const part = state.score.parts[state.cursor.partIndex];
			const staff = part?.staves[state.cursor.staffIndex];
			return staff
				? (staffVoice(staff, state.cursor.voiceIndex)[
						state.cursor.eventIndex
					] ?? null)
				: null;
		},
		/** The written dynamic on the note under the cursor, if it has one. */
		currentDynamic(state): Dynamic | null {
			const part = state.score.parts[state.cursor.partIndex];
			const staff = part?.staves[state.cursor.staffIndex];
			if (!staff) return null;
			return (
				staffVoice(staff, state.cursor.voiceIndex)[state.cursor.eventIndex]
					?.dynamic ?? null
			);
		},
		/** The chord symbol on the event under the cursor, or null. */
		currentChord(state): string | null {
			const part = state.score.parts[state.cursor.partIndex];
			const staff = part?.staves[state.cursor.staffIndex];
			if (!staff) return null;
			return (
				staffVoice(staff, state.cursor.voiceIndex)[state.cursor.eventIndex]
					?.chord ?? null
			);
		},
		/** The articulations on the note under the cursor, in written order. */
		currentArticulations(state): Articulation[] {
			const part = state.score.parts[state.cursor.partIndex];
			const staff = part?.staves[state.cursor.staffIndex];
			if (!staff) return [];
			return [
				...(staffVoice(staff, state.cursor.voiceIndex)[state.cursor.eventIndex]
					?.articulations ?? []),
			];
		},
		/** Whether the note under the cursor is written tied forward. */
		hasTie(state): boolean {
			const part = state.score.parts[state.cursor.partIndex];
			const staff = part?.staves[state.cursor.staffIndex];
			if (!staff) return false;
			return (
				staffVoice(staff, state.cursor.voiceIndex)[state.cursor.eventIndex]
					?.tieToNext === true
			);
		},
		/** Whether the note under the cursor starts or ends a slur. */
		hasSlur(state): boolean {
			const part = state.score.parts[state.cursor.partIndex];
			const staff = part?.staves[state.cursor.staffIndex];
			const event = staff
				? staffVoice(staff, state.cursor.voiceIndex)[state.cursor.eventIndex]
				: undefined;
			return event?.slurStart === true || event?.slurEnd === true;
		},
		/**
		 * The written bar the cursor is in, zero based with a pickup at 0.
		 *
		 * The blank measure after the last event is a real append position, so
		 * an empty current voice still lands on bar 0 rather than nowhere.
		 */
		currentMeasure(state): number {
			const part = state.score.parts[state.cursor.partIndex];
			const staff = part?.staves[state.cursor.staffIndex];
			const events = staff ? staffVoice(staff, state.cursor.voiceIndex) : [];
			return measureOfEvent(
				events,
				state.score.timeSig,
				state.cursor.eventIndex,
				state.score.pickup,
			);
		},
		/** How many written bars the longest voice holds. */
		writtenBarCount(state): number {
			return scoreBarCount(state.score);
		},
		/** Whether there is a bar after the one under the cursor. */
		hasNextBar(state): boolean {
			const part = state.score.parts[state.cursor.partIndex];
			const staff = part?.staves[state.cursor.staffIndex];
			const events = staff ? staffVoice(staff, state.cursor.voiceIndex) : [];
			const here = measureOfEvent(
				events,
				state.score.timeSig,
				state.cursor.eventIndex,
				state.score.pickup,
			);
			return here + 1 < scoreBarCount(state.score);
		},
		/**
		 * Whether the next bar has a sounding note.
		 *
		 * This is what makes Join honest: the implicit barline has no object to
		 * remove, so only an empty bar can be taken away without deleting music.
		 */
		nextBarHasMusic(state): boolean {
			const part = state.score.parts[state.cursor.partIndex];
			const staff = part?.staves[state.cursor.staffIndex];
			const events = staff ? staffVoice(staff, state.cursor.voiceIndex) : [];
			const here = measureOfEvent(
				events,
				state.score.timeSig,
				state.cursor.eventIndex,
				state.score.pickup,
			);
			return (
				here + 1 < scoreBarCount(state.score) &&
				!barIsEmpty(state.score, here + 1)
			);
		},
		/**
		 * Whether anything is written anywhere yet. An empty score has nothing to
		 * disagree with, which is what makes it safe for a recording to set the
		 * tempo rather than follow it.
		 */
		hasNotes(state): boolean {
			return state.score.parts.some((part) => partEvents(part).length > 0);
		},
		/** The print page setup, with the defaults filled in. */
		layout(state) {
			return layoutFor(state.score);
		},
		/** Whether the copy on this device is behind the screen. */
		hasUnsavedChanges(state): boolean {
			return state.saveState !== "saved";
		},
		/** The masthead's short answer to "is my work safe?". */
		saveLabel(state): string {
			if (state.saveState === "saving") return "Saving…";
			if (state.saveState === "unsaved") return "Unsaved";
			return "Saved";
		},
		/** What Ctrl+Z would take back, or null when there is nothing to undo. */
		undoLabel(state): string | null {
			return state.undoStack[state.undoStack.length - 1]?.label ?? null;
		},
		/** What Ctrl+Y would put back, or null when there is nothing to redo. */
		redoLabel(state): string | null {
			return state.redoStack[state.redoStack.length - 1]?.label ?? null;
		},
		/**
		 * Semitones the current part is written above sounding, from the file it
		 * came from or from the instrument registry.
		 *
		 * This is a fact about the part, so it does not change with the view:
		 * the status bar uses it to say whether the part transposes at all.
		 */
		currentWrittenTranspose(state): number {
			const part = state.score.parts[state.cursor.partIndex];
			return part ? writtenTransposeFor(part) : 0;
		},
		/**
		 * The offset a part is drawn and entered with right now.
		 *
		 * A function rather than one number because the canvas draws every
		 * part, and concert view is a global reading of all of them. Called
		 * from getters and actions, so it has to see the settings store's
		 * current state rather than a snapshot taken at construction.
		 */
		displayOffsetFor:
			(_state) =>
			(part: Part | null | undefined): number => {
				if (!part) return 0;
				return writtenViewOffset(
					writtenTransposeFor(part),
					useSettingsStore().concertPitch,
				);
			},
		/**
		 * How many notes in a part fall outside another instrument's range.
		 *
		 * A warning rather than a gate: a part can be moved to a smaller
		 * instrument without losing notes, and the rail says what will not sound
		 * before the change is made. Grace notes count too — they are played, so
		 * a range that excludes them should say so.
		 */
		outOfRangeCount:
			(state) =>
			(partIndex: number, instrumentId: string): number => {
				const part = state.score.parts[partIndex];
				if (!part) return 0;
				const [low, high] = getInstrument(instrumentId).range;
				let count = 0;
				for (const event of partEvents(part)) {
					const notes = event.graceNotes
						? [...event.notes, ...event.graceNotes]
						: event.notes;
					for (const note of notes) {
						if (note.midi < low || note.midi > high) count++;
					}
				}
				return count;
			},
	},

	actions: {
		// ----- history -----
		/**
		 * Remember the score as it stands, under a name for what comes next.
		 *
		 * `label` is active voice and starts with a verb — "Change the tempo" —
		 * because it is read as "Undo: Change the tempo" in the palette and as
		 * the answer to what a press of Ctrl+Z will take back.
		 */
		snapshot(label = "Edit") {
			this.undoStack.push({
				snapshot: JSON.stringify(this.score),
				label,
				localId: this.localId,
				cloudId: this.cloudId,
				cloudVersion: this.cloudVersion,
				cloudOwnerId: this.cloudOwnerId,
			});
			this.undoStack = trimHistory(
				this.undoStack,
				MAX_HISTORY_ENTRIES,
				MAX_HISTORY_BYTES,
			);
			this.redoStack = [];
		},
		undo() {
			const entry = this.undoStack.pop();
			if (!entry) return;
			this.redoStack.push({
				snapshot: JSON.stringify(this.score),
				label: entry.label,
				localId: this.localId,
				cloudId: this.cloudId,
				cloudVersion: this.cloudVersion,
				cloudOwnerId: this.cloudOwnerId,
			});
			this.redoStack = trimHistory(
				this.redoStack,
				MAX_HISTORY_ENTRIES,
				MAX_HISTORY_BYTES,
			);
			this.score = JSON.parse(entry.snapshot);
			this.localId = entry.localId;
			this.cloudId = entry.cloudId;
			this.cloudVersion = entry.cloudVersion;
			this.cloudOwnerId = entry.cloudOwnerId;
			this.cloudConflict = null;
			this.clampCursor();
			this.clearSelection();
			useUiStore().announce(`Undo: ${entry.label}`);
		},
		redo() {
			const entry = this.redoStack.pop();
			if (!entry) return;
			this.undoStack.push({
				snapshot: JSON.stringify(this.score),
				label: entry.label,
				localId: this.localId,
				cloudId: this.cloudId,
				cloudVersion: this.cloudVersion,
				cloudOwnerId: this.cloudOwnerId,
			});
			this.undoStack = trimHistory(
				this.undoStack,
				MAX_HISTORY_ENTRIES,
				MAX_HISTORY_BYTES,
			);
			this.score = JSON.parse(entry.snapshot);
			this.localId = entry.localId;
			this.cloudId = entry.cloudId;
			this.cloudVersion = entry.cloudVersion;
			this.cloudOwnerId = entry.cloudOwnerId;
			this.cloudConflict = null;
			this.clampCursor();
			this.clearSelection();
			useUiStore().announce(`Redo: ${entry.label}`);
		},

		// ----- local autosave -----
		setLocalId(id: string | null) {
			this.localId = id;
		},
		/**
		 * Forget a deleted record in the undo and redo stacks.
		 *
		 * History entries carry the record id they belonged to, so undoing past
		 * a delete would otherwise put autosave back on the id this device just
		 * removed. Clearing it lets the next write start a fresh record.
		 */
		forgetLocalId(id: string) {
			const scrub = (entries: HistoryEntry[]): HistoryEntry[] =>
				entries.map((entry) =>
					entry.localId === id ? { ...entry, localId: null } : entry,
				);
			this.undoStack = scrub(this.undoStack);
			this.redoStack = scrub(this.redoStack);
		},

		/**
		 * Drop a cloud pointer that belongs to a different account.
		 *
		 * `cloudId` outlives sign-out in IndexedDB, and RLS makes every later
		 * action fail closed — but the app should also stop claiming the row is
		 * its own. A legacy record with no recorded owner adopts the current
		 * account; a known different owner clears the pointer.
		 */
		reconcileCloudOwner(ownerId: string | null) {
			if (ownerId === null) return;
			if (!this.cloudId) {
				this.cloudOwnerId = ownerId;
				return;
			}
			if (!this.cloudOwnerId) {
				this.cloudOwnerId = ownerId;
				return;
			}
			if (this.cloudOwnerId !== ownerId) {
				this.cloudId = null;
				this.cloudVersion = null;
				this.cloudOwnerId = ownerId;
				this.cloudConflict = null;
				this.cloudDirty = false;
			}
		},
		markUnsaved() {
			this.saveState = "unsaved";
		},
		markSaving() {
			this.saveState = "saving";
		},
		markSaved() {
			this.saveState = "saved";
		},
		setPendingRecovery(pending: PendingRecovery | null) {
			this.pendingRecovery = pending;
		},

		/**
		 * Replace the score with a record recovered from this device.
		 *
		 * Deliberately not a snapshot: restoring is not an edit to what is on
		 * screen, and undoing back to the blank page you were rescued from would
		 * be a worse surprise than having no undo step at all. The cursor starts
		 * at the top so the recovered music is the first thing in view.
		 */
		restoreLocal(
			score: Score,
			id: string,
			cloudId: string | null = null,
			cloudVersion: number | null = null,
			cloudOwnerId: string | null = null,
		) {
			this.score = normalizeScore(score);
			this.normalizeKits();
			this.cursor = {
				partIndex: 0,
				staffIndex: 0,
				eventIndex: 0,
				voiceIndex: 0,
			};
			this.localId = id;
			this.pendingRecovery = null;
			// A local record may still point at an explicit cloud copy; the
			// recording belongs to the piece, not to this one.
			this.cloudId = cloudId;
			this.cloudVersion = cloudVersion;
			this.cloudOwnerId = cloudOwnerId;
			this.cloudConflict = null;
			this.cloudDirty = false;
			this.clearSelection();
			this.setSourceAudio(null);
		},

		// ----- score / parts -----
		loadScore(
			score: Score,
			cloudId: string | null = null,
			cloudVersion: number | null = null,
			cloudOwnerId: string | null = null,
		) {
			this.snapshot("Open a score");
			this.score = normalizeScore(score);
			this.normalizeKits();
			this.cursor = {
				partIndex: 0,
				staffIndex: 0,
				eventIndex: 0,
				voiceIndex: 0,
			};
			this.clearSelection();
			this.cloudId = cloudId;
			this.cloudVersion = cloudVersion;
			this.cloudOwnerId = cloudOwnerId;
			this.cloudConflict = null;
			this.cloudDirty = false;
			// A different piece earns its own record on the next autosave.
			this.localId = null;
			// A different score no longer matches the recording. The transcription
			// dialog re-attaches it right after loading the score it produced.
			this.setSourceAudio(null);
		},
		newScore() {
			this.snapshot("Start a new score");
			const settings = useSettingsStore();
			this.score = makeDefaultScore(
				settings.defaultInstrumentId,
				settings.kitFor(settings.defaultInstrumentId),
			);
			this.cursor = {
				partIndex: 0,
				staffIndex: 0,
				eventIndex: 0,
				voiceIndex: 0,
			};
			this.clearSelection();
			this.cloudId = null;
			this.cloudVersion = null;
			this.cloudOwnerId = null;
			this.cloudConflict = null;
			this.localId = null;
			this.cloudDirty = false;
			this.setSourceAudio(null);
		},

		/** Attach (or drop) the recording the current score was transcribed from. */
		setSourceAudio(audio: SourceAudio | null) {
			// markRaw: an AudioBuffer wrapped in a reactive proxy cannot be handed
			// back to Web Audio, and there is nothing to react to inside it anyway.
			this.sourceAudio = audio ? markRaw(audio) : null;
			this.playAlong = audio !== null;
		},

		/** Save to Supabase: update the existing row or create a new one. */
		async saveToCloud() {
			if (this.saving) return;
			// Say what is actually true: there is no backend here to sign in to.
			if (!isCloudConfigured) {
				toast.error(
					"Cloud sync is not configured in this build. Scores are saved on this device.",
				);
				return;
			}
			const auth = useAuthStore();
			if (!auth.user) {
				toast.error("Sign in with Google to save scores to the cloud");
				return;
			}
			const ownerId = auth.user.id;
			this.saving = true;
			try {
				const plain: Score = JSON.parse(JSON.stringify(this.score));
				let created = false;
				const rowId = this.cloudId;
				if (rowId) {
					// A row opened before versions existed has no local version yet;
					// read it once rather than guessing.
					const expected =
						this.cloudVersion ??
						(await getCloudScoreMeta(rowId))?.version ??
						null;
					if (expected === null) {
						const result = await createCloudScore(plain);
						this.cloudId = result.id;
						this.cloudVersion = result.version;
						created = true;
					} else {
						const result = await updateCloudScore(rowId, plain, expected);
						this.cloudVersion = result.version;
					}
				} else {
					const result = await createCloudScore(plain);
					this.cloudId = result.id;
					this.cloudVersion = result.version;
					created = true;
				}
				this.cloudOwnerId = ownerId;
				this.cloudDirty = false;
				this.cloudConflict = null;
				if (this.localId && this.cloudId) {
					void updateLocalScoreCloud(
						this.localId,
						this.cloudId,
						this.cloudVersion,
						ownerId,
					);
				}
				useDiagnosticsStore().record("cloud_saved", { created });
				toast.success(`Saved "${this.score.title || "Untitled Score"}"`);
			} catch (err) {
				if (err instanceof CloudConflictError) {
					// Not a lost save: the local copy is intact. The dialog offers
					// overwrite, open the server copy, or save a new copy.
					this.cloudConflict = err.conflict;
					this.cloudDirty = false;
					toast.info(
						"This score changed in the cloud — choose which copy to keep.",
					);
				} else if (typeof navigator !== "undefined" && !navigator.onLine) {
					// A connection that dropped is not a lost score: the local copy is
					// already safe. Remember the cloud copy is behind and let the
					// `online` listener retry it instead of making the person hunt for
					// the command again.
					this.cloudDirty = true;
					toast.info(
						"Saved on this device. The cloud copy will retry when you are online.",
					);
				} else {
					toast.error(err instanceof Error ? err.message : "Save failed");
				}
			} finally {
				this.saving = false;
			}
		},

		/** Retry a cloud save that was waiting for a connection. */
		async retryCloudSave() {
			if (!this.cloudDirty || this.cloudConflict) return;
			if (typeof navigator !== "undefined" && !navigator.onLine) return;
			await this.saveToCloud();
		},

		/** Resolve a version conflict without losing either side. */
		async overwriteCloudCopy() {
			const conflict = this.cloudConflict;
			if (!conflict || this.saving) return;
			this.saving = true;
			try {
				const plain: Score = JSON.parse(JSON.stringify(this.score));
				const result = await overwriteCloudScore(
					conflict.scoreId,
					plain,
					conflict.serverVersion,
				);
				this.cloudId = conflict.scoreId;
				this.cloudVersion = result.version;
				this.cloudConflict = null;
				this.cloudDirty = false;
				if (this.localId) {
					void updateLocalScoreCloud(
						this.localId,
						this.cloudId,
						this.cloudVersion,
						this.cloudOwnerId,
					);
				}
				toast.success("Overwrote the cloud copy with this device's version");
			} catch (err) {
				if (err instanceof CloudConflictError) {
					this.cloudConflict = err.conflict;
					toast.info("The cloud copy changed again — choose again.");
				} else {
					toast.error(err instanceof Error ? err.message : "Save failed");
				}
			} finally {
				this.saving = false;
			}
		},

		async openCloudConflict() {
			const conflict = this.cloudConflict;
			if (!conflict) return;
			try {
				const record = await fetchCloudScore(conflict.scoreId);
				this.loadScore(record.score, record.id, record.version);
				this.cloudConflict = null;
				this.cloudDirty = false;
				toast.success(`Opened the cloud copy of "${record.title}"`);
			} catch (err) {
				toast.error(
					err instanceof Error ? err.message : "Could not open the cloud copy",
				);
			}
		},

		/** Keep this device's copy under a new cloud row. */
		async saveCloudConflictAsCopy() {
			const conflict = this.cloudConflict;
			if (!conflict || this.saving) return;
			this.saving = true;
			try {
				const plain: Score = JSON.parse(JSON.stringify(this.score));
				const result = await createCloudScore(plain);
				this.cloudId = result.id;
				this.cloudVersion = result.version;
				this.cloudOwnerId = useAuthStore().user?.id ?? null;
				this.cloudConflict = null;
				this.cloudDirty = false;
				if (this.localId) {
					void updateLocalScoreCloud(
						this.localId,
						this.cloudId,
						this.cloudVersion,
						this.cloudOwnerId,
					);
				}
				toast.success("Saved this device's copy as a new cloud score");
			} catch (err) {
				toast.error(err instanceof Error ? err.message : "Save failed");
			} finally {
				this.saving = false;
			}
		},

		dismissCloudConflict() {
			this.cloudConflict = null;
		},

		/**
		 * Explicit per-score opt-in or opt-out for the cloud.
		 *
		 * Turning it off deletes the cloud row but leaves the local score and
		 * its record untouched; the device copy is the primary one.
		 */
		async setCloudSync(enabled: boolean) {
			if (!isCloudConfigured) {
				toast.error(
					"Cloud sync is not configured in this build. Scores are saved on this device.",
				);
				return;
			}
			const auth = useAuthStore();
			if (!auth.user) {
				toast.error("Sign in with Google to keep a cloud copy");
				return;
			}
			if (enabled) {
				await this.saveToCloud();
				return;
			}
			if (!this.cloudId) return;
			const id = this.cloudId;
			try {
				await deleteCloudScore(id);
				this.cloudId = null;
				this.cloudVersion = null;
				this.cloudOwnerId = null;
				this.cloudConflict = null;
				if (this.localId) {
					void updateLocalScoreCloud(this.localId, null, null, null);
				}
				toast.success("Removed the cloud copy; the device copy is unchanged");
			} catch (err) {
				toast.error(
					err instanceof Error
						? err.message
						: "Could not remove the cloud copy",
				);
			}
		},
		addPart(instrumentId: string) {
			this.snapshot("Add a part");
			const instr = getInstrument(instrumentId);
			const count = this.score.parts.filter(
				(p) => p.instrumentId === instrumentId,
			).length;
			const kitId = useSettingsStore().kitFor(instrumentId);
			this.score.parts.push({
				id: newId(),
				instrumentId,
				name: count > 0 ? `${instr.name} ${count + 1}` : instr.name,
				kitId,
				staves: stavesForInstrument(instrumentId),
			});
			this.cursor = {
				partIndex: this.score.parts.length - 1,
				staffIndex: 0,
				eventIndex: 0,
				voiceIndex: 0,
			};
			// Fetch it now rather than at the downbeat: a part just added is about
			// to be played, and the wait is less noticeable here than under Play.
			void soundbank.load(kitId);
		},

		/**
		 * Change the sound a part is played with.
		 *
		 * Undoable and saved with the score, because it is a decision about the
		 * piece — the same notes read as a lullaby or a riff depending on it. The
		 * samples start downloading straight away so the choice can be heard as
		 * soon as the next note is entered, not first at Play.
		 */
		setPartKit(partIndex: number, kitId: string) {
			const part = this.score.parts[partIndex];
			if (!part || part.kitId === kitId) return;
			if (!kitFits(kitId, part.instrumentId)) return;
			this.snapshot("Change the sound");
			part.kitId = kitId;
			useSettingsStore().rememberKit(part.instrumentId, kitId);
			void soundbank.load(kitId);
		},

		/**
		 * Fall back to the built-in synth on parts whose kit their instrument
		 * cannot play, which is what an imported or older score can arrive with.
		 */
		normalizeKits() {
			for (const part of this.score.parts) {
				if (part.kitId && !kitFits(part.kitId, part.instrumentId)) {
					part.kitId = undefined;
				}
			}
		},
		removePart(partIndex: number) {
			if (this.score.parts.length <= 1) return;
			this.snapshot("Remove the part");
			this.score.parts.splice(partIndex, 1);
			this.clampCursor();
		},

		/** Give a part a new name. An empty one is not a name. */
		renamePart(partIndex: number, name: string) {
			const part = this.score.parts[partIndex];
			const trimmed = name.trim();
			if (!part || !trimmed || trimmed === part.name) return;
			this.snapshot("Rename the part");
			part.name = trimmed;
		},

		/**
		 * Move a part within the score.
		 *
		 * The cursor follows the part it was on, not the slot: moving the part
		 * being edited should not quietly hand the next keystroke to its
		 * neighbour. A cursor on any part between the old and new slots shifts
		 * by one to stay on the same piece of music.
		 */
		movePart(from: number, to: number) {
			const parts = this.score.parts;
			if (from === to) return;
			if (from < 0 || from >= parts.length) return;
			if (to < 0 || to >= parts.length) return;
			this.snapshot("Move the part");
			const [moved] = parts.splice(from, 1);
			parts.splice(to, 0, moved);
			const cursor = this.cursor.partIndex;
			if (cursor === from) {
				this.cursor.partIndex = to;
			} else if (from < to && cursor > from && cursor <= to) {
				this.cursor.partIndex = cursor - 1;
			} else if (to < from && cursor >= to && cursor < from) {
				this.cursor.partIndex = cursor + 1;
			}
		},

		/**
		 * Copy a part, notes and all, and put the copy right below it.
		 *
		 * Events get fresh ids so the copy is its own passage — anything that
		 * tracks events by id (a recorded take, a later re-read) must not be
		 * able to rewrite both parts at once. The name counts up from the
		 * source's base name: "Guitar", "Guitar 2", "Guitar 3".
		 */
		duplicatePart(partIndex: number) {
			const source = this.score.parts[partIndex];
			if (!source) return;
			this.snapshot("Duplicate the part");
			const base = source.name.replace(/ \d+$/, "").trim() || source.name;
			const names = new Set(this.score.parts.map((p) => p.name));
			let number = 2;
			while (names.has(`${base} ${number}`)) number++;
			const copy: Part = {
				...source,
				id: newId(),
				name: `${base} ${number}`,
				staves: source.staves.map((staff) => ({
					...staff,
					id: newId(),
					events: staff.events.map(cloneEvent),
					voices: staff.voices?.map((voice) => voice.map(cloneEvent)),
				})),
				tuning: source.tuning ? [...source.tuning] : undefined,
			};
			this.score.parts.splice(partIndex + 1, 0, copy);
			this.cursor = {
				partIndex: partIndex + 1,
				staffIndex: 0,
				eventIndex: 0,
				voiceIndex: 0,
			};
			if (copy.kitId) void soundbank.load(copy.kitId);
		},

		/**
		 * Add a second part that plays the same music an octave away.
		 *
		 * This is the useful half of "part doubling": the notes stay concert
		 * pitches, the copy is independent so it can be edited apart, and a
		 * fretted instrument re-fingers the new register instead of keeping
		 * impossible tab. Drums have no octave, so they use Duplicate instead.
		 */
		doublePart(partIndex: number, octave: 1 | -1) {
			const source = this.score.parts[partIndex];
			if (!source) return false;
			if (getInstrument(source.instrumentId).playback === "drums") return false;
			this.snapshot(
				octave > 0
					? "Double the part an octave up"
					: "Double the part an octave down",
			);
			const base = source.name.replace(/ \(8v[ab]( \d+)?\)$/, "").trim();
			const names = new Set(this.score.parts.map((p) => p.name));
			let name = `${base} (${octave > 0 ? "8va" : "8vb"})`;
			let number = 2;
			while (names.has(name)) {
				name = `${base} (${octave > 0 ? "8va" : "8vb"} ${number})`;
				number++;
			}
			const shift = octave * 12;
			const copy: Part = {
				...source,
				id: newId(),
				name,
				staves: source.staves.map((staff) => ({
					...staff,
					id: newId(),
					events: staff.events.map((event) => {
						const clone = cloneEvent(event);
						for (const note of clone.notes) {
							note.midi = Math.max(0, Math.min(127, note.midi + shift));
						}
						for (const note of clone.graceNotes ?? []) {
							note.midi = Math.max(0, Math.min(127, note.midi + shift));
						}
						return clone;
					}),
					voices: staff.voices?.map((voice) =>
						voice.map((event) => {
							const clone = cloneEvent(event);
							for (const note of clone.notes) {
								note.midi = Math.max(0, Math.min(127, note.midi + shift));
							}
							for (const note of clone.graceNotes ?? []) {
								note.midi = Math.max(0, Math.min(127, note.midi + shift));
							}
							return clone;
						}),
					),
				})),
				tuning: source.tuning ? [...source.tuning] : undefined,
				mute: undefined,
				solo: undefined,
			};
			this.refingerPart(copy);
			this.score.parts.splice(partIndex + 1, 0, copy);
			this.cursor = {
				partIndex: partIndex + 1,
				staffIndex: 0,
				eventIndex: 0,
				voiceIndex: 0,
			};
			this.clearSelection();
			if (copy.kitId) void soundbank.load(copy.kitId);
			return true;
		},

		/**
		 * Change what a part is, and carry its notes across as far as they fit.
		 *
		 * The notes are not thrown away when the new instrument cannot play
		 * them: pitches keep their number, and only the fingering or drum voice
		 * is re-read. The rail warns about anything outside the range first, so
		 * a surprising octave is a decision rather than a side effect.
		 */
		setPartInstrument(partIndex: number, instrumentId: string) {
			const part = this.score.parts[partIndex];
			if (!part || part.instrumentId === instrumentId) return;
			const instr = getInstrument(instrumentId);
			this.snapshot("Change the instrument");
			part.instrumentId = instr.id;
			// Clefs follow the new instrument; a lower staff with music in it is
			// kept rather than dropped, and a piano gains its bass staff.
			part.staves = stavesForPart(part, instr.id);
			// A transposition imported with the old instrument is not a fact
			// about the new one; the registry decides how this part now reads.
			part.writtenTranspose = undefined;
			// A tuning belongs to the instrument that was being played, so it is
			// not carried onto a different fretboard or onto a keyboard.
			part.tuning = undefined;
			part.capo = undefined;

			const settings = useSettingsStore();
			const preferredKit = settings.kitFor(instr.id);
			if (kitFits(preferredKit, instr.id)) {
				part.kitId = preferredKit;
				void soundbank.load(preferredKit);
			} else {
				// A kit from the old instrument would fall silent here; the
				// built-in synth is a better first sound than nothing.
				part.kitId = undefined;
			}

			const strings = tuningFor(part);
			for (const staff of part.staves) {
				for (const voice of staffVoices(staff)) {
					for (const event of voice) {
						const notes = event.graceNotes
							? [...event.notes, ...event.graceNotes]
							: event.notes;
						if (instr.playback === "drums") {
							for (const note of notes) {
								const drum =
									(note.drum ? getDrum(note.drum) : undefined) ??
									drumForDeviceNote(note.midi) ??
									nearestDrum(note.midi);
								note.drum = drum.key;
								note.midi = drum.gmMidi;
								note.string = undefined;
								note.fret = undefined;
							}
						} else if (strings) {
							// One pass per event so a chord takes distinct strings.
							const used: number[] = [];
							for (const note of notes) {
								note.drum = undefined;
								const pos = findStringFret(note.midi, strings, used);
								if (pos) {
									note.string = pos.string;
									note.fret = pos.fret;
									used.push(pos.string);
								} else {
									note.string = undefined;
									note.fret = undefined;
								}
							}
						} else {
							for (const note of notes) {
								note.drum = undefined;
								note.string = undefined;
								note.fret = undefined;
							}
						}
					}
				}
			}
			// The new instrument may have fewer staves than the old one.
			this.clampCursor();
		},

		clampCursor() {
			this.cursor.partIndex = Math.max(
				0,
				Math.min(this.cursor.partIndex, this.score.parts.length - 1),
			);
			const part = this.score.parts[this.cursor.partIndex];
			this.cursor.staffIndex = Math.max(
				0,
				Math.min(this.cursor.staffIndex, (part?.staves.length ?? 1) - 1),
			);
			const staff = part?.staves[this.cursor.staffIndex];
			const voiceCount = staff ? staffVoices(staff).length : 1;
			this.cursor.voiceIndex = Math.max(
				0,
				Math.min(this.cursor.voiceIndex, voiceCount - 1),
			);
			const events = staff ? staffVoice(staff, this.cursor.voiceIndex) : [];
			this.cursor.eventIndex = Math.min(this.cursor.eventIndex, events.length);
			this.clampSelection();
		},

		// ----- selection -----
		/** Forget the range without moving the caret. */
		clearSelection() {
			this.selectionAnchor = null;
			this.selectionFocus = null;
		},

		/** The cursor as a selection point. */
		cursorPoint(): SelectionPoint {
			return { ...this.cursor };
		},

		/**
		 * Keep a selection inside the events that still exist.
		 *
		 * Deleting a bar, changing instrument or undoing a paste can leave either
		 * end past the last event. A range with nothing left is dropped rather
		 * than left pointing at the append position, which would look like a
		 * selection of empty space.
		 */
		clampSelection() {
			const range = this.selection;
			if (!range) {
				this.clearSelection();
				return;
			}
			const part = this.score.parts[range.partIndex];
			const staff = part?.staves[range.staffIndex];
			const events = staff ? staffVoice(staff, range.voiceIndex) : [];
			if (events.length === 0 || range.start >= events.length) {
				this.clearSelection();
				return;
			}
			const start = Math.max(0, Math.min(range.start, events.length - 1));
			const end = Math.max(start, Math.min(range.end, events.length - 1));
			this.selectionAnchor = {
				...range,
				eventIndex: start,
			};
			this.selectionFocus = {
				...range,
				eventIndex: end,
			};
		},

		/**
		 * Put the caret on a point, or extend the current range to it.
		 *
		 * Shift-click and shift-arrow both land here. A point in another staff,
		 * voice or part starts a fresh range instead of drawing a rectangle
		 * across independent timelines.
		 */
		selectPoint(point: SelectionPoint, extend = false) {
			if (!extend) {
				this.setCursor(
					point.partIndex,
					point.eventIndex,
					point.staffIndex,
					point.voiceIndex,
				);
				if (!this.currentEvent) {
					this.clearSelection();
					return;
				}
				this.selectionAnchor = this.cursorPoint();
				this.selectionFocus = this.cursorPoint();
				return;
			}

			const anchor = this.selectionAnchor ?? this.cursorPoint();
			const sameLane =
				anchor.partIndex === point.partIndex &&
				anchor.staffIndex === point.staffIndex &&
				anchor.voiceIndex === point.voiceIndex;
			if (!sameLane) {
				this.setCursor(
					point.partIndex,
					point.eventIndex,
					point.staffIndex,
					point.voiceIndex,
				);
				if (!this.currentEvent) {
					this.clearSelection();
					return;
				}
				this.selectionAnchor = this.cursorPoint();
				this.selectionFocus = this.cursorPoint();
				return;
			}

			this.setCursor(
				point.partIndex,
				point.eventIndex,
				point.staffIndex,
				point.voiceIndex,
			);
			const events = this.currentVoiceEvents;
			if (events.length === 0) {
				this.clearSelection();
				return;
			}
			this.selectionAnchor = {
				...anchor,
				eventIndex: Math.min(anchor.eventIndex, events.length - 1),
			};
			this.selectionFocus = {
				...this.cursorPoint(),
				eventIndex: Math.min(this.cursor.eventIndex, events.length - 1),
			};
		},

		/** Extend the range one event, or start it from the current caret. */
		extendSelectionBy(delta: number) {
			const events = this.currentVoiceEvents;
			if (events.length === 0) return;
			const max = events.length - 1;
			const target = Math.max(0, Math.min(this.cursor.eventIndex + delta, max));
			this.selectPoint(
				{
					partIndex: this.cursor.partIndex,
					staffIndex: this.cursor.staffIndex,
					voiceIndex: this.cursor.voiceIndex,
					eventIndex: target,
				},
				true,
			);
		},

		/** Extend to the start or end of the voice. */
		extendSelectionToEdge(edge: "start" | "end") {
			const events = this.currentVoiceEvents;
			if (events.length === 0) return;
			this.selectPoint(
				{
					partIndex: this.cursor.partIndex,
					staffIndex: this.cursor.staffIndex,
					voiceIndex: this.cursor.voiceIndex,
					eventIndex: edge === "start" ? 0 : events.length - 1,
				},
				true,
			);
		},

		/** Extend by whole written bars, which is what Page Up/Down mean. */
		extendSelectionByBar(direction: 1 | -1) {
			const events = this.currentVoiceEvents;
			if (events.length === 0) return;
			const starts = measureStartIndices(
				events,
				this.score.timeSig,
				this.score.pickup,
			);
			const lastMeasure = Math.max(0, starts.length - 2);
			const targetMeasure = Math.max(
				0,
				Math.min(this.currentMeasure + direction, lastMeasure),
			);
			const target =
				direction > 0
					? Math.max(
							starts[targetMeasure] ?? 0,
							(starts[targetMeasure + 1] ?? events.length) - 1,
						)
					: (starts[targetMeasure] ?? 0);
			this.selectPoint(
				{
					partIndex: this.cursor.partIndex,
					staffIndex: this.cursor.staffIndex,
					voiceIndex: this.cursor.voiceIndex,
					eventIndex: Math.min(target, events.length - 1),
				},
				true,
			);
		},

		/** Select the whole voice being written. */
		selectAll() {
			const events = this.currentVoiceEvents;
			if (events.length === 0) {
				useUiStore().announce("There is nothing in this voice to select.");
				return;
			}
			this.selectPoint(
				{
					partIndex: this.cursor.partIndex,
					staffIndex: this.cursor.staffIndex,
					voiceIndex: this.cursor.voiceIndex,
					eventIndex: 0,
				},
				false,
			);
			this.selectionFocus = {
				...this.cursorPoint(),
				eventIndex: events.length - 1,
			};
			useUiStore().announce(this.selectionLabel);
		},

		/** Select the written bar under the caret. */
		selectBar() {
			const events = this.currentVoiceEvents;
			if (events.length === 0) return;
			const starts = measureStartIndices(
				events,
				this.score.timeSig,
				this.score.pickup,
			);
			const measure = this.currentMeasure;
			const start = starts[measure] ?? 0;
			const end = Math.max(
				start,
				Math.min((starts[measure + 1] ?? events.length) - 1, events.length - 1),
			);
			this.selectPoint(
				{
					partIndex: this.cursor.partIndex,
					staffIndex: this.cursor.staffIndex,
					voiceIndex: this.cursor.voiceIndex,
					eventIndex: start,
				},
				false,
			);
			this.selectionFocus = { ...this.cursorPoint(), eventIndex: end };
		},

		/** Copy the selected events into the session clipboard. */
		copySelection(): boolean {
			const range = this.selection;
			const part = range ? this.score.parts[range.partIndex] : null;
			const events = part ? eventsInSelection(part, range) : [];
			if (!part || !range || events.length === 0) {
				useUiStore().announce("Select a passage first.");
				return false;
			}
			this.clipboard = copyEvents(events, part.instrumentId, part.name);
			useUiStore().announce(
				`Copied ${events.length} ${events.length === 1 ? "event" : "events"}.`,
			);
			return true;
		},

		/**
		 * Remove the selected events, leaving the caret where they began.
		 *
		 * One snapshot covers the whole range: cutting eight bars is one thing a
		 * person did, not eight.
		 */
		deleteSelection(): boolean {
			const range = this.selection;
			if (!range) return false;
			const part = this.score.parts[range.partIndex];
			const staff = part?.staves[range.staffIndex];
			const voice = staff ? staffVoice(staff, range.voiceIndex) : [];
			if (!part || !staff || voice.length === 0) return false;
			const start = Math.max(0, Math.min(range.start, voice.length - 1));
			const end = Math.max(start, Math.min(range.end, voice.length - 1));
			const count = end - start + 1;
			this.snapshot("Delete the selection");
			if (range.voiceIndex === 0) staff.events.splice(start, count);
			else staff.voices![range.voiceIndex - 1].splice(start, count);
			this.clearSelection();
			this.setCursor(
				range.partIndex,
				start,
				range.staffIndex,
				range.voiceIndex,
			);
			useUiStore().announce(
				`Deleted ${count} ${count === 1 ? "event" : "events"}.`,
			);
			return true;
		},

		/** Cut is a copy that also removes, under one undo step. */
		cutSelection(): boolean {
			if (!this.copySelection()) return false;
			const range = this.selection;
			if (!range) return false;
			const part = this.score.parts[range.partIndex];
			const staff = part?.staves[range.staffIndex];
			const voice = staff ? staffVoice(staff, range.voiceIndex) : [];
			if (!part || !staff || voice.length === 0) return false;
			const start = Math.max(0, Math.min(range.start, voice.length - 1));
			const end = Math.max(start, Math.min(range.end, voice.length - 1));
			const count = end - start + 1;
			this.snapshot("Cut the selection");
			if (range.voiceIndex === 0) staff.events.splice(start, count);
			else staff.voices![range.voiceIndex - 1].splice(start, count);
			this.clearSelection();
			this.setCursor(
				range.partIndex,
				start,
				range.staffIndex,
				range.voiceIndex,
			);
			useUiStore().announce("Cut the selection.");
			return true;
		},

		/** Paste at the caret, adapting tab and drum notes for this part. */
		pasteClipboard(): boolean {
			const payload = this.clipboard;
			const part = this.currentPart;
			const staff = this.currentStaff;
			if (!payload || payload.events.length === 0) {
				useUiStore().announce("The clipboard is empty.");
				return false;
			}
			if (!part || !staff) return false;
			const events = adaptEventsForPart(payload.events, part);
			const voice = staffVoice(staff, this.cursor.voiceIndex);
			const start = Math.min(this.cursor.eventIndex, voice.length);
			this.snapshot("Paste the selection");
			voice.splice(start, 0, ...events);
			this.cursor.eventIndex = start + events.length;
			this.selectionAnchor = {
				partIndex: this.cursor.partIndex,
				staffIndex: this.cursor.staffIndex,
				voiceIndex: this.cursor.voiceIndex,
				eventIndex: start,
			};
			this.selectionFocus = {
				...this.selectionAnchor,
				eventIndex: start + events.length - 1,
			};
			useUiStore().announce(
				`Pasted ${events.length} ${events.length === 1 ? "event" : "events"}.`,
			);
			return true;
		},

		/** Copy the selection and place the copy directly after it. */
		duplicateSelection(): boolean {
			const range = this.selection;
			const part = range ? this.score.parts[range.partIndex] : null;
			const staff = range && part ? part.staves[range.staffIndex] : null;
			const voice = range && staff ? staffVoice(staff, range.voiceIndex) : [];
			if (!range || !part || !staff || voice.length === 0) {
				useUiStore().announce("Select a passage first.");
				return false;
			}
			const start = Math.max(0, Math.min(range.start, voice.length - 1));
			const end = Math.max(start, Math.min(range.end, voice.length - 1));
			const events = adaptEventsForPart(voice.slice(start, end + 1), part);
			this.snapshot("Duplicate the selection");
			voice.splice(end + 1, 0, ...events);
			this.cursor = {
				...this.cursor,
				partIndex: range.partIndex,
				staffIndex: range.staffIndex,
				voiceIndex: range.voiceIndex,
				eventIndex: end + 1 + events.length,
			};
			this.selectionAnchor = {
				partIndex: range.partIndex,
				staffIndex: range.staffIndex,
				voiceIndex: range.voiceIndex,
				eventIndex: end + 1,
			};
			this.selectionFocus = {
				...this.selectionAnchor,
				eventIndex: end + events.length,
			};
			useUiStore().announce("Duplicated the selection.");
			return true;
		},

		/**
		 * Replace the selected events with a new passage, as one undo step.
		 *
		 * Used by the AI selection path. An empty replacement deletes the range,
		 * which is what "simplify this to rests" ultimately is.
		 */
		replaceSelection(events: ScoreEvent[], label = "Replace the selection") {
			const range = this.selection;
			if (!range) return false;
			const part = this.score.parts[range.partIndex];
			const staff = part?.staves[range.staffIndex];
			const voice = staff ? staffVoice(staff, range.voiceIndex) : [];
			if (!part || !staff || voice.length === 0) return false;
			const start = Math.max(0, Math.min(range.start, voice.length - 1));
			const end = Math.max(start, Math.min(range.end, voice.length - 1));
			this.snapshot(label);
			voice.splice(start, end - start + 1, ...events);
			this.clearSelection();
			this.cursor = {
				...this.cursor,
				partIndex: range.partIndex,
				staffIndex: range.staffIndex,
				voiceIndex: range.voiceIndex,
				eventIndex: start + events.length,
			};
			if (events.length > 0) {
				this.selectionAnchor = {
					partIndex: range.partIndex,
					staffIndex: range.staffIndex,
					voiceIndex: range.voiceIndex,
					eventIndex: start,
				};
				this.selectionFocus = {
					...this.selectionAnchor,
					eventIndex: start + events.length - 1,
				};
			}
			return true;
		},

		/**
		 * Write one chord symbol at the start of each selected bar.
		 *
		 * Used by the AI harmony tasks. An empty string removes the symbol, which
		 * is how "no chord here" is expressed in the reply.
		 */
		applyChordsToSelection(
			chords: readonly string[],
			label = "Reharmonize the selection",
		) {
			const range = this.selection;
			if (!range || chords.length === 0) return false;
			const part = this.score.parts[range.partIndex];
			const staff = part?.staves[range.staffIndex];
			const voice = staff ? staffVoice(staff, range.voiceIndex) : [];
			if (!part || !staff || voice.length === 0) return false;
			const start = Math.max(0, Math.min(range.start, voice.length - 1));
			const end = Math.max(start, Math.min(range.end, voice.length - 1));
			const selected = voice.slice(start, end + 1);
			const bars = sliceMeasures(
				selected,
				this.score.timeSig,
				range.start === 0 ? this.score.pickup : undefined,
			);
			this.snapshot(label);
			bars.forEach((bar, index) => {
				const first = bar[0];
				if (!first) return;
				first.chord = normalizeChord(chords[index] ?? "") || undefined;
			});
			return true;
		},

		/**
		 * Put the cursor on a note.
		 *
		 * `staffIndex` is optional so the hundred places that think in terms of
		 * one staff keep working: moving within a part stays on the hand you are
		 * already on, and moving to another part starts on its upper staff.
		 * `voiceIndex` is optional for the same reason: moving within the same
		 * staff keeps the voice you were writing, while changing part or staff
		 * starts on voice 1. Either is clamped to what the destination has.
		 */
		setCursor(
			partIndex: number,
			eventIndex: number,
			staffIndex?: number,
			voiceIndex?: number,
		) {
			const sameStaff =
				partIndex === this.cursor.partIndex &&
				(staffIndex === undefined || staffIndex === this.cursor.staffIndex);
			const staff =
				staffIndex ??
				(partIndex === this.cursor.partIndex ? this.cursor.staffIndex : 0);
			const targetStaff = this.score.parts[partIndex]?.staves[staff] ?? null;
			const voiceCount = targetStaff ? staffVoices(targetStaff).length : 1;
			const wantedVoice =
				voiceIndex ?? (sameStaff ? this.cursor.voiceIndex : 0);
			const voice = Math.max(0, Math.min(wantedVoice, voiceCount - 1));
			const length = targetStaff ? staffVoice(targetStaff, voice).length : 0;
			this.cursor = {
				partIndex,
				staffIndex: staff,
				voiceIndex: voice,
				eventIndex: Math.max(0, Math.min(eventIndex, length)),
			};
			const event = this.currentEvent;
			if (event) {
				this.selectedDuration = event.duration;
				this.dotted = event.dotted;
			}
			this.clearSelection();
		},
		/** Move between the hands of a multi-staff part. */
		setStaff(staffIndex: number) {
			const part = this.currentPart;
			if (!part || staffIndex < 0 || staffIndex >= part.staves.length) return;
			const staff = part.staves[staffIndex];
			const voiceIndex = Math.min(
				this.cursor.voiceIndex,
				staffVoices(staff).length - 1,
			);
			this.cursor = {
				partIndex: this.cursor.partIndex,
				staffIndex,
				voiceIndex,
				eventIndex: Math.min(
					this.cursor.eventIndex,
					staffVoice(staff, voiceIndex).length,
				),
			};
			this.clearSelection();
		},
		/** Write on another voice of the current staff. */
		setVoice(index: number) {
			const staff = this.currentStaff;
			if (!staff) return;
			const count = staffVoices(staff).length;
			const voiceIndex = Math.max(0, Math.min(index, count - 1));
			this.cursor = {
				...this.cursor,
				voiceIndex,
				eventIndex: Math.min(
					this.cursor.eventIndex,
					staffVoice(staff, voiceIndex).length,
				),
			};
			this.clearSelection();
		},
		/**
		 * Add an empty independent voice to the current staff.
		 *
		 * Four is the practical ceiling for a single staff: beyond that the
		 * rhythmic layers are unreadable, so the rail says no rather than
		 * drawing a pile. An empty voice is still a declared voice and will be
		 * drawn as whole-measure rests until it is filled.
		 */
		addVoice() {
			const staff = this.currentStaff;
			if (!staff) return;
			if (staffVoices(staff).length >= 4) {
				useUiStore().announce("A staff carries at most four voices.");
				return;
			}
			this.snapshot("Add a voice");
			if (!staff.voices) staff.voices = [];
			staff.voices.push([]);
			this.cursor = {
				...this.cursor,
				voiceIndex: staffVoices(staff).length - 1,
				eventIndex: 0,
			};
			this.clearSelection();
		},
		/**
		 * Remove the selected voice when it is empty.
		 *
		 * Voice 1 is the staff's own timeline and cannot be removed. A voice
		 * with notes stays too: silently deleting music is never what a click on
		 * a small cross should mean.
		 */
		removeVoice() {
			const staff = this.currentStaff;
			if (!staff) return;
			const index = this.cursor.voiceIndex;
			if (index <= 0) return;
			if (staffVoice(staff, index).length > 0) return;
			this.snapshot("Remove the voice");
			staff.voices?.splice(index - 1, 1);
			if (staff.voices && staff.voices.length === 0) {
				staff.voices = undefined;
			}
			this.cursor = {
				...this.cursor,
				voiceIndex: Math.min(index, staffVoices(staff).length - 1),
				eventIndex: 0,
			};
			this.clearSelection();
		},
		moveCursor(delta: number) {
			const events = this.currentVoiceEvents;
			const next = this.cursor.eventIndex + delta;
			this.setCursor(
				this.cursor.partIndex,
				Math.max(0, Math.min(events.length, next)),
				this.cursor.staffIndex,
			);
		},

		// ----- duration -----
		setDuration(d: Duration) {
			this.selectedDuration = d;
			const event = this.currentEvent;
			if (event) {
				this.snapshot("Change the note length");
				event.duration = d;
			}
		},
		toggleDot() {
			this.dotted = !this.dotted;
			const event = this.currentEvent;
			if (event) {
				this.snapshot("Toggle the dot");
				event.dotted = this.dotted;
			}
		},

		// ----- expression -----
		/**
		 * Mark the current note as held into the next one, or take the mark off.
		 *
		 * A tie is a written promise that two noteheads are one sound: it needs a
		 * note after this one to reach, and a rest cannot be tied. The model
		 * allows the next note to be a different pitch so an imported or edited
		 * tie is not silently discarded; playback merges only the pitches that
		 * actually continue.
		 */
		toggleTie() {
			const event = this.currentEvent;
			if (!event || event.rest) return;
			const next = this.currentVoiceEvents[this.cursor.eventIndex + 1];
			if (!event.tieToNext && (!next || next.rest)) {
				useUiStore().announce("A tie needs a note after this one.");
				return;
			}
			this.snapshot(event.tieToNext ? "Untie the note" : "Tie the note");
			event.tieToNext = event.tieToNext ? undefined : true;
		},

		/** Begin a slur on this note, which may end on a later note. */
		toggleSlurStart() {
			const event = this.currentEvent;
			if (!event || event.rest) return;
			this.snapshot(event.slurStart ? "Remove the slur start" : "Start a slur");
			event.slurStart = event.slurStart ? undefined : true;
		},

		/** End a slur on this note, wherever it began. */
		toggleSlurEnd() {
			const event = this.currentEvent;
			if (!event || event.rest) return;
			this.snapshot(event.slurEnd ? "Remove the slur end" : "End a slur");
			event.slurEnd = event.slurEnd ? undefined : true;
		},

		/** Remove either end of a slur from this note. */
		clearSlur() {
			const event = this.currentEvent;
			if (!event || (!event.slurStart && !event.slurEnd)) return;
			this.snapshot("Clear the slur");
			event.slurStart = undefined;
			event.slurEnd = undefined;
		},

		/**
		 * Draw a slur from the current note to the next pitched one.
		 *
		 * Slurs are best effort in the model: both ends are flags on events, so a
		 * mark can be left dangling by a later edit. The rail and canvas draw the
		 * nearest sensible pair rather than inventing a structure the file cannot
		 * hold.
		 */
		slurToNext() {
			const event = this.currentEvent;
			if (!event || event.rest) return;
			const next = this.currentVoiceEvents
				.slice(this.cursor.eventIndex + 1)
				.find((candidate) => !candidate.rest);
			if (!next) {
				useUiStore().announce("A slur needs a later note to reach.");
				return;
			}
			if (event.slurStart && next.slurEnd) return;
			this.snapshot("Add a slur");
			event.slurStart = true;
			next.slurEnd = true;
		},

		/** Set or clear the written dynamic on the current note. */
		setDynamic(dynamic: Dynamic | null) {
			const event = this.currentEvent;
			if (!event || event.rest) return;
			if ((event.dynamic ?? null) === dynamic) return;
			this.snapshot(dynamic ? "Set the dynamic" : "Remove the dynamic");
			event.dynamic = dynamic ?? undefined;
		},

		/** Add or remove one articulation on the current note. */
		toggleArticulation(articulation: Articulation) {
			const event = this.currentEvent;
			if (!event || event.rest) return;
			const present = event.articulations?.includes(articulation) ?? false;
			this.snapshot(
				present ? `Remove the ${articulation}` : `Add the ${articulation}`,
			);
			const next = (event.articulations ?? []).filter(
				(candidate) => candidate !== articulation,
			);
			if (!present) next.push(articulation);
			event.articulations = next.length > 0 ? next : undefined;
		},

		// ----- bars and form -----
		/**
		 * Put the cursor back on a note after a structural edit shifted indices.
		 *
		 * Bar operations move every later event by a whole measure, so an index
		 * is not a stable identity; the event id is. An append cursor has no id
		 * and is simply clamped to the end of the voice it was on.
		 */
		restoreCursorTo(anchor: string | null) {
			const events = this.currentVoiceEvents;
			const found = anchor
				? events.findIndex((event) => event.id === anchor)
				: -1;
			const index =
				found >= 0 ? found : Math.min(this.cursor.eventIndex, events.length);
			this.cursor = {
				...this.cursor,
				eventIndex: Math.max(0, Math.min(index, events.length)),
			};
			this.clearSelection();
		},

		/**
		 * The marks written on the bar under the cursor, if any.
		 *
		 * A method rather than a getter because bar marks are read from
		 * commands and prompts as well as templates; both see the same
		 * reactive score either way.
		 */
		markAtCurrentMeasure(): MeasureMark | undefined {
			return this.score.marks?.find(
				(mark) => mark.measure === this.currentMeasure,
			);
		},

		/** Insert a full bar of rests before or after the bar under the cursor. */
		insertBar(where: "before" | "after") {
			const anchor =
				this.currentVoiceEvents[this.cursor.eventIndex]?.id ?? null;
			this.snapshot(
				where === "before" ? "Insert a bar before" : "Insert a bar after",
			);
			insertBarAt(this.score, this.currentMeasure, where);
			this.restoreCursorTo(anchor);
		},

		/** Remove the bar under the cursor, clamping the cursor if it was in it. */
		deleteCurrentBar() {
			const measure = this.currentMeasure;
			this.snapshot("Delete the bar");
			deleteBarAt(this.score, measure);
			this.clampCursor();
			this.clearSelection();
		},

		/**
		 * Start a new bar at the cursor by filling the gap before it with rests.
		 *
		 * The model has no movable barline, so this is honest about adding
		 * silence rather than pretending to rebar the notes that are already
		 * there. A cursor already on a downbeat has nothing to fill.
		 */
		splitBarAtCursor() {
			const starts = measureStartIndices(
				this.currentVoiceEvents,
				this.score.timeSig,
				this.score.pickup,
			);
			if (starts.includes(this.cursor.eventIndex)) {
				useUiStore().announce("The cursor is already at the start of a bar.");
				return;
			}
			const args = [
				this.cursor.partIndex,
				this.cursor.staffIndex,
				this.cursor.voiceIndex,
				this.cursor.eventIndex,
			] as const;
			// Try it on a copy first, so a failed split does not leave an undo
			// step that changes nothing.
			const probe = JSON.parse(JSON.stringify(this.score)) as Score;
			if (!splitBarAtEvent(probe, ...args)) {
				useUiStore().announce("This bar cannot be split at the cursor.");
				return;
			}
			const anchor =
				this.currentVoiceEvents[this.cursor.eventIndex]?.id ?? null;
			this.snapshot("Split the bar");
			splitBarAtEvent(this.score, ...args);
			this.restoreCursorTo(anchor);
			useUiStore().announce("Bar split; rests were added before the cursor.");
		},

		/** Remove the empty bar after this one, or say why it stays. */
		joinNextBar() {
			if (!this.hasNextBar) {
				useUiStore().announce("There is no bar after this one.");
				return;
			}
			if (this.nextBarHasMusic) {
				useUiStore().announce(
					"The next bar has music; only an empty bar can be joined.",
				);
				return;
			}
			const anchor =
				this.currentVoiceEvents[this.cursor.eventIndex]?.id ?? null;
			this.snapshot("Join the next bar");
			joinBarAt(this.score, this.currentMeasure);
			this.restoreCursorTo(anchor);
			useUiStore().announce("The next bar is joined.");
		},

		/**
		 * Set or clear the anacrusis, counted in beats of the time signature.
		 *
		 * A pickup belongs at measure 0, so changing it re-slices every voice
		 * from the same starting point. It must stay shorter than a full bar.
		 */
		setPickupBeats(beats: number) {
			if (!Number.isFinite(beats) || beats <= 0) {
				if (this.score.pickup === undefined) return;
				this.snapshot("Remove the pickup");
				setPickupTicks(this.score, 0);
				return;
			}
			if (beats >= this.score.timeSig.beats) {
				useUiStore().announce("A pickup must be shorter than a full bar.");
				return;
			}
			const ticks = Math.round(
				(beats * PPQ * 4) / this.score.timeSig.beatValue,
			);
			if (ticks === this.score.pickup) return;
			this.snapshot(
				this.score.pickup === undefined
					? "Set the pickup"
					: "Change the pickup",
			);
			setPickupTicks(this.score, ticks);
		},

		/**
		 * Merge a patch into the mark on the bar under the cursor.
		 *
		 * Editing marks never moves notes, but it can remove the last fact on a
		 * bar; the empty shell is dropped rather than left in the file. The
		 * cursor is clamped afterwards because a malformed mark list imported
		 * from elsewhere should not be able to leave it invalid.
		 */
		updateMeasureMark(
			patch: Partial<MeasureMark>,
			label = "Edit the bar marks",
		) {
			if (Object.keys(patch).length === 0) return;
			const measure = this.currentMeasure;
			const existing = this.markAtCurrentMeasure();
			if (
				!existing &&
				!Object.values(patch).some((value) => value !== undefined)
			) {
				return;
			}
			this.snapshot(label);
			writeMark(this.score, measure, patch);
			this.clampCursor();
		},

		/** Remove some fields from the current bar's mark, or the whole mark. */
		clearMeasureMark(keys?: (keyof MeasureMark)[]) {
			const measure = this.currentMeasure;
			const mark = this.markAtCurrentMeasure();
			if (!mark) return;
			if (!keys) {
				this.snapshot("Clear the bar marks");
				this.score.marks = (this.score.marks ?? []).filter(
					(candidate) => candidate.measure !== measure,
				);
				pruneMarks(this.score);
				this.clampCursor();
				return;
			}
			if (keys.every((key) => mark[key] === undefined)) return;
			this.snapshot("Clear the bar marks");
			const patch = Object.fromEntries(
				keys.map((key) => [key, undefined]),
			) as Partial<MeasureMark>;
			writeMark(this.score, measure, patch);
			this.clampCursor();
		},

		/** Turn one boolean mark on or off for the bar under the cursor. */
		toggleMeasureFlag(flag: MeasureFlag) {
			const names: Record<MeasureFlag, string> = {
				repeatStart: "repeat start",
				segno: "segno",
				coda: "coda",
				toCoda: "To Coda",
				fine: "Fine",
				dcAlFine: "D.C. al Fine",
				dsAlCoda: "D.S. al Coda",
			};
			const active = this.markAtCurrentMeasure()?.[flag] === true;
			this.updateMeasureMark(
				{ [flag]: active ? undefined : true } as Partial<MeasureMark>,
				active ? `Remove the ${names[flag]}` : `Add the ${names[flag]}`,
			);
		},

		/** Walk the repeat end through 2, 3, 4 passes and then off. */
		cycleRepeatEnd() {
			const current = this.markAtCurrentMeasure()?.repeatEnd;
			if (current === undefined) {
				this.updateMeasureMark(
					{ repeatEnd: 2 },
					"Add a repeat end at this bar",
				);
				return;
			}
			if (current >= 4) {
				this.clearMeasureMark(["repeatEnd"]);
				useUiStore().announce("The repeat end is removed.");
				return;
			}
			this.updateMeasureMark(
				{ repeatEnd: current + 1 },
				"Set the repeat count",
			);
		},

		/**
		 * Mark this bar as a first or second ending.
		 *
		 * One bar is both the start and the stop of the bracket, which is what
		 * `endingStop` means on the same mark. A longer ending needs a stop flag
		 * on a later bar, which the model can hold but the rail does not offer.
		 */
		toggleEnding(number: number) {
			const mark = this.markAtCurrentMeasure();
			const active = mark?.endingStart === number && mark.endingStop === true;
			if (active) {
				this.clearMeasureMark(["endingStart", "endingStop"]);
				return;
			}
			const ordinal =
				number === 1 ? "first" : number === 2 ? "second" : `${number}th`;
			this.updateMeasureMark(
				{ endingStart: number, endingStop: true },
				`Add the ${ordinal} ending`,
			);
		},

		/** Set or clear the boxed rehearsal mark above the current bar. */
		setRehearsal(text: string) {
			const trimmed = text.trim();
			if (!trimmed) {
				this.clearMeasureMark(["rehearsal"]);
				return;
			}
			if (this.markAtCurrentMeasure()?.rehearsal === trimmed) return;
			this.updateMeasureMark({ rehearsal: trimmed }, "Add a rehearsal mark");
		},

		/** Set or clear the section label above the current bar. */
		setSection(text: string) {
			const trimmed = text.trim();
			if (!trimmed) {
				this.clearMeasureMark(["section"]);
				return;
			}
			if (this.markAtCurrentMeasure()?.section === trimmed) return;
			this.updateMeasureMark({ section: trimmed }, "Add a section label");
		},

		/** Set or clear free text above the current bar. */
		setMeasureText(text: string) {
			const trimmed = text.trim();
			if (!trimmed) {
				this.clearMeasureMark(["text"]);
				return;
			}
			if (this.markAtCurrentMeasure()?.text === trimmed) return;
			this.updateMeasureMark({ text: trimmed }, "Add text at this bar");
		},

		/** Set or clear a tempo change on the current bar. */
		setMeasureTempo(tempo: number | null) {
			if (tempo === null || !Number.isFinite(tempo) || tempo <= 0) {
				this.clearMeasureMark(["tempo"]);
				return;
			}
			const next = Math.max(20, Math.min(400, Math.round(tempo)));
			if (this.markAtCurrentMeasure()?.tempo === next) return;
			this.updateMeasureMark({ tempo: next }, "Set the bar's tempo");
		},

		// ----- note entry -----
		/** Insert or replace at the cursor, then advance. */
		placeEvent(event: ScoreEvent, chord = false) {
			const part = this.currentPart;
			const staff = this.currentStaff;
			if (!part || !staff) return;
			const events = staffVoice(staff, this.cursor.voiceIndex);
			const wasEmpty = this.score.parts.every(
				(candidate) => partEvents(candidate).length === 0,
			);
			this.snapshot(event.rest ? "Write a rest" : "Write a note");
			const idx = this.cursor.eventIndex;
			if (chord && idx > 0 && !event.rest) {
				// Merge into the previous event as a chord.
				const target = events[idx - 1];
				if (target && !target.rest) {
					const strings = tuningFor(part);
					for (const n of event.notes) {
						if (target.notes.some((t) => t.midi === n.midi)) continue;
						if (strings) {
							// Re-pick a free string so tab chords stay playable.
							const used = target.notes
								.map((t) => t.string)
								.filter((s): s is number => s !== undefined);
							const pos = findStringFret(n.midi, strings, used, part.capo ?? 0);
							if (pos) {
								n.string = pos.string;
								n.fret = pos.fret;
							}
						}
						target.notes.push(n);
					}
					return;
				}
			}
			if (idx < events.length) {
				events.splice(idx, 1, event);
			} else {
				events.push(event);
			}
			this.cursor.eventIndex = idx + 1;
			if (wasEmpty && !event.rest) {
				useDiagnosticsStore().record("first_note", {
					instrument: part.instrumentId,
					entry: getInstrument(part.instrumentId).entryModel,
				});
			}
		},

		makeEvent(notes: NotePitch[], rest = false): ScoreEvent {
			return {
				id: newId(),
				duration: this.selectedDuration,
				dotted: this.dotted,
				rest,
				notes: rest ? [] : notes,
			};
		},

		/** Reference pitch for letter entry: previous note or instrument default. */
		refMidi(): number {
			const part = this.currentPart;
			if (!part) return 60;
			const events = this.currentVoiceEvents;
			for (
				let i = Math.min(this.cursor.eventIndex, events.length) - 1;
				i >= 0;
				i--
			) {
				const e = events[i];
				if (!e.rest && e.notes.length > 0) return e.notes[0].midi;
			}
			return getInstrument(part.instrumentId).defaultMidi;
		},

		inputLetter(letter: string, chord = false) {
			const part = this.currentPart;
			if (!part) return;
			const instr = getInstrument(part.instrumentId);
			if (instr.playback === "drums") {
				const drum = DRUMS.find((d) => d.shortcut === letter.toLowerCase());
				if (drum) this.inputDrum(drum.key, chord);
				return;
			}
			// The letter names the pitch on the page. In written view that page
			// is transposed, so the chosen letter has to be turned back into the
			// sounding pitch the model stores. MIDI entry bypasses this: a played
			// note is already a sounding pitch.
			const midi = nearestSoundingForLetter(
				letter,
				this.refMidi(),
				this.displayOffsetFor(part),
			);
			const note: NotePitch = { midi };
			const strings = tuningFor(part);
			if (strings) {
				const pos = findStringFret(midi, strings, [], part.capo ?? 0);
				if (pos) {
					note.string = pos.string;
					note.fret = pos.fret;
				}
			}
			this.placeEvent(this.makeEvent([note]), chord);
		},

		/**
		 * Drop a whole passage in at the cursor, as one undoable step.
		 *
		 * A recorded take is one action to the person who played it, so it takes
		 * one snapshot — undoing it should not mean pressing Ctrl+Z once per note.
		 */
		insertEvents(events: ScoreEvent[]) {
			const staff = this.currentStaff;
			if (!staff || events.length === 0) return;
			const voice = staffVoice(staff, this.cursor.voiceIndex);
			this.snapshot("Insert the take");
			const idx = Math.min(this.cursor.eventIndex, voice.length);
			voice.splice(idx, 0, ...events);
			this.cursor.eventIndex = idx + events.length;
			this.clearSelection();
		},

		/**
		 * Swap one written passage for another, as one undoable step.
		 *
		 * This is what lets a recorded take be re-read after the fact: the raw
		 * performance is quantized again and the events the last reading produced
		 * are traded for the new ones, wherever the passage now sits. False when
		 * none of the ids survive — the passage has been edited away, and quietly
		 * inserting next to nothing would scatter notes into an edit somebody made
		 * on purpose.
		 */
		replaceEvents(
			partId: string,
			ids: string[],
			events: ScoreEvent[],
		): boolean {
			const partIndex = this.score.parts.findIndex((p) => p.id === partId);
			const part = this.score.parts[partIndex];
			if (!part) return false;
			const idSet = new Set(ids);
			let staffIndex = -1;
			let voiceIndex = 0;
			let first = -1;
			part.staves.some((staff, index) => {
				return staffVoices(staff).some((voice, at) => {
					const found = voice.findIndex((e) => idSet.has(e.id));
					if (found === -1) return false;
					staffIndex = index;
					voiceIndex = at;
					first = found;
					return true;
				});
			});
			if (staffIndex === -1) return false;
			this.snapshot("Replace the take");
			const staff = part.staves[staffIndex];
			const voice = staffVoice(staff, voiceIndex);
			// Everything before `first` survives the filter unmoved, so the new
			// passage lands exactly where the old one began.
			const kept = voice.filter((e) => !idSet.has(e.id));
			kept.splice(first, 0, ...events);
			if (voiceIndex === 0) {
				staff.events = kept;
			} else {
				staff.voices![voiceIndex - 1] = kept;
			}
			this.cursor = {
				partIndex,
				staffIndex,
				voiceIndex,
				eventIndex: first + events.length,
			};
			this.clearSelection();
			return true;
		},

		/**
		 * Note entry from a MIDI instrument, where the pitch arrives exact rather
		 * than being inferred from a letter and the note before it.
		 *
		 * A pad with no place on the staff is dropped, not approximated: a kit
		 * sends cowbells and zone edges the sixteen drum voices cannot show, and
		 * writing a wrong voice is worse than writing nothing.
		 *
		 * `transpose` shifts the written pitch for a controller that cannot reach
		 * the register being written. It applies to the pitched branch only — a
		 * drum pad's number identifies a voice rather than a register, so moving
		 * it lands on a different drum.
		 */
		inputMidiNote(midi: number, chord = false, transpose = 0) {
			const part = this.currentPart;
			if (!part) return;
			const instr = getInstrument(part.instrumentId);
			if (instr.playback === "drums") {
				const drum = drumForDeviceNote(midi);
				if (drum) this.inputDrum(drum.key, chord);
				return;
			}
			const sounding = Math.min(127, Math.max(0, midi + transpose));
			const note: NotePitch = { midi: sounding };
			const strings = tuningFor(part);
			if (strings) {
				const pos = findStringFret(sounding, strings, [], part.capo ?? 0);
				if (pos) {
					note.string = pos.string;
					note.fret = pos.fret;
				}
			}
			this.placeEvent(this.makeEvent([note]), chord);
		},

		inputDrum(key: DrumKey, chord = false) {
			const drum: DrumDef = getDrum(key);
			this.placeEvent(
				this.makeEvent([{ midi: drum.gmMidi, drum: drum.key }]),
				chord,
			);
		},

		/** Digit entry on fretted instruments: set fret on the selected string. */
		inputFretDigit(digit: string) {
			const part = this.currentPart;
			if (!part) return;
			const strings = tuningFor(part);
			if (!strings) return;

			const now = Date.now();
			const continuing =
				this.fretBuffer.length > 0 && now - this.fretBufferAt < FRET_BUFFER_MS;
			const buffer = continuing ? this.fretBuffer + digit : digit;
			const fret = Number.parseInt(buffer, 10);
			if (fret > 24) return;
			this.fretBuffer = buffer;
			this.fretBufferAt = now;

			if (continuing) {
				// Rewrite the note we just placed with the extra digit.
				this.cursor.eventIndex = Math.max(0, this.cursor.eventIndex - 1);
			}
			const existing = this.currentEvent;
			const string =
				existing && !existing.rest && existing.notes[0]?.string
					? existing.notes[0].string
					: Math.ceil(strings.length / 2);
			const midi = soundingFretMidi(strings, string, fret, part.capo ?? 0);
			if (midi === null) return;
			this.placeEvent(this.makeEvent([{ midi, string, fret }]));
		},

		insertRest() {
			this.fretBuffer = "";
			this.placeEvent(this.makeEvent([], true));
		},

		deleteAtCursor() {
			const events = this.currentVoiceEvents;
			const idx = Math.min(this.cursor.eventIndex, events.length - 1);
			if (idx < 0) return;
			this.snapshot("Delete the note");
			events.splice(idx, 1);
			this.cursor.eventIndex = idx;
		},

		/** Arrow up/down: transpose (pitched), move string (tab keeps pitch), cycle drum. */
		transposeSelection(direction: 1 | -1) {
			const part = this.currentPart;
			const event = this.currentEvent;
			if (!part || !event || event.rest || event.notes.length === 0) return;
			const instr = getInstrument(part.instrumentId);
			this.snapshot(
				instr.playback === "drums"
					? "Change the drum voice"
					: "Transpose the note",
			);
			const strings = tuningFor(part);
			for (const note of event.notes) {
				if (instr.playback === "drums") {
					const idx = DRUMS.findIndex((d) => d.key === note.drum);
					const next = DRUMS[(idx + direction + DRUMS.length) % DRUMS.length];
					note.drum = next.key;
					note.midi = next.gmMidi;
				} else {
					const midi = Math.min(127, Math.max(0, note.midi + direction));
					note.midi = midi;
					if (strings) {
						const pos = findStringFret(midi, strings, [], part.capo ?? 0);
						if (pos) {
							note.string = pos.string;
							note.fret = pos.fret;
						}
					}
				}
			}
		},

		/** Move the selected tab note to an adjacent string, keeping the pitch. */
		changeString(direction: 1 | -1) {
			const part = this.currentPart;
			const event = this.currentEvent;
			if (!part || !event || event.rest) return;
			const strings = tuningFor(part);
			if (!strings) return;
			const note = event.notes[0];
			if (!note?.string) return;
			const target = note.string + direction;
			if (target < 1 || target > strings.length) return;
			const fret = note.midi - strings[target - 1] - (part.capo ?? 0);
			if (fret < 0 || fret > 24) return;
			this.snapshot("Change the string");
			note.string = target;
			note.fret = fret;
		},

		// ----- fretted setup -----
		/**
		 * Re-read every fingering against the part's current tuning and capo.
		 *
		 * Notes keep their sounding pitch: a new tuning re-fingers them, it does
		 * not retune the music. A note no longer playable on this fretboard keeps
		 * its pitch and loses its tab position, the same trade the instrument
		 * change makes.
		 */
		refingerPart(part: Part) {
			const strings = tuningFor(part);
			if (!strings) return;
			const capo = part.capo ?? 0;
			for (const staff of part.staves) {
				for (const voice of staffVoices(staff)) {
					for (const event of voice) {
						const notes = event.graceNotes
							? [...event.notes, ...event.graceNotes]
							: event.notes;
						const used: number[] = [];
						for (const note of notes) {
							const pos = findStringFret(note.midi, strings, used, capo);
							if (pos) {
								note.string = pos.string;
								note.fret = pos.fret;
								used.push(pos.string);
							} else {
								note.string = undefined;
								note.fret = undefined;
							}
						}
					}
				}
			}
		},

		/** Tune each string by hand, or pass null to return to the factory tuning. */
		setPartTuning(partIndex: number, tuning: number[] | null) {
			const part = this.score.parts[partIndex];
			if (!part) return;
			const instr = getInstrument(part.instrumentId);
			if (!instr.strings) return;
			if (tuning) {
				if (tuning.length < 1 || tuning.length > 12) return;
				if (!tuning.every((n) => Number.isInteger(n) && n >= 0 && n <= 127)) {
					return;
				}
			}
			const same =
				tuning === null
					? part.tuning === undefined
					: part.tuning !== undefined &&
						part.tuning.length === tuning.length &&
						part.tuning.every((n, i) => n === tuning[i]);
			if (same) return;
			this.snapshot("Change the tuning");
			part.tuning = tuning ? [...tuning] : undefined;
			this.refingerPart(part);
		},

		/** Clamp the capo to a playable range and re-finger to keep the pitch. */
		setPartCapo(partIndex: number, capo: number) {
			const part = this.score.parts[partIndex];
			if (!part) return;
			if (!getInstrument(part.instrumentId).strings) return;
			const next = Math.max(0, Math.min(12, Math.round(capo)));
			if ((part.capo ?? 0) === next) return;
			this.snapshot("Move the capo");
			part.capo = next === 0 ? undefined : next;
			this.refingerPart(part);
		},

		// ----- lyrics -----
		/**
		 * Set the syllable on an event, or clear it with empty text.
		 *
		 * One action per event rather than per keystroke, like the title: the
		 * editor commits a whole word, and undo should take the word back.
		 */
		setLyric(text: string, verse = 1, melisma = false, eventIndex?: number) {
			const events = this.currentVoiceEvents;
			const index = eventIndex ?? this.cursor.eventIndex;
			const event = events[index];
			if (!event || event.rest) return;
			const trimmed = melisma ? text : text.trim();
			const current = event.lyrics?.find((l) => l.verse === verse);
			if (
				current &&
				current.text === trimmed &&
				!!current.melisma === melisma
			) {
				return;
			}
			if (!current && !trimmed && !melisma) return;
			this.snapshot(trimmed ? "Write a lyric" : "Remove the lyric");
			const others = (event.lyrics ?? []).filter((l) => l.verse !== verse);
			if (trimmed || melisma) {
				const lyric: Lyric = { text: trimmed, verse };
				if (melisma) lyric.melisma = true;
				event.lyrics = [...others, lyric].sort((a, b) => a.verse - b.verse);
			} else if (others.length > 0) {
				event.lyrics = others;
			} else {
				event.lyrics = undefined;
			}
		},

		/**
		 * Write or clear the chord symbol on the note under the cursor.
		 *
		 * The text is stored at concert pitch, so the chart transposes with the
		 * part rather than baking one player's key into the score.
		 */
		setChord(text: string) {
			const event = this.currentEvent;
			if (!event) return;
			const chord = normalizeChord(text);
			if ((event.chord ?? "") === chord) return;
			this.snapshot(chord ? "Write a chord symbol" : "Remove the chord symbol");
			event.chord = chord || undefined;
		},

		/** Suggest a symbol from the notes on the event and write it. */
		detectChord() {
			const event = this.currentEvent;
			if (!event || event.notes.length < 2) {
				toast.info("Select a chord of two or more notes to name it.");
				return;
			}
			const chord = chordTextFromNotes(
				event.notes.map((note) => note.midi),
				this.score.keyFifths,
			);
			if (!chord) {
				toast.info("Those notes do not spell a chord this can name.");
				return;
			}
			this.setChord(chord);
			toast.success(`Named the chord ${chord}`);
		},

		// ----- playback -----
		/**
		 * The performance tick the cursor is on, not the written one.
		 *
		 * Playback follows the performance order, so a cursor in a written bar
		 * that repeats has to name the first time that bar is heard. Starting at
		 * the exact event is what makes "play from cursor" mean the note under
		 * the caret rather than the top of its bar.
		 */
		cursorPerformanceTick(): number {
			const events = this.currentVoiceEvents;
			const starts = eventStartTicks(events);
			const barStarts = measureStartIndices(
				events,
				this.score.timeSig,
				this.score.pickup,
			);
			const measure = this.currentMeasure;
			const first = barStarts[measure] ?? 0;
			const eventStart =
				starts[Math.min(this.cursor.eventIndex, events.length)] ?? 0;
			const tickInMeasure = Math.max(0, eventStart - (starts[first] ?? 0));
			return performanceTickForSource(this.score, measure, tickInMeasure);
		},

		/** Start or stop the transport. Starting runs from the loop start or top. */
		async togglePlay() {
			if (this.isPlaying) {
				this.stopPlayback();
				return;
			}
			await this.startPlayback(false);
		},

		/** Start or stop the transport, starting at the caret when it starts. */
		async playFromCursor() {
			if (this.isPlaying) {
				this.stopPlayback();
				return;
			}
			await this.startPlayback(true);
		},

		stopPlayback() {
			player.stop();
			this.isPlaying = false;
			this.playbackTick = -1;
		},

		async startPlayback(fromCursor: boolean) {
			if (!hasAudiblePart(this.score)) {
				toast.info("Every part is muted — unmute one to hear the score.");
				return;
			}
			const practice = usePracticeStore();
			const loopRange = performanceRangeForLoop(this.score, practice.loop);
			let startTick = loopRange?.startTick ?? 0;
			if (fromCursor) {
				const cursorTick = this.cursorPerformanceTick();
				startTick =
					loopRange &&
					(cursorTick < loopRange.startTick || cursorTick >= loopRange.endTick)
						? loopRange.startTick
						: cursorTick;
			}
			this.isPlaying = true;
			// A loop is score-side; the original recording only knows one pass,
			// so play-along stays off while looping rather than running adrift.
			const source = this.playAlong && !loopRange ? this.sourceAudio : null;
			const status = await player.play(
				JSON.parse(JSON.stringify(this.score)),
				(tick) => {
					this.playbackTick = tick;
				},
				() => {
					this.isPlaying = false;
					this.playbackTick = -1;
				},
				{
					audio: source
						? {
								buffer: source.buffer,
								offsetSec: source.offsetSec,
								// The alignment holds at the tempo it was computed for; if
								// the tempo was edited since, speed the recording to match.
								rate: (this.score.tempo / source.tempo) * practice.speed,
							}
						: undefined,
					startTick,
					endTick: loopRange?.endTick,
					loop: loopRange !== null,
					speed: practice.speed,
					countIn: practice.countIn,
					metronome: practice.metronome,
					masterVolume: this.score.masterVolume ?? 1,
				},
			);
			// A stop, or a second Play, landed while this one was still waiting on
			// the context or on a kit's samples. Whoever superseded it has already
			// set the transport's state; saying anything here would overwrite it.
			if (status === "superseded") return;
			if (status !== "started") {
				this.isPlaying = false;
				this.playbackTick = -1;
				if (status === "blocked") {
					toast.error(
						"Your browser blocked audio playback. Click anywhere on the page, then press Play again.",
					);
				} else {
					toast.info("Nothing to play yet — the score is empty.");
				}
			} else {
				useDiagnosticsStore().record("score_played", {
					parts: this.score.parts.length,
					loop: loopRange !== null,
					speed: practice.speed,
					countIn: practice.countIn,
				});
			}
		},

		// ----- mix -----
		/**
		 * Set a part's mixer level.
		 *
		 * `record` is false while a slider is moving: one undo step per gesture,
		 * not one per pixel. The final position is a fact about the score and is
		 * saved with it; the notation never changes.
		 */
		setPartVolume(partIndex: number, volume: number, record = true) {
			const part = this.score.parts[partIndex];
			if (!part) return;
			const next = clampVolume(volume);
			const current = part.volume ?? 1;
			if (next === current) return;
			if (record) this.snapshot("Change the mix");
			if (next === 1) part.volume = undefined;
			else part.volume = next;
		},

		setPartMute(partIndex: number, mute: boolean) {
			const part = this.score.parts[partIndex];
			if (!part || (part.mute === true) === mute) return;
			this.snapshot(mute ? "Mute the part" : "Unmute the part");
			part.mute = mute ? true : undefined;
		},

		setPartSolo(partIndex: number, solo: boolean) {
			const part = this.score.parts[partIndex];
			if (!part || (part.solo === true) === solo) return;
			this.snapshot(solo ? "Solo the part" : "Stop soloing the part");
			part.solo = solo ? true : undefined;
		},

		setMasterVolume(volume: number, record = true) {
			const next = clampVolume(volume);
			const current = this.score.masterVolume ?? 1;
			if (next === current) return;
			if (record) this.snapshot("Change the master level");
			this.score.masterVolume = next === 1 ? undefined : next;
			player.setMasterVolume(next);
		},

		clearMix() {
			const hasMix = this.score.parts.some(
				(part) =>
					part.volume !== undefined ||
					part.mute !== undefined ||
					part.solo !== undefined,
			);
			if (!hasMix && this.score.masterVolume === undefined) return;
			this.snapshot("Reset the mix");
			for (const part of this.score.parts) {
				part.volume = undefined;
				part.mute = undefined;
				part.solo = undefined;
			}
			this.score.masterVolume = undefined;
			player.setMasterVolume(1);
		},

		// ----- score settings -----
		/**
		 * Rename the score. The masthead commits on blur/Enter, so typing a
		 * title is one undo step rather than one per keystroke.
		 */
		setTitle(title: string) {
			if (title === this.score.title) return;
			this.snapshot("Rename the score");
			this.score.title = title;
		},
		setComposer(composer: string) {
			if (composer === this.score.composer) return;
			this.snapshot("Change the composer");
			this.score.composer = composer;
		},
		/**
		 * Set the tempo, clamped to the range the player can follow.
		 *
		 * `record` is false only for changes that belong to an edit already on
		 * the undo stack — a take that guesses its own tempo should be undone
		 * in one press, not two.
		 */
		setTempo(tempo: number, record = true) {
			if (!Number.isFinite(tempo)) return;
			const next = Math.min(400, Math.max(20, tempo));
			if (next === this.score.tempo) return;
			if (record) this.snapshot("Change the tempo");
			this.score.tempo = next;
		},
		setTimeSig(beats: number, beatValue: number) {
			this.snapshot("Change the time signature");
			this.score.timeSig = { beats, beatValue };
		},
		setKeyFifths(fifths: number) {
			this.snapshot("Change the key");
			this.score.keyFifths = fifths;
		},

		/**
		 * Change the page setup.
		 *
		 * The layout is a fact about the piece — a file that printed on A4
		 * should print on A4 again — so it is an undoable edit with the score,
		 * not a browser preference. Persistence needs no second path: autosave
		 * already stores whatever the score holds. Fields set to undefined are
		 * dropped rather than stored, so a control that is reset leaves no
		 * trace in the file.
		 */
		setLayout(patch: Partial<ScoreLayout>) {
			const current = (this.score.layout ?? {}) as Record<string, unknown>;
			const next: Record<string, unknown> = { ...current };
			for (const [key, value] of Object.entries(patch)) {
				if (value === undefined) delete next[key];
				else next[key] = value;
			}
			if (JSON.stringify(next) === JSON.stringify(current)) return;
			this.snapshot("Change the page layout");
			this.score.layout =
				Object.keys(next).length > 0 ? (next as ScoreLayout) : undefined;
		},
	},
});
