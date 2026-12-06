// Starter scores.
//
// A blank staff is honest but not inviting. These templates give a musician a
// bar or two of something real in their own family — a groove, a grand staff, a
// quartet, a lead sheet — and every one of them is editable with the same
// commands as a hand-written score. They are deliberately short: a template is
// a place to start, not a finished piece.

import { getDrum, getInstrument, tuningFor } from "./instruments";
import { stavesForInstrument } from "./migrate";
import {
	type Duration,
	type DrumKey,
	type MeasureMark,
	type NotePitch,
	type Part,
	type Score,
	type ScoreEvent,
	newId,
} from "./model";
import { findStringFret } from "./pitch";

const LETTER_SEMITONE: Record<string, number> = {
	C: 0,
	D: 2,
	E: 4,
	F: 5,
	G: 7,
	A: 9,
	B: 11,
};

/** "C4", "F#3", "Bb2" to a sounding MIDI number. */
function midi(name: string): number {
	const match = /^([A-G])([#b]?)(-?\d)$/.exec(name);
	if (!match) throw new Error(`Bad note name: ${name}`);
	const alter = match[2] === "#" ? 1 : match[2] === "b" ? -1 : 0;
	return (Number(match[3]) + 1) * 12 + LETTER_SEMITONE[match[1]] + alter;
}

interface NoteSpec {
	/** One name, or a chord written with "+". */
	notes: string;
	duration: Duration;
	dotted?: boolean;
	rest?: boolean;
	lyric?: string;
	melisma?: boolean;
}

function event(spec: NoteSpec): ScoreEvent {
	const notes: NotePitch[] = spec.rest
		? []
		: spec.notes.split("+").map((name) => ({ midi: midi(name) }));
	const result: ScoreEvent = {
		id: newId(),
		duration: spec.duration,
		dotted: spec.dotted ?? false,
		rest: spec.rest ?? false,
		notes,
	};
	if (spec.lyric !== undefined) {
		result.lyrics = [
			{
				text: spec.lyric,
				verse: 1,
				...(spec.melisma ? { melisma: true } : {}),
			},
		];
	}
	return result;
}

function events(specs: NoteSpec[]): ScoreEvent[] {
	return specs.map(event);
}

function makePart(
	instrumentId: string,
	name: string,
	specs: NoteSpec[],
	staffIndex = 0,
): Part {
	const part: Part = {
		id: newId(),
		instrumentId,
		name,
		staves: stavesForInstrument(instrumentId),
	};
	const target = part.staves[staffIndex] ?? part.staves[0];
	target.events = events(specs);
	fingerPart(part);
	return part;
}

/**
 * Drum templates carry the voice in the note rather than a MIDI number, so
 * build them separately instead of pretending they are pitched notes.
 */
function makeDrumPart(name: string, specs: [DrumKey, Duration][]): Part {
	const part: Part = {
		id: newId(),
		instrumentId: "drums",
		name,
		staves: stavesForInstrument("drums"),
	};
	part.staves[0].events = specs.map(([key, duration]) => {
		const drum = getDrum(key);
		return {
			id: newId(),
			duration,
			dotted: false,
			rest: false,
			notes: [{ midi: drum.gmMidi, drum: drum.key }],
		};
	});
	return part;
}

/** Fill tab positions so a fretted template opens with its tab line readable. */
function fingerPart(part: Part): void {
	const strings = tuningFor(part);
	if (!strings) return;
	for (const staff of part.staves) {
		for (const voice of [staff.events, ...(staff.voices ?? [])]) {
			for (const event of voice) {
				const used: number[] = [];
				for (const note of event.notes) {
					const position = findStringFret(
						note.midi,
						strings,
						used,
						part.capo ?? 0,
					);
					if (position) {
						note.string = position.string;
						note.fret = position.fret;
						used.push(position.string);
					}
				}
			}
		}
	}
}

function baseScore(title: string, tempo = 120): Score {
	return {
		title,
		composer: "",
		tempo,
		timeSig: { beats: 4, beatValue: 4 },
		keyFifths: 0,
		parts: [],
		layout: {
			pageSize: "a4",
			landscape: false,
			margin: 48,
			systemsPerPage: 2,
			titleBlock: true,
			pageNumbers: true,
		},
	};
}

export interface TemplateDef {
	id: string;
	name: string;
	description: string;
	build: () => Score;
}

function blank(instrumentId = "piano"): Score {
	const instr = getInstrument(instrumentId);
	const score = baseScore("Untitled Score");
	score.parts = [
		{
			id: newId(),
			instrumentId: instr.id,
			name: instr.name,
			staves: stavesForInstrument(instr.id),
		},
	];
	return score;
}

function pianoGrandStaff(): Score {
	const score = baseScore("Piano Sketch", 96);
	const part: Part = {
		id: newId(),
		instrumentId: "piano",
		name: "Piano",
		staves: stavesForInstrument("piano"),
	};
	// A four-bar antecedent: melody above, broken chord below.
	part.staves[0].events = events([
		{ notes: "E5", duration: "h" },
		{ notes: "G5", duration: "q" },
		{ notes: "F5", duration: "q" },
		{ notes: "D5", duration: "h" },
		{ notes: "E5", duration: "q" },
		{ notes: "C5", duration: "q" },
		{ notes: "C5", duration: "w" },
		{ notes: "G4", duration: "h" },
		{ notes: "A4", duration: "q" },
		{ notes: "B4", duration: "q" },
		{ notes: "C5", duration: "w", dotted: true },
	]);
	part.staves[1].events = events([
		{ notes: "C3", duration: "q" },
		{ notes: "G3", duration: "q" },
		{ notes: "E4", duration: "q" },
		{ notes: "G3", duration: "q" },
		{ notes: "G2", duration: "q" },
		{ notes: "D3", duration: "q" },
		{ notes: "B3", duration: "q" },
		{ notes: "D3", duration: "q" },
		{ notes: "A2", duration: "q" },
		{ notes: "E3", duration: "q" },
		{ notes: "C4", duration: "q" },
		{ notes: "E3", duration: "q" },
		{ notes: "F2", duration: "q" },
		{ notes: "C3", duration: "q" },
		{ notes: "A3", duration: "q" },
		{ notes: "C3", duration: "q" },
		{ notes: "C3", duration: "w" },
	]);
	score.parts = [part];
	return score;
}

function drumGroove(): Score {
	const score = baseScore("Drum Groove", 110);
	const bar: [DrumKey, Duration][] = [
		["kick", "8"],
		["hihat", "8"],
		["snare", "8"],
		["hihat", "8"],
		["kick", "8"],
		["kick", "8"],
		["snare", "8"],
		["hihat", "8"],
	];
	const fill: [DrumKey, Duration][] = [
		["kick", "8"],
		["hihat", "8"],
		["snare", "8"],
		["hihat", "8"],
		["snare", "8"],
		["tom1", "8"],
		["tom2", "8"],
		["floortom", "8"],
	];
	const end: [DrumKey, Duration][] = [
		["crash", "q"],
		["kick", "q"],
		["kick", "h"],
	];
	score.parts = [makeDrumPart("Drum Kit", [...bar, ...bar, ...fill, ...end])];
	return score;
}

function leadSheet(): Score {
	const score = baseScore("Lead Sheet", 108);
	const melody: NoteSpec[] = [
		{ notes: "G4", duration: "q", lyric: "When" },
		{ notes: "A4", duration: "q", lyric: "the" },
		{ notes: "B4", duration: "h", lyric: "morn-" },
		{ notes: "G4", duration: "q", lyric: "ing" },
		{ notes: "E4", duration: "q", lyric: "lights" },
		{ notes: "G4", duration: "q", lyric: "the" },
		{ notes: "A4", duration: "q", lyric: "sky," },
		{ notes: "B4", duration: "h", lyric: "I" },
		{ notes: "D5", duration: "q", lyric: "hear" },
		{ notes: "B4", duration: "q", lyric: "a" },
		{ notes: "A4", duration: "q", lyric: "new" },
		{ notes: "G4", duration: "q", lyric: "song." },
		{ notes: "E4", duration: "h", lyric: "Ev-" },
		{ notes: "G4", duration: "q", lyric: "ery" },
		{ notes: "A4", duration: "q", lyric: "heart" },
		{ notes: "G4", duration: "w", lyric: "sing." },
	];
	score.parts = [makePart("voice", "Voice", melody)];
	return score;
}

function bandScore(): Score {
	const score = baseScore("Band Sketch", 100);
	score.keyFifths = 0;

	const piano: Part = {
		id: newId(),
		instrumentId: "piano",
		name: "Piano",
		staves: stavesForInstrument("piano"),
	};
	piano.staves[0].events = events([
		{ notes: "C4+E4+G4", duration: "w" },
		{ notes: "A3+C4+E4", duration: "w" },
		{ notes: "F3+A3+C4", duration: "w" },
		{ notes: "G3+B3+D4", duration: "w" },
	]);
	piano.staves[1].events = events([
		{ notes: "C3", duration: "w" },
		{ notes: "A2", duration: "w" },
		{ notes: "F2", duration: "w" },
		{ notes: "G2", duration: "w" },
	]);

	const guitar = makePart("guitar", "Guitar", [
		{ notes: "C4+E4+G4", duration: "w" },
		{ notes: "A3+C4+E4", duration: "w" },
		{ notes: "F3+A3+C4", duration: "w" },
		{ notes: "G3+B3+D4", duration: "w" },
	]);
	const bass = makePart("bass", "Bass", [
		{ notes: "C2", duration: "w" },
		{ notes: "A1", duration: "w" },
		{ notes: "F1", duration: "w" },
		{ notes: "G1", duration: "w" },
	]);
	const drums = makeDrumPart("Drums", [
		["kick", "q"],
		["hihat", "q"],
		["snare", "q"],
		["hihat", "q"],
		["kick", "q"],
		["hihat", "q"],
		["snare", "q"],
		["hihat", "q"],
		["kick", "q"],
		["hihat", "q"],
		["snare", "q"],
		["hihat", "q"],
		["kick", "q"],
		["hihat", "q"],
		["snare", "q"],
		["hihat", "q"],
	]);
	score.parts = [piano, guitar, bass, drums];
	return score;
}

function stringQuartet(): Score {
	const score = baseScore("String Quartet Sketch", 84);
	score.keyFifths = 1;

	const violin1 = makePart("violin", "Violin 1", [
		{ notes: "A4", duration: "h" },
		{ notes: "B4", duration: "q" },
		{ notes: "C#5", duration: "q" },
		{ notes: "D5", duration: "w" },
		{ notes: "C#5", duration: "h" },
		{ notes: "B4", duration: "q" },
		{ notes: "A4", duration: "q" },
		{ notes: "A4", duration: "w", dotted: true },
	]);
	const violin2 = makePart("violin", "Violin 2", [
		{ notes: "E4", duration: "w" },
		{ notes: "F#4", duration: "w" },
		{ notes: "E4", duration: "w" },
		{ notes: "E4", duration: "w", dotted: true },
	]);
	const viola = makePart("viola", "Viola", [
		{ notes: "C4", duration: "w" },
		{ notes: "D4", duration: "w" },
		{ notes: "C4", duration: "w" },
		{ notes: "C4", duration: "w", dotted: true },
	]);
	const cello = makePart("cello", "Cello", [
		{ notes: "A2", duration: "w" },
		{ notes: "D3", duration: "w" },
		{ notes: "A2", duration: "w" },
		{ notes: "A2", duration: "w", dotted: true },
	]);
	score.parts = [violin1, violin2, viola, cello];
	return score;
}

function windEtude(): Score {
	const score = baseScore("Wind Etude", 96);
	score.keyFifths = 2;
	const clarinet = makePart("clarinet", "Clarinet in B♭", [
		{ notes: "D4", duration: "q" },
		{ notes: "E4", duration: "q" },
		{ notes: "F#4", duration: "q" },
		{ notes: "G4", duration: "q" },
		{ notes: "A4", duration: "h" },
		{ notes: "F#4", duration: "h" },
		{ notes: "E4", duration: "q" },
		{ notes: "D4", duration: "q" },
		{ notes: "E4", duration: "h" },
		{ notes: "D4", duration: "w" },
	]);
	score.parts = [clarinet];
	return score;
}

/** A first-ending repeat, so the template gallery can show a form mark. */
function marchForm(): Score {
	const score = baseScore("March Form", 112);
	const melody = makePart("flute", "Flute", [
		{ notes: "G4", duration: "q" },
		{ notes: "G4", duration: "q" },
		{ notes: "A4", duration: "q" },
		{ notes: "B4", duration: "q" },
		{ notes: "C5", duration: "h" },
		{ notes: "B4", duration: "h" },
		{ notes: "A4", duration: "q" },
		{ notes: "G4", duration: "q" },
		{ notes: "A4", duration: "h" },
		{ notes: "G4", duration: "h" },
	]);
	const marks: MeasureMark[] = [
		{ measure: 0, repeatStart: true },
		{ measure: 1, endingStart: 1, endingStop: true, repeatEnd: 2 },
		{ measure: 2, endingStart: 2, endingStop: true },
	];
	score.parts = [melody];
	score.marks = marks;
	return score;
}

export const TEMPLATES: TemplateDef[] = [
	{
		id: "blank",
		name: "Blank staff",
		description: "The instrument you already chose, with nothing written.",
		build: () => blank(),
	},
	{
		id: "piano-grand",
		name: "Piano grand staff",
		description: "Four bars, melody above and a broken chord below.",
		build: pianoGrandStaff,
	},
	{
		id: "drum-groove",
		name: "Drum groove",
		description: "Two bars of rock beat with a fill.",
		build: drumGroove,
	},
	{
		id: "lead-sheet",
		name: "Lead sheet",
		description: "A vocal line with one verse of lyrics.",
		build: leadSheet,
	},
	{
		id: "band",
		name: "Band sketch",
		description: "Piano, guitar, bass and drums on the same four chords.",
		build: bandScore,
	},
	{
		id: "quartet",
		name: "String quartet",
		description: "Two violins, viola and cello, four bars in G.",
		build: stringQuartet,
	},
	{
		id: "wind-etude",
		name: "Wind etude",
		description: "A B♭ clarinet line, written the way the player reads it.",
		build: windEtude,
	},
	{
		id: "march-form",
		name: "March with repeats",
		description: "A flute melody with a first and second ending.",
		build: marchForm,
	},
];

export function buildTemplate(id: string, instrumentId?: string): Score | null {
	const template = TEMPLATES.find((candidate) => candidate.id === id);
	if (!template) return null;
	const score = template.build();
	// The blank template follows the instrument already chosen for new scores.
	if (id === "blank" && instrumentId) return blank(instrumentId);
	return score;
}
