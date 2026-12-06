// The native WebScore file: the whole score as JSON, plus a version.
//
// Every field the model carries has to survive a save and a load — kits,
// tuplets, graces, tremolo, drum voices, tab positions, staves, tunings and
// lyrics. The reader is deliberately forgiving about things that can be
// rebuilt (a missing id) and strict about anything that would change what the
// music means (a broken pitch or duration), so a bad file names the field it
// could not use instead of opening a half-drawn score.
//
// Version 2 gave a part a list of staves instead of one flat event list, and
// added alternate tunings, capo and lyrics. Version 1 files still open: their
// flat events become the first staff, and an instrument that now has two
// staves gains the empty second one.
import { DRUMS, INSTRUMENTS, getInstrument } from "./instruments";
import {
	type Clef,
	type DrumKey,
	type Duration,
	type Lyric,
	type NotePitch,
	type Part,
	type Score,
	type ScoreEvent,
	type Staff,
	type TimeSignature,
	newId,
} from "./model";

export const WEBSCORE_SCHEMA_VERSION = 2;

export interface WebscoreFile {
	schemaVersion: number;
	app: "webscore";
	savedAt: string;
	score: Score;
}

const DURATIONS = new Set<Duration>(["w", "h", "q", "8", "16", "32"]);
const BEAT_VALUES = new Set([2, 4, 8, 16]);
const CLEFS = new Set<Clef>(["treble", "bass", "percussion"]);
const DRUM_KEYS = new Set<string>(DRUMS.map((drum) => drum.key));
const INSTRUMENT_IDS = new Set(INSTRUMENTS.map((instrument) => instrument.id));

