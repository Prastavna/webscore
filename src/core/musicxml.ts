// MusicXML export (full) and best-effort import (score-partwise).

import { measureLength } from "./bars";
import { parseChord, transposeChord } from "./chord-symbol";
import {
	type DrumDef,
	DRUMS,
	drumByMidi,
	drumForDeviceNote,
	getDrum,
	getInstrument,
	instrumentWrittenTranspose,
	tuningFor,
	writtenTransposeFor,
} from "./instruments";
import {
	type Articulation,
	type Clef,
	DURATION_TICKS,
	type Duration,
	type Dynamic,
	type Lyric,
	type MeasureMark,
	type NotePitch,
	PPQ,
	type Part,
	type Score,
	type ScoreEvent,
	type Staff,
	eventTicks,
	measureTicks,
	newId,
	sliceMeasures,
	staffVoices,
} from "./model";
import {
	findStringFret,
	pitchClassName,
	toSoundingMidi,
	writtenKeyFifths,
} from "./pitch";

const TYPE_NAMES: Record<Duration, string> = {
	w: "whole",
	h: "half",
	q: "quarter",
	"8": "eighth",
	"16": "16th",
	"32": "32nd",
};

const STEP_ALTER: [string, number][] = [
	["C", 0],
	["C", 1],
	["D", 0],
	["D", 1],
	["E", 0],
	["F", 0],
	["F", 1],
	["G", 0],
	["G", 1],
	["A", 0],
	["A", 1],
	["B", 0],
];

const DYNAMIC_NAMES: Dynamic[] = [
	"ppp",
	"pp",
	"p",
	"mp",
	"mf",
	"f",
	"ff",
	"fff",
];

/** MusicXML's element names for the articulations the model keeps. */
const ARTICULATION_TAGS: Record<Articulation, string> = {
	staccato: "staccato",
	accent: "accent",
	tenuto: "tenuto",
	marcato: "strong-accent",
};

function esc(s: string): string {
	return s
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;");
}

function pitchXml(midi: number): string {
	const [step, alter] = STEP_ALTER[((midi % 12) + 12) % 12];
	const octave = Math.floor(midi / 12) - 1;
	return (
		`<pitch><step>${step}</step>` +
		(alter ? `<alter>${alter}</alter>` : "") +
		`<octave>${octave}</octave></pitch>`
	);
}

/** A drum voice's MusicXML id, from the note's own key or its GM number. */
function drumKeyOf(note: NotePitch): DrumDef["key"] | undefined {
	return note.drum ?? drumByMidi(note.midi)?.key;
}

function unpitchedXml(note: NotePitch): string {
	const drum = note.drum ? getDrum(note.drum) : drumByMidi(note.midi);
	const staffKey = drum?.staffKey ?? "c/5";
	const [step, octave] = staffKey.split("/");
	return (
		`<unpitched><display-step>${step.toUpperCase()}</display-step>` +
		`<display-octave>${octave}</display-octave></unpitched>`
	);
}

interface NoteOptions {
	isDrums: boolean;
	/** 1-based staff number; only set on a part with more than one staff. */
	staff?: number;
	/** 1-based independent voice on that staff. */
	voice?: number;
	/** Part-list instrument id, for a drum note. */
	instrumentId?: string;
	/** Lyric markup, attached to the first note of a chord only. */
	lyricXml?: string;
	/**
	 * Semitones added to the sounding pitch for the written `<pitch>`.
	 *
	 * MusicXML carries written pitch; `note.midi` is sounding. Guitar and bass
	 * are written an octave above what they sound, so an export that wrote the
	 * sounding number would open an octave low in another notation program.
	 */
	writtenTranspose?: number;
	/** This note is tied forward to the same pitch in the next event. */
	tieStart?: boolean;
	/** This note is the continuation of a tie from the previous event. */
	tieStop?: boolean;
	/** A slur begins or ends on this note; only the first of a chord carries it. */
	slurStart?: boolean;
	slurEnd?: boolean;
	/** Articulations written on the event, also only on the first chord note. */
	articulations?: Articulation[];
}

function noteXml(
	event: ScoreEvent,
	note: NotePitch | null,
	isChordNote: boolean,
	options: NoteOptions,
): string {
	const parts: string[] = ["<note>"];
	if (isChordNote) parts.push("<chord/>");
	if (event.rest || !note) {
		parts.push("<rest/>");
	} else if (options.isDrums) {
		parts.push(unpitchedXml(note));
	} else {
		parts.push(pitchXml(note.midi + (options.writtenTranspose ?? 0)));
	}
	parts.push(`<duration>${eventTicks(event)}</duration>`);
	if (options.voice !== undefined) {
		parts.push(`<voice>${options.voice}</voice>`);
	}
	if (note && options.isDrums && options.instrumentId) {
		parts.push(`<instrument id="${options.instrumentId}"/>`);
	}
	parts.push(`<type>${TYPE_NAMES[event.duration]}</type>`);
	if (event.dotted) parts.push("<dot/>");
	if (event.triplet) {
		parts.push(
			"<time-modification><actual-notes>3</actual-notes>" +
				"<normal-notes>2</normal-notes></time-modification>",
		);
	}
	if (note && options.isDrums) {
		const drum = drumKeyOf(note);
		if (drum && getDrum(drum).notehead) {
			parts.push(`<notehead>${getDrum(drum).notehead}</notehead>`);
		}
	}
	if (options.staff !== undefined) {
		parts.push(`<staff>${options.staff}</staff>`);
	}
	// `<tie>` is a note-level performance instruction; `<tied>` in notations is
	// the engraving. Both are written so a reader and a sequencer agree.
	if (note && !event.rest) {
		if (options.tieStart) parts.push('<tie type="start"/>');
		if (options.tieStop) parts.push('<tie type="stop"/>');
	}

	const notations: string[] = [];
	if (note && !event.rest) {
		if (options.tieStart) notations.push('<tied type="start"/>');
		if (options.tieStop) notations.push('<tied type="stop"/>');
		if (options.slurStart) notations.push('<slur type="start" number="1"/>');
		if (options.slurEnd) notations.push('<slur type="end" number="1"/>');
		const articulations = options.articulations ?? [];
		if (articulations.length > 0) {
			notations.push(
				`<articulations>${articulations
					.map((articulation) => `<${ARTICULATION_TAGS[articulation]}/>`)
					.join("")}</articulations>`,
			);
		}
	}
	if (note?.string && note.fret !== undefined) {
		notations.push(
			"<technical>" +
				`<string>${note.string}</string><fret>${note.fret}</fret>` +
				"</technical>",
		);
	}
	if (event.tremolo && !isChordNote && !event.rest) {
		notations.push(
			`<ornaments><tremolo type="single">${event.tremolo}</tremolo></ornaments>`,
		);
	}
	if (notations.length > 0) {
		parts.push(`<notations>${notations.join("")}</notations>`);
	}
	if (options.lyricXml) parts.push(options.lyricXml);
	parts.push("</note>");
	return parts.join("");
}

/** A written dynamic at an event, drawn below the staff. */
function dynamicsXml(dynamic: Dynamic): string {
	return (
		'<direction placement="below"><direction-type><dynamics>' +
		`<${dynamic}/>` +
		"</dynamics></direction-type></direction>"
	);
}

