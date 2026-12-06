import { defineStore } from "pinia";
import { markRaw } from "vue";
import { toast } from "vue-sonner";

import {
	DRUMS,
	type DrumDef,
	drumForDeviceNote,
	getDrum,
	getInstrument,
} from "@/core/instruments";
import { kitFits } from "@/core/kits";
import {
	type DrumKey,
	type Duration,
	type NotePitch,
	type Part,
	type Score,
	type ScoreEvent,
	newId,
} from "@/core/model";
import { findStringFret, nearestMidiForLetter } from "@/core/pitch";
import { player } from "@/core/playback";
import { soundbank } from "@/core/soundbank";
import { createCloudScore, updateCloudScore } from "@/lib/scores";
import { isCloudConfigured } from "@/lib/supabase";
import { useAuthStore } from "@/stores/auth";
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
	/** Index into part.events. Equal to events.length = append position. */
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
}

interface ScoreState {
	score: Score;
	cursor: Cursor;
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
	saving: boolean;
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
				events: [],
			},
		],
	};
}

const MAX_UNDO = 100;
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

export const useScoreStore = defineStore("score", {
	state: (): ScoreState => ({
		score: makeDefaultScore(),
		cursor: { partIndex: 0, eventIndex: 0 },
		selectedDuration: "q",
		dotted: false,
		isPlaying: false,
		playbackTick: -1,
		undoStack: [],
		redoStack: [],
		fretBuffer: "",
		fretBufferAt: 0,
		cloudId: null,
		saving: false,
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
		currentEvent(state): ScoreEvent | null {
			const part = state.score.parts[state.cursor.partIndex];
			return part?.events[state.cursor.eventIndex] ?? null;
		},
		/**
		 * Whether anything is written anywhere yet. An empty score has nothing to
		 * disagree with, which is what makes it safe for a recording to set the
		 * tempo rather than follow it.
		 */
		hasNotes(state): boolean {
			return state.score.parts.some((part) => part.events.length > 0);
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
				for (const event of part.events) {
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
			});
			if (this.undoStack.length > MAX_UNDO) this.undoStack.shift();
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
			});
			this.score = JSON.parse(entry.snapshot);
			this.localId = entry.localId;
			this.cloudId = entry.cloudId;
			this.clampCursor();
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
			});
			this.score = JSON.parse(entry.snapshot);
			this.localId = entry.localId;
			this.cloudId = entry.cloudId;
			this.clampCursor();
			useUiStore().announce(`Redo: ${entry.label}`);
		},

		// ----- local autosave -----
		setLocalId(id: string | null) {
			this.localId = id;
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
		restoreLocal(score: Score, id: string) {
			this.score = score;
			this.normalizeKits();
			this.cursor = { partIndex: 0, eventIndex: 0 };
			this.localId = id;
			this.pendingRecovery = null;
			// A local record is not a cloud row, and a recording belongs to the
			// piece it was transcribed from, not to this one.
			this.cloudId = null;
			this.setSourceAudio(null);
		},

		// ----- score / parts -----
		loadScore(score: Score, cloudId: string | null = null) {
			this.snapshot("Open a score");
			this.score = score;
			this.normalizeKits();
			this.cursor = { partIndex: 0, eventIndex: 0 };
			this.cloudId = cloudId;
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
			this.cursor = { partIndex: 0, eventIndex: 0 };
			this.cloudId = null;
			this.localId = null;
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
			this.saving = true;
			try {
				const plain: Score = JSON.parse(JSON.stringify(this.score));
				if (this.cloudId) {
					await updateCloudScore(this.cloudId, plain);
				} else {
					this.cloudId = await createCloudScore(plain);
				}
				toast.success(`Saved "${this.score.title || "Untitled Score"}"`);
			} catch (err) {
				toast.error(err instanceof Error ? err.message : "Save failed");
			} finally {
				this.saving = false;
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
				events: [],
			});
			this.cursor = { partIndex: this.score.parts.length - 1, eventIndex: 0 };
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
				events: source.events.map((event) => ({
					...event,
					id: newId(),
					notes: event.notes.map((note) => ({ ...note })),
					graceNotes: event.graceNotes?.map((note) => ({ ...note })),
				})),
			};
			this.score.parts.splice(partIndex + 1, 0, copy);
			this.cursor = { partIndex: partIndex + 1, eventIndex: 0 };
			if (copy.kitId) void soundbank.load(copy.kitId);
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

			for (const event of part.events) {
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
				} else if (instr.strings) {
					// One pass per event so a chord takes distinct strings.
					const used: number[] = [];
					for (const note of notes) {
						note.drum = undefined;
						const pos = findStringFret(note.midi, instr.strings, used);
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
		},

		clampCursor() {
			this.cursor.partIndex = Math.min(
				this.cursor.partIndex,
				this.score.parts.length - 1,
			);
			const part = this.score.parts[this.cursor.partIndex];
			this.cursor.eventIndex = Math.min(
				this.cursor.eventIndex,
				part ? part.events.length : 0,
			);
		},

		setCursor(partIndex: number, eventIndex: number) {
			this.cursor = { partIndex, eventIndex };
			const event = this.currentEvent;
			if (event) {
				this.selectedDuration = event.duration;
				this.dotted = event.dotted;
			}
		},
		moveCursor(delta: number) {
			const part = this.currentPart;
			if (!part) return;
			const next = this.cursor.eventIndex + delta;
			this.setCursor(
				this.cursor.partIndex,
				Math.max(0, Math.min(part.events.length, next)),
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

		// ----- note entry -----
		/** Insert or replace at the cursor, then advance. */
		placeEvent(event: ScoreEvent, chord = false) {
			const part = this.currentPart;
			if (!part) return;
			this.snapshot(event.rest ? "Write a rest" : "Write a note");
			const idx = this.cursor.eventIndex;
			if (chord && idx > 0 && !event.rest) {
				// Merge into the previous event as a chord.
				const target = part.events[idx - 1];
				if (target && !target.rest) {
					const instr = getInstrument(part.instrumentId);
					for (const n of event.notes) {
						if (target.notes.some((t) => t.midi === n.midi)) continue;
						if (instr.strings) {
							// Re-pick a free string so tab chords stay playable.
							const used = target.notes
								.map((t) => t.string)
								.filter((s): s is number => s !== undefined);
							const pos = findStringFret(n.midi, instr.strings, used);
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
			if (idx < part.events.length) {
				part.events.splice(idx, 1, event);
			} else {
				part.events.push(event);
			}
			this.cursor.eventIndex = idx + 1;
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
			for (
				let i = Math.min(this.cursor.eventIndex, part.events.length) - 1;
				i >= 0;
				i--
			) {
				const e = part.events[i];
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
			const midi = nearestMidiForLetter(letter, this.refMidi());
			const note: NotePitch = { midi };
			if (instr.strings) {
				const pos = findStringFret(midi, instr.strings);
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
			const part = this.currentPart;
			if (!part || events.length === 0) return;
			this.snapshot("Insert the take");
			const idx = Math.min(this.cursor.eventIndex, part.events.length);
			part.events.splice(idx, 0, ...events);
			this.cursor.eventIndex = idx + events.length;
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
			const first = part.events.findIndex((e) => idSet.has(e.id));
			if (first === -1) return false;
			this.snapshot("Replace the take");
			// Everything before `first` survives the filter unmoved, so the new
			// passage lands exactly where the old one began.
			const kept = part.events.filter((e) => !idSet.has(e.id));
			kept.splice(first, 0, ...events);
			part.events = kept;
			this.cursor = { partIndex, eventIndex: first + events.length };
			return true;
		},

		/**
		 * Note entry from a MIDI instrument, where the pitch arrives exact rather
		 * than being inferred from a letter and the note before it.
		 *
		 * A pad with no place on the staff is dropped, not approximated: a kit
		 * sends cowbells and zone edges the nine drum voices cannot show, and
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
			if (instr.strings) {
				const pos = findStringFret(sounding, instr.strings);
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
			const instr = getInstrument(part.instrumentId);
			if (!instr.strings) return;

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
					: Math.ceil(instr.strings.length / 2);
			const midi = instr.strings[string - 1] + fret;
			this.placeEvent(this.makeEvent([{ midi, string, fret }]));
		},

		insertRest() {
			this.fretBuffer = "";
			this.placeEvent(this.makeEvent([], true));
		},

		deleteAtCursor() {
			const part = this.currentPart;
			if (!part) return;
			const idx = Math.min(this.cursor.eventIndex, part.events.length - 1);
			if (idx < 0) return;
			this.snapshot("Delete the note");
			part.events.splice(idx, 1);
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
			for (const note of event.notes) {
				if (instr.playback === "drums") {
					const idx = DRUMS.findIndex((d) => d.key === note.drum);
					const next = DRUMS[(idx + direction + DRUMS.length) % DRUMS.length];
					note.drum = next.key;
					note.midi = next.gmMidi;
				} else {
					const midi = Math.min(127, Math.max(0, note.midi + direction));
					note.midi = midi;
					if (instr.strings) {
						const pos = findStringFret(midi, instr.strings);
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
			const instr = getInstrument(part.instrumentId);
			if (!instr.strings) return;
			const note = event.notes[0];
			if (!note?.string) return;
			const target = note.string + direction;
			if (target < 1 || target > instr.strings.length) return;
			const fret = note.midi - instr.strings[target - 1];
			if (fret < 0 || fret > 24) return;
			this.snapshot("Change the string");
			note.string = target;
			note.fret = fret;
		},

		// ----- playback -----
		async togglePlay() {
			if (this.isPlaying) {
				player.stop();
				this.isPlaying = false;
				this.playbackTick = -1;
				return;
			}
			this.isPlaying = true;
			const source = this.playAlong ? this.sourceAudio : null;
			const status = await player.play(
				JSON.parse(JSON.stringify(this.score)),
				(tick) => {
					this.playbackTick = tick;
				},
				() => {
					this.isPlaying = false;
					this.playbackTick = -1;
				},
				source
					? {
							audio: {
								buffer: source.buffer,
								offsetSec: source.offsetSec,
								// The alignment holds at the tempo it was computed for; if
								// the tempo was edited since, speed the recording to match.
								rate: this.score.tempo / source.tempo,
							},
						}
					: {},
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
			}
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
	},
});