function invalid(message: string): never {
	throw new Error(message);
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isWholeNumber(value: unknown): value is number {
	return typeof value === "number" && Number.isInteger(value);
}

/**
 * A copy of the score with a stable key order.
 *
 * Writing the fields explicitly means two saves of the same score produce the
 * same file apart from `savedAt`, and a field the model adds later is a visible
 * omission here rather than a silent change in output.
 */
function scoreSnapshot(score: Score): Score {
	return {
		title: score.title,
		composer: score.composer,
		tempo: score.tempo,
		timeSig: {
			beats: score.timeSig.beats,
			beatValue: score.timeSig.beatValue,
		},
		keyFifths: score.keyFifths,
		parts: score.parts.map((part) => {
			const snapshot: Part = {
				id: part.id,
				instrumentId: part.instrumentId,
				name: part.name,
				staves: part.staves.map((staff) => ({
					id: staff.id,
					clef: staff.clef,
					events: staff.events.map((event) => {
						const copy: ScoreEvent = {
							id: event.id,
							duration: event.duration,
							dotted: event.dotted,
							rest: event.rest,
							notes: event.notes.map((note) => ({ ...note })),
						};
						if (event.triplet !== undefined) copy.triplet = event.triplet;
						if (event.graceNotes !== undefined) {
							copy.graceNotes = event.graceNotes.map((note) => ({ ...note }));
						}
						if (event.tremolo !== undefined) copy.tremolo = event.tremolo;
						if (event.lyrics !== undefined) {
							copy.lyrics = event.lyrics.map((lyric) => ({ ...lyric }));
						}
						return copy;
					}),
				})),
			};
			if (part.kitId !== undefined) snapshot.kitId = part.kitId;
			if (part.tuning !== undefined) snapshot.tuning = [...part.tuning];
			if (part.capo !== undefined) snapshot.capo = part.capo;
			return snapshot;
		}),
	};
}

/**
 * Pretty JSON for a `.webscore` download.
 *
 * Optional fields travel with the score whenever they are set. Nothing is
 * stripped: a triplet that became a plain eighth on save would sound wrong on
 * the next open, which is worse than a slightly larger file.
 */
export function exportWebscore(score: Score): string {
	const file: WebscoreFile = {
		schemaVersion: WEBSCORE_SCHEMA_VERSION,
		app: "webscore",
		savedAt: new Date().toISOString(),
		score: scoreSnapshot(score),
	};
	return JSON.stringify(file, null, 2);
}

/** Read a whole score file, wrapped or bare, into a validated Score. */
export function importWebscore(text: string): Score {
	let raw: unknown;
	try {
		raw = JSON.parse(text);
	} catch {
		invalid("This file is not valid JSON.");
	}

	let payload = raw;
	if (isRecord(raw) && "score" in raw) {
		readSchemaVersion(raw.schemaVersion);
		payload = raw.score;
	}
	return readScore(payload);
}

function readSchemaVersion(value: unknown): void {
	if (value === undefined) return;
	if (typeof value !== "number" || !Number.isFinite(value)) {
		invalid("schemaVersion must be a number.");
	}
	if (value > WEBSCORE_SCHEMA_VERSION) {
		invalid("This score was saved by a newer version of WebScore.");
	}
}

function readScore(value: unknown): Score {
	if (!isRecord(value)) invalid("This file does not contain a score.");

	const title = value.title;
	if (typeof title !== "string") invalid("The score's title must be text.");
	const composer = value.composer;
	if (typeof composer !== "string") {
		invalid("The score's composer must be text.");
	}

	const tempo = value.tempo;
	if (typeof tempo !== "number" || !Number.isFinite(tempo)) {
		invalid("The score's tempo must be a number.");
	}
	if (tempo < 20 || tempo > 400) {
		invalid("The score's tempo must be between 20 and 400 beats per minute.");
	}

	const timeSig = readTimeSignature(value.timeSig);
	const keyFifths = value.keyFifths;
	if (!isWholeNumber(keyFifths) || keyFifths < -7 || keyFifths > 7) {
		invalid("The score's keyFifths must be a whole number between -7 and 7.");
	}

	const parts = value.parts;
	if (!Array.isArray(parts) || parts.length === 0) {
		invalid("The score must have at least one part.");
	}

	return {
		title,
		composer,
		tempo,
		timeSig,
		keyFifths,
		parts: parts.map((part, i) => readPart(part, `parts[${i}]`)),
	};
}

function readTimeSignature(value: unknown): TimeSignature {
	if (!isRecord(value)) invalid("The score's timeSig must be an object.");
	const beats = value.beats;
	if (!isWholeNumber(beats) || beats < 1 || beats > 32) {
		invalid(
			"The score's timeSig.beats must be a whole number between 1 and 32.",
		);
	}
	const beatValue = value.beatValue;
	if (!isWholeNumber(beatValue) || !BEAT_VALUES.has(beatValue)) {
		invalid("The score's timeSig.beatValue must be 2, 4, 8 or 16.");
	}
	return { beats, beatValue };
}

function readPart(value: unknown, path: string): Part {
	if (!isRecord(value)) invalid(`${path} must be an object.`);

	const instrumentId = value.instrumentId;
	if (typeof instrumentId !== "string") {
		invalid(`${path}.instrumentId must be a string.`);
	}
	if (!INSTRUMENT_IDS.has(instrumentId)) {
		invalid(
			`${path}.instrumentId "${instrumentId}" is not an instrument WebScore knows.`,
		);
	}

	const name = value.name;
	if (typeof name !== "string") invalid(`${path}.name must be text.`);

	const staves = readStaves(value, path, instrumentId);
	// An instrument that is written on more than one staff always has them all
	// available, even when an older or hand-written file named only the first.
	const clefs = getInstrument(instrumentId).clefs;
	for (let i = staves.length; i < clefs.length; i++) {
		staves.push({ id: newId(), clef: clefs[i], events: [] });
	}
	if (getInstrument(instrumentId).playback === "drums") {
		for (const staff of staves) staff.clef = "percussion";
	}

	const part: Part = {
		id: typeof value.id === "string" && value.id ? value.id : newId(),
		instrumentId,
		name,
		staves,
	};

	if (value.kitId !== undefined) {
		if (typeof value.kitId !== "string") {
			invalid(`${path}.kitId must be text.`);
		}
		part.kitId = value.kitId;
	}
	if (value.tuning !== undefined) {
		if (!Array.isArray(value.tuning) || value.tuning.length === 0) {
			invalid(`${path}.tuning must be a non-empty array of MIDI numbers.`);
		}
		if (value.tuning.length > 12) {
			invalid(`${path}.tuning cannot have more than 12 strings.`);
		}
		part.tuning = value.tuning.map((n, i) => {
			if (!isWholeNumber(n) || n < 0 || n > 127) {
				invalid(`${path}.tuning[${i}] must be a MIDI number from 0 to 127.`);
			}
			return n;
		});
	}
	if (value.capo !== undefined) {
		if (!isWholeNumber(value.capo) || value.capo < 0 || value.capo > 12) {
			invalid(`${path}.capo must be a whole number between 0 and 12.`);
		}
		part.capo = value.capo;
	}
	// A tuning belongs to a fretboard. A file that carries one on a keyboard is
	// not wrong so much as meaningless; drop it rather than draw a tab staff.
	if (!getInstrument(instrumentId).strings) {
		part.tuning = undefined;
		part.capo = undefined;
	}
	return part;
}

function readStaves(
	value: Record<string, unknown>,
	path: string,
	instrumentId: string,
): Staff[] {
	// Version 2: a list of staves.
	if (value.staves !== undefined) {
		if (!Array.isArray(value.staves) || value.staves.length === 0) {
			invalid(`${path}.staves must be a non-empty array.`);
		}
		return value.staves.map((staff, i) =>
			readStaff(staff, `${path}.staves[${i}]`),
		);
	}
	// Version 1: one flat event list, which becomes the first staff.
	const events = value.events;
	if (!Array.isArray(events)) invalid(`${path}.events must be an array.`);
	const clef = getInstrument(instrumentId).clefs[0] ?? "treble";
	return [
		{
			id: newId(),
			clef,
			events: events.map((event, i) =>
				readEvent(event, `${path}.events[${i}]`),
			),
		},
	];
}

function readStaff(value: unknown, path: string): Staff {
	if (!isRecord(value)) invalid(`${path} must be an object.`);
	const clef = value.clef;
	if (typeof clef !== "string" || !CLEFS.has(clef as Clef)) {
		invalid(`${path}.clef must be treble, bass or percussion.`);
	}
	const events = value.events;
	if (!Array.isArray(events)) invalid(`${path}.events must be an array.`);
	return {
		id: typeof value.id === "string" && value.id ? value.id : newId(),
		clef: clef as Clef,
		events: events.map((event, i) => readEvent(event, `${path}.events[${i}]`)),
	};
}

function readEvent(value: unknown, path: string): ScoreEvent {
	if (!isRecord(value)) invalid(`${path} must be an object.`);

	const duration = value.duration;
	if (typeof duration !== "string" || !DURATIONS.has(duration as Duration)) {
		invalid(`${path}.duration must be one of w, h, q, 8, 16 or 32.`);
	}

	const dotted = readOptionalBoolean(value.dotted, false, `${path}.dotted`);
	const rest = readOptionalBoolean(value.rest, false, `${path}.rest`);

	let notesValue = value.notes;
	if (notesValue === undefined) {
		// A rest with no notes field is the shape older drafts used.
		notesValue = [];
	}
	if (!Array.isArray(notesValue)) invalid(`${path}.notes must be an array.`);

	const event: ScoreEvent = {
		id: typeof value.id === "string" && value.id ? value.id : newId(),
		duration: duration as Duration,
		dotted,
		rest,
		notes: notesValue.map((note, i) => readNote(note, `${path}.notes[${i}]`)),
	};

	if (value.triplet !== undefined) {
		event.triplet = readOptionalBoolean(
			value.triplet,
			false,
			`${path}.triplet`,
		);
	}
	if (value.graceNotes !== undefined) {
		if (!Array.isArray(value.graceNotes)) {
			invalid(`${path}.graceNotes must be an array.`);
		}
		event.graceNotes = value.graceNotes.map((note, i) =>
			readNote(note, `${path}.graceNotes[${i}]`),
		);
	}
	if (value.tremolo !== undefined) {
		const tremolo = value.tremolo;
		if (!isWholeNumber(tremolo) || tremolo < 1 || tremolo > 8) {
			invalid(`${path}.tremolo must be a whole number between 1 and 8.`);
		}
		event.tremolo = tremolo;
	}
	if (value.lyrics !== undefined) {
		if (!Array.isArray(value.lyrics)) {
			invalid(`${path}.lyrics must be an array.`);
		}
		event.lyrics = value.lyrics.map((lyric, i) =>
			readLyric(lyric, `${path}.lyrics[${i}]`),
		);
	}
	return event;
}

function readLyric(value: unknown, path: string): Lyric {
	if (!isRecord(value)) invalid(`${path} must be an object.`);
	const text = value.text;
	if (typeof text !== "string") invalid(`${path}.text must be text.`);
	const verse = value.verse;
	if (verse !== undefined && (!isWholeNumber(verse) || verse < 1)) {
		invalid(`${path}.verse must be a whole number of 1 or more.`);
	}
	const lyric: Lyric = { text, verse: verse ?? 1 };
	if (value.melisma !== undefined) {
		lyric.melisma = readOptionalBoolean(
			value.melisma,
			false,
			`${path}.melisma`,
		);
	}
	return lyric;
}

function readNote(value: unknown, path: string): NotePitch {
	if (!isRecord(value)) invalid(`${path} must be an object.`);

	const midi = value.midi;
	if (!isWholeNumber(midi) || midi < 0 || midi > 127) {
		invalid(`${path}.midi must be a whole number between 0 and 127.`);
	}

	const note: NotePitch = { midi };
	if (value.string !== undefined) {
		if (!isWholeNumber(value.string) || value.string < 0) {
			invalid(`${path}.string must be a whole number of 0 or more.`);
		}
		note.string = value.string;
	}
	if (value.fret !== undefined) {
		if (!isWholeNumber(value.fret) || value.fret < 0) {
			invalid(`${path}.fret must be a whole number of 0 or more.`);
		}
		note.fret = value.fret;
	}
	if (value.drum !== undefined) {
		if (typeof value.drum !== "string" || !DRUM_KEYS.has(value.drum)) {
			invalid(`${path}.drum must be one of the drum voices WebScore knows.`);
		}
		note.drum = value.drum as DrumKey;
	}
	return note;
}

function readOptionalBoolean(
	value: unknown,
	fallback: boolean,
	path: string,
): boolean {
	if (value === undefined) return fallback;
	if (typeof value !== "boolean") invalid(`${path} must be true or false.`);
	return value;
}