/** MusicXML's harmony kinds for the chord qualities this model knows. */
const HARMONY_KINDS: Record<string, string> = {
	"": "major",
	m: "minor",
	7: "dominant",
	maj7: "major-seventh",
	m7: "minor-seventh",
	dim: "diminished",
	aug: "augmented",
	sus4: "suspended-fourth",
	sus2: "suspended-second",
	"6": "major-sixth",
	m6: "minor-sixth",
	dim7: "diminished-seventh",
	"m7♭5": "half-diminished",
	m7b5: "half-diminished",
	"9": "dominant-ninth",
	maj9: "major-ninth",
	m9: "minor-ninth",
	"7sus4": "dominant-suspended-fourth",
};

/** The inverse table, for reading a harmony element. */
const HARMONY_SUFFIX: Record<string, string> = {
	major: "",
	minor: "m",
	dominant: "7",
	"major-seventh": "maj7",
	"minor-seventh": "m7",
	diminished: "dim",
	augmented: "aug",
	"suspended-fourth": "sus4",
	"suspended-second": "sus2",
	"major-sixth": "6",
	"minor-sixth": "m6",
	"diminished-seventh": "dim7",
	"half-diminished": "m7♭5",
	"dominant-ninth": "9",
	"major-ninth": "maj9",
	"minor-ninth": "m9",
	"dominant-suspended-fourth": "7sus4",
};

/** Read a MusicXML `<harmony>` back into a chord symbol, in written pitch. */
function readHarmony(el: Element): string | null {
	const kindEl = el.querySelector("kind");
	const printed = kindEl?.getAttribute("text")?.trim();
	if (printed) return printed;
	const step = text(el, "root > root-step");
	if (!step) return null;
	const alter = Number.parseInt(text(el, "root > root-alter") ?? "0", 10) || 0;
	const accidental = alter > 0 ? "♯" : alter < 0 ? "♭" : "";
	const kind = kindEl?.textContent?.trim() ?? "major";
	const suffix = HARMONY_SUFFIX[kind] ?? "";
	let symbol = `${step}${accidental}${suffix}`;
	const bassStep = text(el, "bass > bass-step");
	if (bassStep) {
		const bassAlter =
			Number.parseInt(text(el, "bass > bass-alter") ?? "0", 10) || 0;
		symbol += `/${bassStep}${bassAlter > 0 ? "♯" : bassAlter < 0 ? "♭" : ""}`;
	}
	return symbol;
}

/**
 * A chord symbol as MusicXML `<harmony>`.
 *
 * The symbol is stored at concert pitch and exported in the part's written
 * pitch, the same as its notes. An unknown quality still exports its spelling
 * as text, so another program shows what the person wrote rather than dropping
 * the chord entirely.
 */
function harmonyXml(
	chord: string,
	writtenTranspose: number,
	writtenKey: number,
): string {
	const shown = transposeChord(chord, writtenTranspose, writtenKey);
	const parsed = parseChord(shown);
	if (!parsed) return "";
	const rootName = pitchClassName(parsed.root, writtenKey);
	const step = rootName[0];
	const alter = rootName[1] === "♯" ? 1 : rootName[1] === "♭" ? -1 : 0;
	const kind = HARMONY_KINDS[parsed.suffix] ?? "other";
	const root =
		`<root><root-step>${step}</root-step>` +
		(alter !== 0 ? `<root-alter>${alter}</root-alter>` : "") +
		"</root>";
	let bass = "";
	if (parsed.bass !== undefined) {
		const bassName = pitchClassName(parsed.bass, writtenKey);
		const bassAlter = bassName[1] === "♯" ? 1 : bassName[1] === "♭" ? -1 : 0;
		bass =
			`<bass><bass-step>${bassName[0]}</bass-step>` +
			(bassAlter !== 0 ? `<bass-alter>${bassAlter}</bass-alter>` : "") +
			"</bass>";
	}
	const kindXml =
		kind === "other"
			? `<kind text="${esc(shown)}">other</kind>`
			: `<kind text="${esc(shown)}">${kind}</kind>`;
	return `<harmony>${root}${kindXml}${bass}</harmony>`;
}

/** A grace note: struck ahead of the beat, so it carries no duration. */
function graceXml(
	note: NotePitch,
	isDrums: boolean,
	staff?: number,
	writtenTranspose = 0,
	voice?: number,
): string {
	const body = isDrums
		? unpitchedXml(note)
		: pitchXml(note.midi + writtenTranspose);
	const staffXml = staff === undefined ? "" : `<staff>${staff}</staff>`;
	const voiceXml = voice === undefined ? "" : `<voice>${voice}</voice>`;
	return `<note><grace slash="yes"/>${body}${voiceXml}<type>eighth</type>${staffXml}</note>`;
}

function clefXml(clef: Clef, number?: number): string {
	const attribute = number === undefined ? "" : ` number="${number}"`;
	const body =
		clef === "percussion"
			? "<sign>percussion</sign>"
			: clef === "bass"
				? "<sign>F</sign><line>4</line>"
				: clef === "alto"
					? "<sign>C</sign><line>3</line>"
					: clef === "tenor"
						? "<sign>C</sign><line>4</line>"
						: "<sign>G</sign><line>2</line>";
	return `<clef${attribute}>${body}</clef>`;
}

/**
 * Split a written offset into the pair MusicXML writes.
 *
 * MusicXML says sounding = written + chromatic + 12 * octaveChange, while the
 * model stores sounding -> written. A Bb clarinet's +2 is therefore
 * `<chromatic>-2</chromatic>`, and a guitar's +12 is an octave change of -1
 * with no chromatic shift.
 */
export function transposeXmlParts(writtenTranspose: number): {
	chromatic: number;
	octaveChange: number;
} {
	const octaveChange = -Math.floor(writtenTranspose / 12) || 0;
	const chromatic = -writtenTranspose - 12 * octaveChange || 0;
	return { chromatic, octaveChange };
}

/** Read a `<transpose>` element back as a sounding -> written offset. */
export function writtenTransposeFromXml(
	chromatic: number,
	octaveChange: number,
): number {
	return -(chromatic + 12 * octaveChange);
}

function transposeXml(writtenTranspose: number): string {
	const { chromatic, octaveChange } = transposeXmlParts(writtenTranspose);
	const chromaticXml =
		chromatic === 0 ? "" : `<chromatic>${chromatic}</chromatic>`;
	const octaveXml =
		octaveChange === 0 ? "" : `<octave-change>${octaveChange}</octave-change>`;
	return chromaticXml || octaveXml
		? `<transpose>${chromaticXml}${octaveXml}</transpose>`
		: "";
}

function tuningXml(midi: number): string {
	const [step, alter] = STEP_ALTER[((midi % 12) + 12) % 12];
	const octave = Math.floor(midi / 12) - 1;
	return (
		`<tuning-step>${step}</tuning-step>` +
		(alter ? `<tuning-alter>${alter}</tuning-alter>` : "") +
		`<tuning-octave>${octave}</tuning-octave>`
	);
}

/**
 * The fretboard a tab staff is drawn against.
 *
 * MusicXML counts staff lines from the bottom, and the model counts strings
 * from the highest, so the line numbers run downward: string 1 is the top line.
 */
