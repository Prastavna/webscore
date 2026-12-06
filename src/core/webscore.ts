// The native WebScore file: the whole score as JSON, plus a version.
//
// Every field the model carries has to survive a save and a load — kits,
// tuplets, graces, tremolo, drum voices, tab positions. The reader is
// deliberately forgiving about things that can be rebuilt (a missing id) and
// strict about anything that would change what the music means (a broken
// pitch or duration), so a bad file names the field it could not use instead
// of opening a half-drawn score.
import { DRUMS, INSTRUMENTS } from "./instruments";
import {
	type DrumKey,
	type Duration,
	type NotePitch,
	type Part,
	type Score,
	type ScoreEvent,
	type TimeSignature,
	newId,
} from "./model";

export const WEBSCORE_SCHEMA_VERSION = 1;

export interface WebscoreFile {
	schemaVersion: number;
	app: "webscore";
	savedAt: string;
	score: Score;
}

const DURATIONS = new Set<Duration>(["w", "h", "q", "8", "16", "32"]);
const BEAT_VALUES = new Set([2, 4, 8, 16]);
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
				events: part.events.map((event) => {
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
					return copy;
				}),
			};
			if (part.kitId !== undefined) snapshot.kitId = part.kitId;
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

	const events = value.events;
	if (!Array.isArray(events)) invalid(`${path}.events must be an array.`);

	const part: Part = {
		id: typeof value.id === "string" && value.id ? value.id : newId(),
		instrumentId,
		name,
		events: events.map((event, i) => readEvent(event, `${path}.events[${i}]`)),
	};

	if (value.kitId !== undefined) {
		if (typeof value.kitId !== "string") {
			invalid(`${path}.kitId must be text.`);
		}
		part.kitId = value.kitId;
	}
	return part;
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
	return event;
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
