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
// added alternate tunings, capo and lyrics. Version 3 added voices, written
// transposition, expression, a pickup, form marks and page layout. Version 4
// adds chord symbols and the mixer. Earlier files still open: version 1's flat
// events become the first staff, and an instrument that now has two staves
// gains the empty second one.
import { DRUMS, INSTRUMENTS, getInstrument } from "./instruments";
import {
	type Articulation,
	type Clef,
	type DrumKey,
	type Duration,
	type Dynamic,
	type Lyric,
	type MeasureMark,
	type NotePitch,
	type Part,
	type Score,
	type ScoreEvent,
	type ScoreLayout,
	type Staff,
	type TimeSignature,
	measureTicks,
	newId,
} from "./model";

export const WEBSCORE_SCHEMA_VERSION = 4;

export interface WebscoreFile {
	schemaVersion: number;
	app: "webscore";
	savedAt: string;
	score: Score;
}

const DURATIONS = new Set<Duration>(["w", "h", "q", "8", "16", "32"]);
const BEAT_VALUES = new Set([2, 4, 8, 16]);
const CLEFS = new Set<Clef>(["treble", "bass", "alto", "tenor", "percussion"]);
const DYNAMICS = new Set<Dynamic>([
	"ppp",
	"pp",
	"p",
	"mp",
	"mf",
	"f",
	"ff",
	"fff",
]);
const ARTICULATIONS = new Set<Articulation>([
	"staccato",
	"accent",
	"tenuto",
	"marcato",
]);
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
	const snapshot: Score = {
		title: score.title,
		composer: score.composer,
		tempo: score.tempo,
		timeSig: {
			beats: score.timeSig.beats,
			beatValue: score.timeSig.beatValue,
		},
		keyFifths: score.keyFifths,
		parts: score.parts.map((part) => {
			const partCopy: Part = {
				id: part.id,
				instrumentId: part.instrumentId,
				name: part.name,
				staves: part.staves.map((staff) => {
					const staffCopy: Staff = {
						id: staff.id,
						clef: staff.clef,
						events: staff.events.map(snapshotEvent),
					};
					if (staff.voices?.length) {
						staffCopy.voices = staff.voices.map((voice) =>
							voice.map(snapshotEvent),
						);
					}
					return staffCopy;
				}),
			};
			if (part.kitId !== undefined) partCopy.kitId = part.kitId;
			if (part.tuning !== undefined) partCopy.tuning = [...part.tuning];
			if (part.capo !== undefined) partCopy.capo = part.capo;
			if (part.writtenTranspose !== undefined) {
				partCopy.writtenTranspose = part.writtenTranspose;
			}
			if (part.volume !== undefined) partCopy.volume = part.volume;
			if (part.mute) partCopy.mute = true;
			if (part.solo) partCopy.solo = true;
			return partCopy;
		}),
	};
	if (score.pickup !== undefined) snapshot.pickup = score.pickup;
	if (score.marks !== undefined) {
		snapshot.marks = score.marks.map((mark) => ({ ...mark }));
	}
	if (score.layout !== undefined) snapshot.layout = { ...score.layout };
	if (score.masterVolume !== undefined) {
		snapshot.masterVolume = score.masterVolume;
	}
	return snapshot;
}