function staffDetailsXml(tuning: number[], capo?: number): string {
	const lines = tuning
		.map(
			(midi, i) =>
				`<staff-tuning line="${tuning.length - i}">` +
				`${tuningXml(midi)}</staff-tuning>`,
		)
		.join("");
	const capoXml = capo === undefined ? "" : `<capo>${capo}</capo>`;
	return (
		`<staff-details><staff-lines>${tuning.length}</staff-lines>` +
		`${lines}${capoXml}</staff-details>`
	);
}

interface DrumInfo {
	/** The voices this part uses, in kit order, so ids are stable. */
	ordered: DrumDef[];
	idFor: Map<string, string>;
}

function drumInfo(part: Part, partNumber: number): DrumInfo {
	const idFor = new Map<string, string>();
	if (getInstrument(part.instrumentId).playback !== "drums") {
		return { ordered: [], idFor };
	}
	const used = new Set<string>();
	for (const staff of part.staves) {
		for (const voice of staffVoices(staff)) {
			for (const event of voice) {
				const notes = [...event.notes, ...(event.graceNotes ?? [])];
				for (const note of notes) {
					const key = drumKeyOf(note);
					if (key) used.add(key);
				}
			}
		}
	}
	const ordered = DRUMS.filter((drum) => used.has(drum.key));
	ordered.forEach((drum, i) => idFor.set(drum.key, `P${partNumber}-I${i + 1}`));
	return { ordered, idFor };
}

function hasLyric(event: ScoreEvent, verse: number): boolean {
	return (event.lyrics ?? []).some((lyric) => (lyric.verse ?? 1) === verse);
}

/**
 * One syllable's markup.
 *
 * The syllabic value is a best effort: MusicXML carries the word positions
 * that the model does not, so they are inferred from whether the neighbouring
 * events on the same staff are sung. A melisma is written as an extender.
 */
function lyricsXml(event: ScoreEvent, staffEvents: ScoreEvent[]): string {
	if (!event.lyrics || event.lyrics.length === 0) return "";
	const index = staffEvents.indexOf(event);
	const before = index < 0 ? [] : staffEvents.slice(0, index);
	const after = index < 0 ? [] : staffEvents.slice(index + 1);
	return event.lyrics
		.map((lyric) => {
			const verse = lyric.verse ?? 1;
			const prev = before.some((other) => hasLyric(other, verse));
			const next = after.some((other) => hasLyric(other, verse));
			const syllabic =
				prev && next ? "middle" : prev ? "end" : next ? "begin" : "single";
			const extend = lyric.melisma ? "<extend/>" : "";
			return (
				`<lyric number="${verse}"><syllabic>${syllabic}</syllabic>` +
				`<text>${esc(lyric.text)}</text>${extend}</lyric>`
			);
		})
		.join("");
}

/** Rests that fill a staff's measure out to the bar length, longest first. */
const REST_VALUES: { duration: Duration; dotted: boolean; ticks: number }[] =
	[];
for (const duration of ["w", "h", "q", "8", "16", "32"] as Duration[]) {
	for (const dotted of [false, true]) {
		REST_VALUES.push({
			duration,
			dotted,
			ticks: DURATION_TICKS[duration] * (dotted ? 1.5 : 1),
		});
	}
}
REST_VALUES.sort((a, b) => b.ticks - a.ticks);

function paddedMeasure(events: ScoreEvent[], length: number): ScoreEvent[] {
	const padded = events.slice();
	const filled = events.reduce((sum, event) => sum + eventTicks(event), 0);
	let gap = length - filled;
	while (gap >= DURATION_TICKS["32"]) {
		const value = REST_VALUES.find((rest) => rest.ticks <= gap);
		if (!value) break;
		padded.push({
			id: newId(),
			duration: value.duration,
			dotted: value.dotted,
			rest: true,
			notes: [],
		});
		gap -= value.ticks;
	}
	return padded;
}

interface EndingRange {
	start: number;
	stop: number;
	number: number;
}

/** Pair an ending's start bar with the bar its bracket closes on. */
function endingRanges(score: Score): EndingRange[] {
	const marks = [...(score.marks ?? [])].sort((a, b) => a.measure - b.measure);
	const ranges: EndingRange[] = [];
	for (let i = 0; i < marks.length; i++) {
		const mark = marks[i];
		if (mark.endingStart === undefined) continue;
		const stop = mark.endingStop
			? mark.measure
			: (marks.slice(i + 1).find((candidate) => candidate.endingStop)
					?.measure ?? mark.measure);
		ranges.push({ start: mark.measure, stop, number: mark.endingStart });
	}
	return ranges;
}

function wordsDirection(words: string, italic = false): string {
	const style = italic ? ' font-style="italic"' : "";
	return (
		'<direction placement="above"><direction-type>' +
		`<words${style}>${esc(words)}</words>` +
		"</direction-type></direction>"
	);
}

function tempoDirection(tempo: number): string {
	return (
		'<direction placement="above"><direction-type>' +
		`<metronome><beat-unit>quarter</beat-unit><per-minute>${tempo}</per-minute></metronome>` +
		`</direction-type><sound tempo="${tempo}"/></direction>`
	);
}

/**
 * Jumps and labels on one bar, as MusicXML directions.
 *
 * The words are what a person reads; the `<sound>` attributes are what a
 * playback program follows. Both are written so the import and the playback
 * agree on the same instruction.
 */
function formDirections(mark: MeasureMark | undefined): string {
	if (!mark) return "";
	const parts: string[] = [];
	if (mark.segno) {
		parts.push(
			'<direction placement="above"><direction-type><segno/></direction-type></direction>',
		);
	}
	if (mark.coda) {
		parts.push(
			'<direction placement="above"><direction-type><coda/></direction-type></direction>',
		);
	}
	if (mark.toCoda) {
		parts.push(
			'<direction placement="above"><direction-type><words>To Coda</words></direction-type><sound tocoda="yes"/></direction>',
		);
	}
	if (mark.fine) {
		parts.push(
			'<direction placement="above"><direction-type><words>Fine</words></direction-type><sound fine="yes"/></direction>',
		);
	}
	if (mark.dcAlFine) {
		parts.push(
			'<direction placement="above"><direction-type><words>D.C. al Fine</words></direction-type><sound dacapo="yes"/></direction>',
		);
	}
	if (mark.dsAlCoda) {
		parts.push(
			'<direction placement="above"><direction-type><words>D.S. al Coda</words></direction-type><sound dalsegno="yes"/></direction>',
		);
	}
	if (mark.rehearsal) {
		parts.push(
			'<direction placement="above"><direction-type>' +
				`<rehearsal>${esc(mark.rehearsal)}</rehearsal>` +
				"</direction-type></direction>",
		);
	}
	if (mark.section) parts.push(wordsDirection(mark.section, true));
	if (mark.text) parts.push(wordsDirection(mark.text));
	// The opening tempo is written with the attributes, so a mark on bar 0
	// would otherwise appear twice.
	if (mark.tempo !== undefined && mark.measure > 0) {
		parts.push(tempoDirection(mark.tempo));
	}
	return parts.join("");
}

