// Bringing older scores into the current shape.
//
// The native file has carried a `schemaVersion` since M1, but the local library
// and cloud rows predate staves, tunings and lyrics. They are stored as plain
// `Score` objects, so the migration has to work on objects as well as on the
// validated output of `importWebscore` — and it must be safe to run twice.
//
// A version-1 part held a flat `events` list. That becomes the first staff. A
// piano part then gains its empty bass staff, because a grand staff is what the
// instrument means now, not a separate mode the reader has to ask for.
import { getInstrument } from "./instruments";
import {
	type Articulation,
	type Clef,
	type Dynamic,
	type Lyric,
	type MeasureMark,
	type NotePitch,
	type Part,
	type Score,
	type ScoreEvent,
	type ScoreLayout,
	type Staff,
	DURATIONS,
	type Duration,
	measureTicks,
	newId,
	newStaff,
} from "./model";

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
const DRUM_KEYS = new Set([
	"kick",
	"snare",
	"crossstick",
	"rimshot",
	"hihat",
	"openhat",
	"tom1",
	"tom2",
	"floortom",
	"crash",
	"crash2",
	"china",
	"splash",
	"ride",
	"ride2",
	"bell",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function clef(value: unknown, fallback: Clef): Clef {
	return typeof value === "string" && CLEFS.has(value as Clef)
		? (value as Clef)
		: fallback;
}

/** The staves a new part of this instrument starts with. */
export function stavesForInstrument(instrumentId: string): Staff[] {
	return getInstrument(instrumentId).clefs.map((c) => newStaff(c));
}

/**
 * The staves a part should have after changing instrument.
 *
 * The instrument's own clefs decide the first staff and any it should always
 * have. Staves the part already carries are kept, with their notes, and their
 * clefs are re-read from the instrument where it names one. A lower staff with
 * real music in it survives a move to a one-staff instrument rather than being
 * discarded; it simply draws in the instrument's last clef.
 */
export function stavesForPart(part: Part, instrumentId: string): Staff[] {
	const clefs = getInstrument(instrumentId).clefs;
	const existing = part.staves;
	const count = Math.max(clefs.length, existing.length);
	const staves: Staff[] = [];
	for (let i = 0; i < count; i++) {
		const old = existing[i];
		const clefFor = clefs[i] ?? clefs[clefs.length - 1] ?? "treble";
		staves.push({
			id: old?.id ?? newId(),
			clef: clefFor,
			events: old?.events ?? [],
			voices: old?.voices,
		});
	}
	// Drop trailing staves that are empty and not part of the new instrument.
	while (
		staves.length > clefs.length &&
		staves[staves.length - 1].events.length === 0 &&
		(staves[staves.length - 1].voices?.every((voice) => voice.length === 0) ??
			true)
	) {
		staves.pop();
	}
	return staves;
}

function readNotes(value: unknown): NotePitch[] {
	if (!Array.isArray(value)) return [];
	const notes: NotePitch[] = [];
	for (const raw of value) {
		if (!isRecord(raw)) continue;
		const midi = raw.midi;
		if (typeof midi !== "number" || !Number.isFinite(midi)) continue;
		const note: NotePitch = {
			midi: Math.max(0, Math.min(127, Math.round(midi))),
		};
		if (
			typeof raw.string === "number" &&
			Number.isInteger(raw.string) &&
			raw.string > 0
		) {
			note.string = raw.string;
		}
		if (
			typeof raw.fret === "number" &&
			Number.isInteger(raw.fret) &&
			raw.fret >= 0
		) {
			note.fret = raw.fret;
		}
		if (typeof raw.drum === "string" && DRUM_KEYS.has(raw.drum)) {
			note.drum = raw.drum as NotePitch["drum"];
		}
		notes.push(note);
	}
	return notes;
}

function readLyrics(value: unknown): Lyric[] | undefined {
	if (!Array.isArray(value)) return undefined;
	const lyrics: Lyric[] = [];
	for (const raw of value) {
		if (!isRecord(raw)) continue;
		if (typeof raw.text !== "string") continue;
		const verse =
			typeof raw.verse === "number" && Number.isInteger(raw.verse)
				? Math.max(1, raw.verse)
				: 1;
		const lyric: Lyric = { text: raw.text, verse };
		if (raw.melisma === true) lyric.melisma = true;
		lyrics.push(lyric);
	}
	return lyrics.length > 0 ? lyrics : undefined;
}

function readEvent(value: unknown): ScoreEvent {
	if (!isRecord(value)) {
		return {
			id: newId(),
			duration: "q",
			dotted: false,
			rest: true,
			notes: [],
		};
	}
	const duration =
		typeof value.duration === "string" &&
		DURATIONS.some((d) => d.value === value.duration)
			? (value.duration as Duration)
			: "q";
	const event: ScoreEvent = {
		id: typeof value.id === "string" && value.id ? value.id : newId(),
		duration,
		dotted: value.dotted === true,
		rest: value.rest === true,
		notes: readNotes(value.notes),
	};
	if (event.rest) event.notes = [];
	if (value.triplet === true) event.triplet = true;
	const graces = readNotes(value.graceNotes);
	if (graces.length > 0) event.graceNotes = graces;
	if (
		typeof value.tremolo === "number" &&
		Number.isInteger(value.tremolo) &&
		value.tremolo >= 1 &&
		value.tremolo <= 8
	) {
		event.tremolo = value.tremolo;
	}
	const lyrics = readLyrics(value.lyrics);
	if (lyrics) event.lyrics = lyrics;
	if (value.tieToNext === true) event.tieToNext = true;
	if (value.slurStart === true) event.slurStart = true;
	if (value.slurEnd === true) event.slurEnd = true;
	if (
		typeof value.dynamic === "string" &&
		DYNAMICS.has(value.dynamic as Dynamic)
	) {
		event.dynamic = value.dynamic as Dynamic;
	}
	if (Array.isArray(value.articulations)) {
		const articulations = value.articulations.filter(
			(a): a is Articulation =>
				typeof a === "string" && ARTICULATIONS.has(a as Articulation),
		);
		if (articulations.length > 0) event.articulations = articulations;
	}
	if (typeof value.chord === "string" && value.chord.trim()) {
		event.chord = value.chord.trim().slice(0, 32);
	}
	return event;
}

function readStaff(value: unknown, fallbackClef: Clef): Staff {
	if (!isRecord(value)) return newStaff(fallbackClef);
	const staff: Staff = {
		id: typeof value.id === "string" && value.id ? value.id : newId(),
		clef: clef(value.clef, fallbackClef),
		events: Array.isArray(value.events) ? value.events.map(readEvent) : [],
	};
	if (Array.isArray(value.voices)) {
		const voices = value.voices
			.filter((voice) => Array.isArray(voice))
			.map((voice) => (voice as unknown[]).map(readEvent));
		if (voices.length > 0) staff.voices = voices;
	}
	return staff;
}

function readPart(value: unknown): Part | null {
	if (!isRecord(value)) return null;
	const instrumentId =
		typeof value.instrumentId === "string" ? value.instrumentId : "piano";
	const instr = getInstrument(instrumentId);
	const name =
		typeof value.name === "string" && value.name.trim()
			? value.name
			: instr.name;

	let staves: Staff[];
	if (Array.isArray(value.staves) && value.staves.length > 0) {
		staves = value.staves.map((staff, i) =>
			readStaff(staff, instr.clefs[i] ?? instr.clefs[0] ?? "treble"),
		);
	} else {
		// Version 1: one flat event list, written in the instrument's clef.
		const events = Array.isArray(value.events)
			? value.events.map(readEvent)
			: [];
		staves = [{ id: newId(), clef: instr.clefs[0] ?? "treble", events }];
	}
	// A piano must have both hands available even if the file only knew one.
	for (let i = staves.length; i < instr.clefs.length; i++) {
		staves.push(newStaff(instr.clefs[i] ?? instr.clefs[0] ?? "treble"));
	}
	if (instr.playback === "drums") {
		for (const staff of staves) staff.clef = "percussion";
	}

	const part: Part = {
		id: typeof value.id === "string" && value.id ? value.id : newId(),
		instrumentId: instr.id,
		name,
		staves,
	};

	if (typeof value.kitId === "string") part.kitId = value.kitId;
	if (
		typeof value.writtenTranspose === "number" &&
		Number.isFinite(value.writtenTranspose)
	) {
		part.writtenTranspose = Math.max(
			-48,
			Math.min(48, Math.round(value.writtenTranspose)),
		);
	}
	if (instr.strings) {
		if (
			Array.isArray(value.tuning) &&
			value.tuning.length > 0 &&
			value.tuning.every((n) => typeof n === "number" && Number.isFinite(n))
		) {
			part.tuning = value.tuning.map((n) =>
				Math.max(0, Math.min(127, Math.round(n as number))),
			);
		}
		if (
			typeof value.capo === "number" &&
			Number.isInteger(value.capo) &&
			value.capo >= 0 &&
			value.capo <= 12
		) {
			part.capo = value.capo;
		}
	}
	if (
		typeof value.volume === "number" &&
		Number.isFinite(value.volume) &&
		value.volume >= 0 &&
		value.volume <= 1
	) {
		part.volume = value.volume;
	}
	if (value.mute === true) part.mute = true;
	if (value.solo === true) part.solo = true;
	return part;
}

function readMarks(value: unknown): MeasureMark[] | undefined {
	if (!Array.isArray(value)) return undefined;
	const marks: MeasureMark[] = [];
	for (const raw of value) {
		if (!isRecord(raw)) continue;
		if (typeof raw.measure !== "number" || !Number.isInteger(raw.measure)) {
			continue;
		}
		const mark: MeasureMark = { measure: Math.max(0, raw.measure) };
		if (raw.repeatStart === true) mark.repeatStart = true;
		if (
			typeof raw.repeatEnd === "number" &&
			Number.isInteger(raw.repeatEnd) &&
			raw.repeatEnd >= 2 &&
			raw.repeatEnd <= 16
		) {
			mark.repeatEnd = raw.repeatEnd;
		}
		if (
			typeof raw.endingStart === "number" &&
			Number.isInteger(raw.endingStart) &&
			raw.endingStart >= 1
		) {
			mark.endingStart = raw.endingStart;
		}
		if (raw.endingStop === true) mark.endingStop = true;
		if (raw.segno === true) mark.segno = true;
		if (raw.coda === true) mark.coda = true;
		if (raw.toCoda === true) mark.toCoda = true;
		if (raw.fine === true) mark.fine = true;
		if (raw.dcAlFine === true) mark.dcAlFine = true;
		if (raw.dsAlCoda === true) mark.dsAlCoda = true;
		if (typeof raw.rehearsal === "string" && raw.rehearsal.trim()) {
			mark.rehearsal = raw.rehearsal.trim();
		}
		if (typeof raw.section === "string" && raw.section.trim()) {
			mark.section = raw.section.trim();
		}
		if (typeof raw.text === "string" && raw.text.trim()) {
			mark.text = raw.text.trim();
		}
		if (
			typeof raw.tempo === "number" &&
			Number.isFinite(raw.tempo) &&
			raw.tempo >= 20 &&
			raw.tempo <= 400
		) {
			mark.tempo = Math.round(raw.tempo);
		}
		marks.push(mark);
	}
	return marks.length > 0 ? marks : undefined;
}

function readLayout(value: unknown): ScoreLayout | undefined {
	if (!isRecord(value)) return undefined;
	const layout: ScoreLayout = {};
	if (value.pageSize === "letter" || value.pageSize === "a4") {
		layout.pageSize = value.pageSize;
	}
	if (typeof value.landscape === "boolean") layout.landscape = value.landscape;
	if (
		typeof value.margin === "number" &&
		Number.isFinite(value.margin) &&
		value.margin >= 0 &&
		value.margin <= 200
	) {
		layout.margin = Math.round(value.margin);
	}
	if (
		typeof value.systemsPerPage === "number" &&
		Number.isInteger(value.systemsPerPage) &&
		value.systemsPerPage >= 1 &&
		value.systemsPerPage <= 12
	) {
		layout.systemsPerPage = value.systemsPerPage;
	}
	if (typeof value.titleBlock === "boolean") {
		layout.titleBlock = value.titleBlock;
	}
	if (typeof value.pageNumbers === "boolean") {
		layout.pageNumbers = value.pageNumbers;
	}
	return Object.keys(layout).length > 0 ? layout : undefined;
}

/**
 * Turn anything score-shaped into a current `Score`.
 *
 * Deliberately total: a malformed record becomes a blank but usable score
 * rather than throwing during boot. The native file reader stays strict,
 * because a file the user chose to open deserves an error; a local record that
 * predates this version does not.
 */
export function normalizeScore(value: unknown): Score {
	const raw = isRecord(value) ? value : {};
	const timeSigRaw = isRecord(raw.timeSig) ? raw.timeSig : {};
	const beats =
		typeof timeSigRaw.beats === "number" && Number.isInteger(timeSigRaw.beats)
			? Math.max(1, Math.min(32, timeSigRaw.beats))
			: 4;
	const beatValue =
		typeof timeSigRaw.beatValue === "number" &&
		[2, 4, 8, 16].includes(timeSigRaw.beatValue)
			? timeSigRaw.beatValue
			: 4;
	const tempo =
		typeof raw.tempo === "number" && Number.isFinite(raw.tempo)
			? Math.max(20, Math.min(400, raw.tempo))
			: 120;
	const keyFifths =
		typeof raw.keyFifths === "number" && Number.isFinite(raw.keyFifths)
			? Math.max(-7, Math.min(7, Math.round(raw.keyFifths)))
			: 0;

	const parts = Array.isArray(raw.parts)
		? raw.parts.map(readPart).filter((part): part is Part => part !== null)
		: [];
	if (parts.length === 0) {
		const fallback = getInstrument("piano");
		parts.push({
			id: newId(),
			instrumentId: fallback.id,
			name: fallback.name,
			staves: stavesForInstrument(fallback.id),
		});
	}

	const score: Score = {
		title: typeof raw.title === "string" ? raw.title : "Untitled Score",
		composer: typeof raw.composer === "string" ? raw.composer : "",
		tempo,
		timeSig: { beats, beatValue },
		keyFifths,
		parts,
	};
	if (
		typeof raw.pickup === "number" &&
		Number.isFinite(raw.pickup) &&
		raw.pickup > 0 &&
		raw.pickup < measureTicks(score.timeSig)
	) {
		score.pickup = Math.round(raw.pickup);
	}
	const marks = readMarks(raw.marks);
	if (marks) score.marks = marks;
	const layout = readLayout(raw.layout);
	if (layout) score.layout = layout;
	if (
		typeof raw.masterVolume === "number" &&
		Number.isFinite(raw.masterVolume) &&
		raw.masterVolume >= 0 &&
		raw.masterVolume <= 1
	) {
		score.masterVolume = raw.masterVolume;
	}
	return score;
}
