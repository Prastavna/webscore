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
import { useAuthStore } from "@/stores/auth";
import {
	readDefaultInstrumentId,
	readKitFor,
	useSettingsStore,
} from "@/stores/settings";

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

interface ScoreState {
	score: Score;
	cursor: Cursor;
	selectedDuration: Duration;
	dotted: boolean;
	isPlaying: boolean;
	playbackTick: number;
	undoStack: string[];
	redoStack: string[];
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
	},

	actions: {
		// ----- history -----
		snapshot() {
			this.undoStack.push(JSON.stringify(this.score));
			if (this.undoStack.length > MAX_UNDO) this.undoStack.shift();
			this.redoStack = [];
		},
		undo() {
			const prev = this.undoStack.pop();
			if (!prev) return;
			this.redoStack.push(JSON.stringify(this.score));
			this.score = JSON.parse(prev);
			this.clampCursor();
		},
		redo() {
			const next = this.redoStack.pop();
			if (!next) return;
			this.undoStack.push(JSON.stringify(this.score));
			this.score = JSON.parse(next);
			this.clampCursor();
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
			this.snapshot();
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
			this.snapshot();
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
			this.snapshot();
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
			this.snapshot();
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
			this.snapshot();
			this.score.parts.splice(partIndex, 1);
			this.clampCursor();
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
				this.snapshot();
				event.duration = d;
			}
		},
		toggleDot() {
			this.dotted = !this.dotted;
			const event = this.currentEvent;
			if (event) {
				this.snapshot();
				event.dotted = this.dotted;
			}
		},

		// ----- note entry -----
		/** Insert or replace at the cursor, then advance. */
		placeEvent(event: ScoreEvent, chord = false) {
			const part = this.currentPart;
			if (!part) return;
			this.snapshot();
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
			this.snapshot();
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
			this.snapshot();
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
			this.snapshot();
			part.events.splice(idx, 1);
			this.cursor.eventIndex = idx;
		},

		/** Arrow up/down: transpose (pitched), move string (tab keeps pitch), cycle drum. */
		transposeSelection(direction: 1 | -1) {
			const part = this.currentPart;
			const event = this.currentEvent;
			if (!part || !event || event.rest || event.notes.length === 0) return;
			const instr = getInstrument(part.instrumentId);
			this.snapshot();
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
			this.snapshot();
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
		setTempo(tempo: number) {
			this.score.tempo = Math.min(400, Math.max(20, tempo));
		},
		setTimeSig(beats: number, beatValue: number) {
			this.snapshot();
			this.score.timeSig = { beats, beatValue };
		},
		setKeyFifths(fifths: number) {
			this.snapshot();
			this.score.keyFifths = fifths;
		},
	},
});