export function exportMusicXml(score: Score): string {
	const drumInfos = score.parts.map((part, i) => drumInfo(part, i + 1));
	const lines: string[] = [
		'<?xml version="1.0" encoding="UTF-8"?>',
		'<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">',
		'<score-partwise version="4.0">',
		`<work><work-title>${esc(score.title)}</work-title></work>`,
		"<identification>" +
			`<creator type="composer">${esc(score.composer)}</creator>` +
			"<encoding><software>WebScore</software></encoding>" +
			"</identification>",
		"<part-list>",
	];
	score.parts.forEach((part, i) => {
		const info = drumInfos[i];
		lines.push(
			`<score-part id="P${i + 1}"><part-name>${esc(part.name)}</part-name>`,
		);
		for (const drum of info.ordered) {
			const id = info.idFor.get(drum.key) ?? "";
			lines.push(
				`<score-instrument id="${id}">` +
					`<instrument-name>${esc(drum.name)}</instrument-name>` +
					"</score-instrument>",
			);
		}
		for (const drum of info.ordered) {
			const id = info.idFor.get(drum.key) ?? "";
			lines.push(
				`<midi-instrument id="${id}">` +
					`<midi-unpitched>${drum.gmMidi + 1}</midi-unpitched>` +
					"</midi-instrument>",
			);
		}
		lines.push("</score-part>");
	});
	lines.push("</part-list>");

	const marksByMeasure = new Map<number, MeasureMark>();
	for (const mark of score.marks ?? []) marksByMeasure.set(mark.measure, mark);
	const endingStartAt = new Map<number, number>();
	const endingStopAt = new Map<number, number>();
	for (const range of endingRanges(score)) {
		endingStartAt.set(range.start, range.number);
		endingStopAt.set(range.stop, range.number);
	}
	score.parts.forEach((part, i) => {
		const instr = getInstrument(part.instrumentId);
		const isDrums = instr.playback === "drums";
		const info = drumInfos[i];
		const staves: Staff[] =
			part.staves.length > 0
				? part.staves
				: [{ id: newId(), clef: "treble", events: [] }];
		const multi = staves.length > 1;
		const staffVoicesList = staves.map((staff) => staffVoices(staff));
		const sliced = staffVoicesList.map((voices) =>
			voices.map((events) =>
				sliceMeasures(events, score.timeSig, score.pickup),
			),
		);
		const measureCount = Math.max(
			1,
			...sliced.flatMap((voices) => voices.map((measures) => measures.length)),
		);
		const tuning = tuningFor(part);
		// MusicXML always carries written pitch, whatever the screen is
		// showing, so the file opens in another program the way its player reads
		// it. Drums have no transposition.
		const writtenTranspose = isDrums ? 0 : writtenTransposeFor(part);
		const writtenKey = writtenKeyFifths(score.keyFifths, writtenTranspose);
		const keyFifths = writtenKeyFifths(score.keyFifths, writtenTranspose);
		// Ties carry across barlines, so each staff and voice remembers which
		// pitches the previous event left hanging into this measure. A tie never
		// reaches from one voice into another.
		const tieCarry = sliced.map((voices) =>
			voices.map(() => new Set<number>()),
		);
		lines.push(`<part id="P${i + 1}">`);
		for (let m = 0; m < measureCount; m++) {
			const mark = marksByMeasure.get(m);
			const measureNumber = score.pickup ? m : m + 1;
			const implicit = m === 0 && score.pickup ? ' implicit="yes"' : "";
			const measureTicksHere = measureLength(score, m);
			lines.push(`<measure number="${measureNumber}"${implicit}>`);
			if (m === 0) {
				const clefs = staves
					.map((staff, s) => clefXml(staff.clef, multi ? s + 1 : undefined))
					.join("");
				const stavesXml = multi ? `<staves>${staves.length}</staves>` : "";
				const details = tuning ? staffDetailsXml(tuning, part.capo) : "";
				lines.push(
					"<attributes>" +
						`<divisions>${PPQ}</divisions>` +
						`<key><fifths>${keyFifths}</fifths></key>` +
						`<time><beats>${score.timeSig.beats}</beats>` +
						`<beat-type>${score.timeSig.beatValue}</beat-type></time>` +
						stavesXml +
						clefs +
						details +
						transposeXml(writtenTranspose) +
						"</attributes>",
				);
				const openingTempo = mark?.tempo ?? score.tempo;
				lines.push(tempoDirection(openingTempo));
			}

			const leftBarline: string[] = [];
			const endingStart = endingStartAt.get(m);
			if (endingStart !== undefined) {
				leftBarline.push(`<ending number="${endingStart}" type="start"/>`);
			}
			if (mark?.repeatStart) {
				leftBarline.push('<repeat direction="forward"/>');
			}
			if (leftBarline.length > 0) {
				lines.push(
					`<barline location="left">${leftBarline.join("")}</barline>`,
				);
			}
			const directions = formDirections(mark);
			if (directions) lines.push(directions);

			// Voice 1 of staff 1 leads; every other lane rewinds the measure
			// first. That is the shape MusicXML uses for simultaneous voices on
			// one staff as well as for a grand staff.
			let lane = 0;
			staves.forEach((_staff, s) => {
				staffVoicesList[s].forEach((voiceEvents, v) => {
					if (lane > 0) {
						lines.push(
							`<backup><duration>${measureTicksHere}</duration></backup>`,
						);
					}
					lane++;
					const events = paddedMeasure(
						sliced[s]?.[v]?.[m] ?? [],
						measureTicksHere,
					);
					const staffNumber = multi ? s + 1 : undefined;
					const voiceNumber = v + 1;
					const incomingTies = tieCarry[s][v];
					for (const event of events) {
						const lyricXml =
							!event.rest && event.lyrics ? lyricsXml(event, voiceEvents) : "";
						if (event.chord) {
							lines.push(harmonyXml(event.chord, writtenTranspose, writtenKey));
						}
						if (!event.rest && event.notes.length > 0 && event.dynamic) {
							lines.push(dynamicsXml(event.dynamic));
						}
						for (const grace of event.graceNotes ?? []) {
							lines.push(
								graceXml(
									grace,
									isDrums,
									staffNumber,
									writtenTranspose,
									voiceNumber,
								),
							);
						}
						if (event.rest || event.notes.length === 0) {
							lines.push(
								noteXml(event, null, false, {
									isDrums,
									staff: staffNumber,
									voice: voiceNumber,
								}),
							);
						} else {
							event.notes.forEach((note, n) => {
								const key = isDrums ? drumKeyOf(note) : undefined;
								const instrumentId = key ? info.idFor.get(key) : undefined;
								lines.push(
									noteXml(event, note, n > 0, {
										isDrums,
										staff: staffNumber,
										voice: voiceNumber,
										instrumentId,
										writtenTranspose,
										tieStart: event.tieToNext === true,
										tieStop: incomingTies.has(note.midi),
										slurStart: n === 0 && event.slurStart === true,
										slurEnd: n === 0 && event.slurEnd === true,
										articulations: n === 0 ? event.articulations : undefined,
										lyricXml: n === 0 ? lyricXml : "",
									}),
								);
							});
						}
						incomingTies.clear();
						if (!event.rest && event.tieToNext) {
							for (const note of event.notes) incomingTies.add(note.midi);
						}
					}
				});
			});
			const rightBarline: string[] = [];
			const endingStop = endingStopAt.get(m);
			if (endingStop !== undefined) {
				rightBarline.push(`<ending number="${endingStop}" type="stop"/>`);
			}
			if (mark?.repeatEnd !== undefined) {
				rightBarline.push(
					`<repeat direction="backward" times="${mark.repeatEnd}"/>`,
				);
			}
			if (rightBarline.length > 0) {
				lines.push(
					`<barline location="right">${rightBarline.join("")}</barline>`,
				);
			}
			lines.push("</measure>");
		}
		lines.push("</part>");
	});
	lines.push("</score-partwise>");
	return lines.join("\n");
}