function snapshotEvent(event: ScoreEvent): ScoreEvent {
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
	if (event.tieToNext !== undefined) copy.tieToNext = event.tieToNext;
	if (event.slurStart !== undefined) copy.slurStart = event.slurStart;
	if (event.slurEnd !== undefined) copy.slurEnd = event.slurEnd;
	if (event.dynamic !== undefined) copy.dynamic = event.dynamic;
	if (event.articulations !== undefined) {
		copy.articulations = [...event.articulations];
	}
	if (event.chord !== undefined) copy.chord = event.chord;
	return copy;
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

	const score: Score = {
		title,
		composer,
		tempo,
		timeSig,
		keyFifths,
		parts: parts.map((part, i) => readPart(part, `parts[${i}]`)),
	};
	if (value.pickup !== undefined) {
		if (
			!isWholeNumber(value.pickup) ||
			value.pickup <= 0 ||
			value.pickup >= measureTicks(timeSig)
		) {
			invalid(
				"The score's pickup must be a whole number of ticks shorter than one measure.",
			);
		}
		score.pickup = value.pickup;
	}
	if (value.marks !== undefined) {
		if (!Array.isArray(value.marks))
			invalid("The score's marks must be an array.");
		score.marks = value.marks.map((mark, i) =>
			readMeasureMark(mark, `marks[${i}]`),
		);
	}
	if (value.layout !== undefined) {
		score.layout = readLayout(value.layout, "layout");
	}
	if (value.masterVolume !== undefined) {
		if (
			typeof value.masterVolume !== "number" ||
			!Number.isFinite(value.masterVolume) ||
			value.masterVolume < 0 ||
			value.masterVolume > 1
		) {
			invalid("The score's masterVolume must be between 0 and 1.");
		}
		score.masterVolume = value.masterVolume;
	}
	return score;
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

function readMeasureMark(value: unknown, path: string): MeasureMark {
	if (!isRecord(value)) invalid(`${path} must be an object.`);
	if (!isWholeNumber(value.measure) || value.measure < 0) {
		invalid(`${path}.measure must be a whole number of 0 or more.`);
	}
	const mark: MeasureMark = { measure: value.measure };
	for (const flag of [
		"repeatStart",
		"endingStop",
		"segno",
		"coda",
		"toCoda",
		"fine",
		"dcAlFine",
		"dsAlCoda",
	] as const) {
		if (value[flag] !== undefined) {
			if (typeof value[flag] !== "boolean") {
				invalid(`${path}.${flag} must be true or false.`);
			}
			if (value[flag]) mark[flag] = true;
		}
	}
	if (value.repeatEnd !== undefined) {
		if (!isWholeNumber(value.repeatEnd) || value.repeatEnd < 2) {
			invalid(`${path}.repeatEnd must be a whole number of 2 or more.`);
		}
		mark.repeatEnd = value.repeatEnd;
	}
	if (value.endingStart !== undefined) {
		if (!isWholeNumber(value.endingStart) || value.endingStart < 1) {
			invalid(`${path}.endingStart must be a whole number of 1 or more.`);
		}
		mark.endingStart = value.endingStart;
	}
	for (const field of ["rehearsal", "section", "text"] as const) {
		if (value[field] !== undefined) {
			if (typeof value[field] !== "string") {
				invalid(`${path}.${field} must be text.`);
			}
			if (value[field] as string) mark[field] = value[field] as string;
		}
	}
	if (value.tempo !== undefined) {
		if (
			typeof value.tempo !== "number" ||
			!Number.isFinite(value.tempo) ||
			value.tempo < 20 ||
			value.tempo > 400
		) {
			invalid(`${path}.tempo must be between 20 and 400.`);
		}
		mark.tempo = Math.round(value.tempo);
	}
	return mark;
}

function readLayout(value: unknown, path: string): ScoreLayout {
	if (!isRecord(value)) invalid(`${path} must be an object.`);
	const layout: ScoreLayout = {};
	if (value.pageSize !== undefined) {
		if (value.pageSize !== "letter" && value.pageSize !== "a4") {
			invalid(`${path}.pageSize must be "letter" or "a4".`);
		}
		layout.pageSize = value.pageSize;
	}
	for (const flag of ["landscape", "titleBlock", "pageNumbers"] as const) {
		if (value[flag] !== undefined) {
			if (typeof value[flag] !== "boolean") {
				invalid(`${path}.${flag} must be true or false.`);
			}
			layout[flag] = value[flag];
		}
	}
	if (value.margin !== undefined) {
		if (
			!isWholeNumber(value.margin) ||
			value.margin < 0 ||
			value.margin > 200
		) {
			invalid(`${path}.margin must be a whole number from 0 to 200.`);
		}
		layout.margin = value.margin;
	}
	if (value.systemsPerPage !== undefined) {
		if (
			!isWholeNumber(value.systemsPerPage) ||
			value.systemsPerPage < 1 ||
			value.systemsPerPage > 12
		) {
			invalid(`${path}.systemsPerPage must be a whole number from 1 to 12.`);
		}
		layout.systemsPerPage = value.systemsPerPage;
	}
	return layout;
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
	if (value.writtenTranspose !== undefined) {
		if (
			!isWholeNumber(value.writtenTranspose) ||
			value.writtenTranspose < -48 ||
			value.writtenTranspose > 48
		) {
			invalid(
				`${path}.writtenTranspose must be a whole number from -48 to 48.`,
			);
		}
		part.writtenTranspose = value.writtenTranspose;
	}
	if (value.volume !== undefined) {
		if (
			typeof value.volume !== "number" ||
			!Number.isFinite(value.volume) ||
			value.volume < 0 ||
			value.volume > 1
		) {
			invalid(`${path}.volume must be between 0 and 1.`);
		}
		part.volume = value.volume;
	}
	for (const flag of ["mute", "solo"] as const) {
		if (value[flag] !== undefined) {
			if (typeof value[flag] !== "boolean") {
				invalid(`${path}.${flag} must be true or false.`);
			}
			if (value[flag]) part[flag] = true;
		}
	}
	// A tuning belongs to a fretboard. A file that carries one on a keyboard is
	// not wrong so much as meaningless; drop it rather than draw a tab staff.
	if (!getInstrument(instrumentId).strings) {
		delete part.tuning;
		delete part.capo;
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
		invalid(`${path}.clef must be treble, bass, alto, tenor or percussion.`);
	}
	const events = value.events;
	if (!Array.isArray(events)) invalid(`${path}.events must be an array.`);
	const staff: Staff = {
		id: typeof value.id === "string" && value.id ? value.id : newId(),
		clef: clef as Clef,
		events: events.map((event, i) => readEvent(event, `${path}.events[${i}]`)),
	};
	if (value.voices !== undefined) {
		if (!Array.isArray(value.voices)) {
			invalid(`${path}.voices must be an array.`);
		}
		staff.voices = value.voices.map((voice, v) => {
			if (!Array.isArray(voice)) {
				invalid(`${path}.voices[${v}] must be an array.`);
			}
			return voice.map((event, i) =>
				readEvent(event, `${path}.voices[${v}][${i}]`),
			);
		});
	}
	return staff;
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
	for (const flag of ["tieToNext", "slurStart", "slurEnd"] as const) {
		if (value[flag] !== undefined) {
			event[flag] = readOptionalBoolean(value[flag], false, `${path}.${flag}`);
		}
	}
	if (value.dynamic !== undefined) {
		if (
			typeof value.dynamic !== "string" ||
			!DYNAMICS.has(value.dynamic as Dynamic)
		) {
			invalid(`${path}.dynamic must be ppp, pp, p, mp, mf, f, ff or fff.`);
		}
		event.dynamic = value.dynamic as Dynamic;
	}
	if (value.articulations !== undefined) {
		if (!Array.isArray(value.articulations)) {
			invalid(`${path}.articulations must be an array.`);
		}
		event.articulations = value.articulations.map((a, i) => {
			if (typeof a !== "string" || !ARTICULATIONS.has(a as Articulation)) {
				invalid(
					`${path}.articulations[${i}] must be staccato, accent, tenuto or marcato.`,
				);
			}
			return a as Articulation;
		});
	}
	if (value.chord !== undefined) {
		if (typeof value.chord !== "string") {
			invalid(`${path}.chord must be text.`);
		}
		const chord = value.chord.trim();
		if (chord.length > 32) {
			invalid(`${path}.chord cannot be longer than 32 characters.`);
		}
		if (chord) event.chord = chord;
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