// ---------------------------------------------------------------------------
// Import
// ---------------------------------------------------------------------------

/** Map a tick length to the closest duration + dot, triplet lengths included. */
function ticksToDuration(ticks: number): {
	duration: Duration;
	dotted: boolean;
	triplet: boolean;
} {
	let best: { duration: Duration; dotted: boolean; triplet: boolean } = {
		duration: "q",
		dotted: false,
		triplet: false,
	};
	let bestDiff = Number.POSITIVE_INFINITY;
	for (const [dur, base] of Object.entries(DURATION_TICKS) as [
		Duration,
		number,
	][]) {
		for (const dotted of [false, true]) {
			for (const triplet of [false, true]) {
				const value = base * (dotted ? 1.5 : 1) * (triplet ? 2 / 3 : 1);
				const diff = Math.abs(value - ticks);
				// Strictly closer, so on a tie the straight reading wins.
				if (diff < bestDiff) {
					bestDiff = diff;
					best = { duration: dur, dotted, triplet };
				}
			}
		}
	}
	return best;
}

const STEP_SEMITONE: Record<string, number> = {
	C: 0,
	D: 2,
	E: 4,
	F: 5,
	G: 7,
	A: 9,
	B: 11,
};

export function guessInstrument(
	partName: string,
	hasUnpitched: boolean,
): string {
	const name = partName.toLowerCase();
	if (hasUnpitched || /drum|percussion|kit/.test(name)) return "drums";
	if (/5[-\s]?string/.test(name)) return "bass5";
	if (/double[-\s]?bass|contrabass|string bass/.test(name)) return "doublebass";
	if (/bass clarinet/.test(name)) return "clarinet";
	if (/bassoon|oboe/.test(name)) return "flute";
	if (/viola/.test(name)) return "viola";
	if (/cello|violoncello/.test(name)) return "cello";
	if (/bass/.test(name)) return "bass";
	if (/ukulele|uke/.test(name)) return "ukulele";
	if (/voice|vocal|choir|singer/.test(name)) return "voice";
	if (/guitar/.test(name)) return "guitar";
	if (/violin|fiddle/.test(name)) return "violin";
	if (/alto[-\s]?sax/.test(name)) return "altsax";
	if (/tenor[-\s]?sax/.test(name)) return "tenorsax";
	if (/sax/.test(name)) return "altsax";
	if (/clarinet/.test(name)) return "clarinet";
	if (/horn/.test(name)) return "horn";
	if (/trumpet|cornet/.test(name)) return "trumpet";
	if (/marimba/.test(name)) return "marimba";
	if (/organ/.test(name)) return "organ";
	if (/synth/.test(name)) return "synth";
	if (/flute|recorder|oboe|bassoon|wind/.test(name)) return "flute";
	if (/piano|keys|keyboard/.test(name)) return "piano";
	return "piano";
}

function text(el: Element | null | undefined, selector: string): string | null {
	const child = el?.querySelector(selector);
	return child?.textContent?.trim() ?? null;
}

/**
 * The clef a file names, best effort.
 *
 * A C clef says which line middle C sits on: line 3 is the alto clef (viola)
 * and line 4 the tenor clef (cello, bassoon, trombone). Files that leave the
 * line out are read as alto, the more common of the two.
 */
export function clefFromSign(sign: string, line?: number): Clef {
	if (sign === "F") return "bass";
	if (sign === "percussion") return "percussion";
	if (sign === "C") return line === 4 ? "tenor" : "alto";
	return "treble";
}

function readLyrics(el: Element): Lyric[] | undefined {
	const lyrics: Lyric[] = [];
	for (const lyricEl of el.querySelectorAll("lyric")) {
		const value = text(lyricEl, "text");
		if (!value) continue;
		const number = lyricEl.getAttribute("number");
		const verse = Math.max(1, Number.parseInt(number ?? "1", 10) || 1);
		const lyric: Lyric = { text: value, verse };
		if (lyricEl.querySelector("extend")) lyric.melisma = true;
		lyrics.push(lyric);
	}
	return lyrics.length > 0 ? lyrics : undefined;
}

/** The articulations a note element carries, in model order. */
function readArticulations(el: Element): Articulation[] {
	const found = new Set<Articulation>();
	for (const child of el.querySelectorAll("articulations > *")) {
		const tag = child.tagName;
		if (tag === "staccato") found.add("staccato");
		else if (tag === "accent") found.add("accent");
		else if (tag === "tenuto") found.add("tenuto");
		else if (tag === "strong-accent" || tag === "marcato") found.add("marcato");
	}
	return (Object.keys(ARTICULATION_TAGS) as Articulation[]).filter((value) =>
		found.has(value),
	);
}

/** A tie start or stop, from either the sounding `<tie>` or the `<tied>` mark. */
function hasTie(el: Element, type: "start" | "stop"): boolean {
	return (
		el.querySelector(`tie[type="${type}"]`) !== null ||
		el.querySelector(`tied[type="${type}"]`) !== null
	);
}

/** The dynamic a direction marks, if it marks one the model understands. */
function readDynamic(el: Element): Dynamic | undefined {
	const element = el.querySelector("dynamics > *");
	const name = element?.tagName;
	return DYNAMIC_NAMES.find((value) => value === name);
}

/** Merge one fact into the score-wide mark for a bar. */
function mergeMark(
	score: Score,
	measure: number,
	patch: Partial<MeasureMark>,
): void {
	if (!score.marks) score.marks = [];
	let mark = score.marks.find((candidate) => candidate.measure === measure);
	if (!mark) {
		mark = { measure };
		score.marks.push(mark);
	}
	const target = mark as unknown as Record<string, unknown>;
	for (const [key, value] of Object.entries(patch)) {
		if (value === undefined) delete target[key];
		else target[key] = value;
	}
}

/** The jump words a file writes, mapped back onto the model's flags. */
function readJumpWords(score: Score, measure: number, words: string): boolean {
	const textValue = words.trim();
	const phrase = textValue
		.toLowerCase()
		.replace(/[.\s]+/g, " ")
		.trim();
	if (/^to coda\b/.test(phrase)) {
		mergeMark(score, measure, { toCoda: true });
		return true;
	}
	if (phrase === "fine") {
		mergeMark(score, measure, { fine: true });
		return true;
	}
	if (/^d ?c al fine\b/.test(phrase) || phrase === "da capo al fine") {
		mergeMark(score, measure, { dcAlFine: true });
		return true;
	}
	if (/^d ?s al coda\b/.test(phrase) || phrase === "dal segno al coda") {
		mergeMark(score, measure, { dsAlCoda: true });
		return true;
	}
	return false;
}

/**
 * A staff number from a file, bounded before it can size an allocation.
 *
 * The model draws one lane per staff, so a document that names 10^20 staves
 * would otherwise allocate until the tab runs out of memory. Values are read
 * from text the file controls, so the rejection happens here rather than at the
 * loop that trusts this number.
 */
export const MAX_IMPORT_STAVES = 16;

export function importedStaffNumber(value: string | null | undefined): number {
	const number = Number.parseInt(value ?? "1", 10);
	if (!Number.isFinite(number) || number < 1) return 1;
	if (number > MAX_IMPORT_STAVES) {
		throw new Error(
			`This file names ${number} staves; WebScore imports at most ${MAX_IMPORT_STAVES}.`,
		);
	}
	return number;
}

export function importMusicXml(xml: string): Score {
	const doc = new DOMParser().parseFromString(xml, "application/xml");
	if (doc.querySelector("parsererror")) {
		throw new Error("Not a valid XML file.");
	}
	const root = doc.querySelector("score-partwise");
	if (!root) {
		throw new Error(
			"Only score-partwise MusicXML is supported (this looks like score-timewise or another format).",
		);
	}

	const score: Score = {
		title: text(root, "work > work-title") ?? "Imported Score",
		composer: text(root, 'identification creator[type="composer"]') ?? "",
		tempo: 120,
		timeSig: { beats: 4, beatValue: 4 },
		keyFifths: 0,
		parts: [],
	};

	const partNames = new Map<string, string>();
	/** Part-list `midi-instrument` ids and the GM number each unpitched voice is. */
	const drumMidi = new Map<string, Map<string, number>>();
	for (const sp of root.querySelectorAll("part-list > score-part")) {
		const id = sp.getAttribute("id") ?? "";
		partNames.set(id, text(sp, "part-name") ?? "Part");
		const byInstrument = new Map<string, number>();
		for (const mi of sp.querySelectorAll("midi-instrument")) {
			const instrumentId = mi.getAttribute("id");
			const unpitched = text(mi, "midi-unpitched");
			if (instrumentId && unpitched) {
				const midi = Number.parseInt(unpitched, 10) - 1;
				if (midi >= 0 && midi <= 127) byInstrument.set(instrumentId, midi);
			}
		}
		drumMidi.set(id, byInstrument);
	}

	/** A file marks a pickup measure implicit; it is read after the parts exist. */
	let implicitPickup = false;
	let implicitPickupTicks = 0;

	root.querySelectorAll(":scope > part").forEach((partEl, partIdx) => {
		const partId = partEl.getAttribute("id") ?? `P${partIdx + 1}`;
		const name = partNames.get(partId) ?? `Part ${partIdx + 1}`;
		const instruments = drumMidi.get(partId) ?? new Map<string, number>();
		let divisions = PPQ;
		let hasUnpitched = false;
		let declaredStaves = 1;
		let measureIndex = 0;
		const clefs = new Map<number, Clef>();
		/** Events keyed by `${staff}:${voice}`, in encounter order. */
		const voiceEvents = new Map<string, ScoreEvent[]>();
		/** Voice numbers seen on each staff, first seen first. */
		const staffVoiceOrder = new Map<number, number[]>();
		const voiceKey = (staff: number, voice: number) => `${staff}:${voice}`;
		const eventsFor = (staff: number, voice: number): ScoreEvent[] => {
			const key = voiceKey(staff, voice);
			let events = voiceEvents.get(key);
			if (!events) {
				events = [];
				voiceEvents.set(key, events);
				const order = staffVoiceOrder.get(staff);
				if (order) {
					if (!order.includes(voice)) order.push(voice);
				} else {
					staffVoiceOrder.set(staff, [voice]);
				}
			}
			return events;
		};
		let tuning: number[] | undefined;
		let capo: number | undefined;
		/** Sounding -> written offset the file states, if it states one. */
		let declaredTranspose: number | undefined;
		/** The key the first part is written in, converted after its offset. */
		let declaredKeyFifths: number | undefined;
		/** Tie starts waiting for their stop, keyed by staff and pitch. */
		const pendingTies = new Map<string, ScoreEvent>();

		for (const measure of partEl.querySelectorAll(":scope > measure")) {
			// A chord attaches within its own measure, staff and voice, so each
			// lane remembers where its current measure began.
			const starts = new Map<string, number>();
			for (const [key, events] of voiceEvents) {
				starts.set(key, events.length);
			}
			/** A dynamic direction applies to the next note on the same lane. */
			const pendingDynamics = new Map<string, Dynamic>();
			/** A harmony element applies to the next event in the measure. */
			let pendingHarmony: string | null = null;
			/** Written length of each lane in this measure, for a pickup. */
			const measureLaneTicks = new Map<string, number>();
			const isImplicitFirst =
				measureIndex === 0 && measure.getAttribute("implicit") === "yes";
			for (const el of measure.children) {
				if (el.tagName === "attributes") {
					const div = text(el, "divisions");
					if (div) divisions = Number.parseInt(div, 10) || divisions;
					const beats = text(el, "time > beats");
					const beatType = text(el, "time > beat-type");
					if (beats && beatType && partIdx === 0) {
						score.timeSig = {
							beats: Number.parseInt(beats, 10) || 4,
							beatValue: Number.parseInt(beatType, 10) || 4,
						};
					}
					const fifths = text(el, "key > fifths");
					if (fifths && partIdx === 0) {
						declaredKeyFifths = Number.parseInt(fifths, 10) || 0;
					}
					const staves = text(el, "staves");
					if (staves) {
						declaredStaves = Math.max(
							declaredStaves,
							importedStaffNumber(staves),
						);
					}
					for (const clef of el.querySelectorAll("clef")) {
						const number = importedStaffNumber(clef.getAttribute("number"));
						const line = Number.parseInt(text(clef, "line") ?? "", 10);
						clefs.set(
							number,
							clefFromSign(
								text(clef, "sign") ?? "G",
								Number.isFinite(line) ? line : undefined,
							),
						);
					}
					// The first transpose declaration governs the part. A score that
					// changes transposition mid-piece is beyond what the model keeps.
					const transpose = el.querySelector("transpose");
					if (transpose && declaredTranspose === undefined) {
						const chromatic =
							Number.parseInt(text(transpose, "chromatic") ?? "0", 10) || 0;
						const octaveChange =
							Number.parseInt(text(transpose, "octave-change") ?? "0", 10) || 0;
						declaredTranspose = writtenTransposeFromXml(
							chromatic,
							octaveChange,
						);
					}
					for (const details of el.querySelectorAll("staff-details")) {
						const strings: { line: number; midi: number }[] = [];
						for (const string of details.querySelectorAll("staff-tuning")) {
							const step = text(string, "tuning-step") ?? "E";
							const semitone = STEP_SEMITONE[step.toUpperCase()];
							if (semitone === undefined) continue;
							const alter =
								Number.parseInt(text(string, "tuning-alter") ?? "0", 10) || 0;
							const octave =
								Number.parseInt(text(string, "tuning-octave") ?? "0", 10) || 0;
							const line =
								Number.parseInt(string.getAttribute("line") ?? "0", 10) ||
								strings.length + 1;
							strings.push({
								line,
								midi: (octave + 1) * 12 + semitone + alter,
							});
						}
						if (strings.length > 0) {
							// Line 1 is the bottom (lowest) string; the model lists the
							// highest string first.
							strings.sort((a, b) => a.line - b.line);
							tuning = strings.map((string) => string.midi).reverse();
						}
						const capoText = text(details, "capo");
						if (capoText !== null) {
							const value = Number.parseInt(capoText, 10);
							if (Number.isFinite(value) && value >= 0) capo = value;
						}
					}
				} else if (el.tagName === "harmony") {
					pendingHarmony = readHarmony(el);
				} else if (el.tagName === "barline") {
					const location = el.getAttribute("location");
					const repeat = el.querySelector("repeat");
					if (repeat) {
						const direction = repeat.getAttribute("direction");
						if (
							direction === "forward" &&
							(location === "left" || location === null)
						) {
							mergeMark(score, measureIndex, { repeatStart: true });
						} else if (
							direction === "backward" &&
							(location === "right" || location === null)
						) {
							const times =
								Number.parseInt(repeat.getAttribute("times") ?? "2", 10) || 2;
							mergeMark(score, measureIndex, {
								repeatEnd: Math.max(2, Math.min(16, times)),
							});
						}
					}
					for (const ending of el.querySelectorAll("ending")) {
						const type = ending.getAttribute("type");
						const number =
							Number.parseInt(ending.getAttribute("number") ?? "1", 10) || 1;
						if (type === "start") {
							mergeMark(score, measureIndex, { endingStart: number });
						} else if (type === "stop") {
							const started = (score.marks ?? []).some(
								(mark) =>
									mark.endingStart === number && mark.measure <= measureIndex,
							);
							mergeMark(
								score,
								measureIndex,
								started
									? { endingStop: true }
									: { endingStart: number, endingStop: true },
							);
						}
					}
				} else if (el.tagName === "direction" || el.tagName === "sound") {
					const sound = el.tagName === "sound" ? el : el.querySelector("sound");
					const tempo = sound?.getAttribute("tempo");
					if (tempo) {
						const nextTempo = Math.round(Number.parseFloat(tempo));
						if (Number.isFinite(nextTempo) && nextTempo > 0) {
							if (measureIndex === 0) {
								score.tempo = nextTempo;
							} else {
								mergeMark(score, measureIndex, {
									tempo: Math.max(20, Math.min(400, nextTempo)),
								});
							}
						}
					}
					const metronomeTempo = text(el, "metronome > per-minute");
					if (metronomeTempo) {
						const value = Math.round(Number.parseFloat(metronomeTempo));
						if (Number.isFinite(value) && value > 0) {
							if (measureIndex === 0) {
								score.tempo = value;
							} else {
								mergeMark(score, measureIndex, {
									tempo: Math.max(20, Math.min(400, value)),
								});
							}
						}
					}
					if (sound) {
						if (sound.getAttribute("dalsegno") !== null) {
							mergeMark(score, measureIndex, { dsAlCoda: true });
						}
						if (sound.getAttribute("dacapo") !== null) {
							mergeMark(score, measureIndex, { dcAlFine: true });
						}
						if (sound.getAttribute("tocoda") !== null) {
							mergeMark(score, measureIndex, { toCoda: true });
						}
						if (sound.getAttribute("fine") !== null) {
							mergeMark(score, measureIndex, { fine: true });
						}
					}
					if (el.tagName === "direction") {
						if (el.querySelector("segno")) {
							mergeMark(score, measureIndex, { segno: true });
						}
						if (el.querySelector("coda")) {
							mergeMark(score, measureIndex, { coda: true });
						}
						const rehearsal = text(el, "rehearsal");
						if (rehearsal) {
							mergeMark(score, measureIndex, { rehearsal });
						}
						for (const wordsEl of el.querySelectorAll("words")) {
							const value = wordsEl.textContent?.trim();
							if (!value) continue;
							if (readJumpWords(score, measureIndex, value)) continue;
							// Our export marks a section italic and free text plain,
							// which is the only distinction the format carries.
							if (wordsEl.getAttribute("font-style") === "italic") {
								mergeMark(score, measureIndex, { section: value });
							} else {
								mergeMark(score, measureIndex, { text: value });
							}
						}
					}
					const dynamic = readDynamic(el);
					if (dynamic) {
						const staffNumber = importedStaffNumber(text(el, "staff"));
						const voiceText = text(el, "voice");
						const voiceNumber = voiceText
							? Number.parseInt(voiceText, 10) || 1
							: null;
						pendingDynamics.set(
							`${staffNumber}:${voiceNumber ?? "any"}`,
							dynamic,
						);
					}
				} else if (el.tagName === "note") {
					if (el.querySelector("grace") || el.querySelector("cue")) continue;
					const durText = text(el, "duration");
					if (!durText) continue;
					const ticks = (Number.parseInt(durText, 10) / divisions) * PPQ;
					const isChord = el.querySelector("chord") !== null;
					const isRest = el.querySelector("rest") !== null;
					const staffNumber = importedStaffNumber(text(el, "staff"));
					const voiceNumber =
						Number.parseInt(text(el, "voice") ?? "1", 10) || 1;
					const laneKey = voiceKey(staffNumber, voiceNumber);
					if (!isChord) {
						measureLaneTicks.set(
							laneKey,
							(measureLaneTicks.get(laneKey) ?? 0) + ticks,
						);
					}
					const events = eventsFor(staffNumber, voiceNumber);
					const measureStart = starts.get(laneKey) ?? 0;

					let note: NotePitch | null = null;
					const pitch = el.querySelector("pitch");
					const unpitched = el.querySelector("unpitched");
					if (pitch) {
						const step = text(pitch, "step") ?? "C";
						const alter = Number.parseInt(text(pitch, "alter") ?? "0", 10);
						const octave = Number.parseInt(text(pitch, "octave") ?? "4", 10);
						const midi = (octave + 1) * 12 + STEP_SEMITONE[step] + alter;
						note = { midi };
						const str = text(el, "technical > string");
						const fret = text(el, "technical > fret");
						if (str && fret) {
							note.string = Number.parseInt(str, 10);
							note.fret = Number.parseInt(fret, 10);
						}
					} else if (unpitched) {
						hasUnpitched = true;
						// The part-list says which GM voice each instrument id is,
						// which is how sixteen drum voices survive the trip.
						const instrumentId = el
							.querySelector("instrument")
							?.getAttribute("id");
						let gm = instrumentId ? instruments.get(instrumentId) : undefined;
						if (gm === undefined) {
							const nu = text(el, "midi-unpitched");
							if (nu) {
								const value = Number.parseInt(nu, 10) - 1;
								if (value >= 0 && value <= 127) gm = value;
							}
						}
						if (gm === undefined) {
							// Rough drum mapping from staff position.
							const step = text(unpitched, "display-step") ?? "C";
							const octave = text(unpitched, "display-octave") ?? "5";
							const pos = `${step.toLowerCase()}/${octave}`;
							const map: Record<string, number> = {
								"f/4": 36,
								"c/5": 38,
								"g/5": 42,
								"e/5": 48,
								"d/5": 45,
								"a/4": 41,
								"a/5": 49,
								"f/5": 51,
							};
							gm = map[pos] ?? 38;
						}
						note = {
							midi: gm,
							drum: drumForDeviceNote(gm)?.key ?? "snare",
						};
					}

					const tieStart = hasTie(el, "start");
					const tieStop = hasTie(el, "stop");
					const slurStart = el.querySelector('slur[type="start"]') !== null;
					const slurEnd = el.querySelector('slur[type="end"]') !== null;
					const articulations = readArticulations(el);
					const dynamic = isChord
						? undefined
						: (pendingDynamics.get(`${staffNumber}:${voiceNumber}`) ??
							pendingDynamics.get(`${staffNumber}:any`));
					if (dynamic) {
						pendingDynamics.delete(`${staffNumber}:${voiceNumber}`);
						pendingDynamics.delete(`${staffNumber}:any`);
					}
					const tieKey = note
						? `${staffNumber}:${voiceNumber}:${note.midi}`
						: null;

					if (isChord && note && events.length > measureStart) {
						const target = events[events.length - 1];
						target.notes.push(note);
						if (tieStop && tieKey) {
							const origin = pendingTies.get(tieKey);
							if (origin) origin.tieToNext = true;
							pendingTies.delete(tieKey);
						}
						if (tieStart && tieKey) pendingTies.set(tieKey, target);
						if (slurStart) target.slurStart = true;
						if (slurEnd) target.slurEnd = true;
						if (articulations.length > 0) {
							const existing = target.articulations ?? [];
							target.articulations = [
								...existing,
								...articulations.filter((value) => !existing.includes(value)),
							];
						}
						if (dynamic && !target.dynamic) target.dynamic = dynamic;
						continue;
					}
					const { duration, dotted, triplet } = ticksToDuration(ticks);
					const event: ScoreEvent = {
						id: newId(),
						duration,
						dotted,
						rest: isRest || !note,
						notes: note && !isRest ? [note] : [],
						triplet: triplet || undefined,
					};
					if (tieStop && tieKey) {
						const origin = pendingTies.get(tieKey);
						if (origin) origin.tieToNext = true;
						pendingTies.delete(tieKey);
					}
					if (tieStart && tieKey) pendingTies.set(tieKey, event);
					if (isRest || !note) {
						// A rest breaks any tie that was waiting in this voice.
						const prefix = `${staffNumber}:${voiceNumber}:`;
						for (const key of pendingTies.keys()) {
							if (key.startsWith(prefix)) pendingTies.delete(key);
						}
					}
					if (slurStart) event.slurStart = true;
					if (slurEnd) event.slurEnd = true;
					if (articulations.length > 0) event.articulations = articulations;
					if (dynamic) event.dynamic = dynamic;
					const lyrics = readLyrics(el);
					if (lyrics) event.lyrics = lyrics;
					if (pendingHarmony) {
						event.chord = transposeChord(
							pendingHarmony,
							-(declaredTranspose ?? 0),
							score.keyFifths,
						);
						pendingHarmony = null;
					}
					events.push(event);
				}
			}
			if (isImplicitFirst) {
				implicitPickup = true;
				if (measureLaneTicks.size > 0) {
					implicitPickupTicks = Math.max(
						implicitPickupTicks,
						...measureLaneTicks.values(),
					);
				}
			}
			measureIndex += 1;
		}

		const instrumentId = guessInstrument(name, hasUnpitched);
		const instr = getInstrument(instrumentId);
		// A file that states a transposition wins, even when it disagrees with
		// the instrument the name points at: the pitches in it were written for
		// that reading. Without one, the registry offset is the best guess.
		const writtenOffset =
			declaredTranspose ??
			(instr.playback === "drums" ? 0 : instrumentWrittenTranspose(instr));
		// The file wrote part 0's key the way that player reads it; the score
		// keeps one concert key for every part.
		if (partIdx === 0 && declaredKeyFifths !== undefined) {
			score.keyFifths = declaredKeyFifths - writtenKeyFifths(0, writtenOffset);
		}
		let staffCount = declaredStaves;
		for (const key of voiceEvents.keys()) {
			staffCount = Math.max(staffCount, Number(key.split(":")[0]) || 1);
		}
		if (staffCount > MAX_IMPORT_STAVES) {
			throw new Error(
				`This file names ${staffCount} staves; WebScore imports at most ${MAX_IMPORT_STAVES}.`,
			);
		}
		const staves: Staff[] = [];
		for (let number = 1; number <= staffCount; number++) {
			const fallback =
				number === 1
					? (instr.clefs[0] ?? "treble")
					: number === 2
						? "bass"
						: "treble";
			const clef = clefs.get(number) ?? fallback;
			// The file's voice 1 is our voice 1; if it never wrote voice 1, the
			// first voice it did write becomes the staff's own timeline and the
			// rest stay additional voices.
			const order = staffVoiceOrder.get(number) ?? [];
			const primary = order.includes(1) ? 1 : (order[0] ?? 1);
			const staff: Staff = {
				id: newId(),
				clef,
				events: voiceEvents.get(voiceKey(number, primary)) ?? [],
			};
			const extras = order
				.filter((voice) => voice !== primary)
				.map((voice) => voiceEvents.get(voiceKey(number, voice)) ?? []);
			if (extras.length > 0) staff.voices = extras;
			staves.push(staff);
		}
		const part: Part = {
			id: newId(),
			instrumentId,
			name,
			staves,
		};
		if (instr.playback === "drums") {
			// A drum file sometimes names a treble clef; the staff is still
			// percussion, and the notator needs the percussion clef to read it.
			for (const staff of part.staves) staff.clef = "percussion";
		}
		if (tuning) part.tuning = tuning;
		if (capo !== undefined) part.capo = capo;

		// MusicXML carries written pitch; the model stores sounding pitch, so
		// the written offset comes back off on the way in. This is the octave a
		// guitar or double bass is written above what it sounds, plus any
		// chromatic transposition a wind or brass player reads.
		if (instr.playback !== "drums") {
			if (writtenOffset !== 0) {
				for (const staff of part.staves) {
					for (const voice of staffVoices(staff)) {
						for (const event of voice) {
							for (const note of event.notes) {
								note.midi = toSoundingMidi(note.midi, writtenOffset);
							}
						}
					}
				}
			}
			if (declaredTranspose !== undefined) {
				part.writtenTranspose = declaredTranspose;
			}
		}

		// Fill in tab positions for fretted instruments when missing.
		const strings = tuningFor(part);
		if (strings) {
			for (const staff of part.staves) {
				for (const voice of staffVoices(staff)) {
					for (const event of voice) {
						const used: number[] = [];
						for (const note of event.notes) {
							if (note.string === undefined) {
								const position = findStringFret(
									note.midi,
									strings,
									used,
									part.capo ?? 0,
								);
								if (position) {
									note.string = position.string;
									note.fret = position.fret;
								}
							}
							if (note.string !== undefined) used.push(note.string);
						}
					}
				}
			}
		}
		score.parts.push(part);
	});

	if (score.marks) score.marks.sort((a, b) => a.measure - b.measure);

	// An implicit first measure is the model's pickup. It is measured after the
	// parts exist, from the actual content of bar 0 rather than from its
	// nominal length, so a one-beat anacrusis comes back as one beat.
	if (implicitPickup && score.pickup === undefined) {
		const full = measureTicks(score.timeSig);
		if (implicitPickupTicks > 0 && implicitPickupTicks < full) {
			score.pickup = implicitPickupTicks;
		}
	}

	if (score.parts.length === 0) {
		throw new Error("No parts found in the MusicXML file.");
	}
	return score;
}
