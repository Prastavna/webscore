// Core score model. Time is measured in ticks at 480 PPQ (pulses per quarter).

export const PPQ = 480;

export type Duration = "w" | "h" | "q" | "8" | "16" | "32";

export const DURATION_TICKS: Record<Duration, number> = {
	w: 4 * PPQ,
	h: 2 * PPQ,
	q: PPQ,
	"8": PPQ / 2,
	"16": PPQ / 4,
	"32": PPQ / 8,
};

export const DURATIONS: { value: Duration; label: string; keyHint: string }[] =
	[
		{ value: "w", label: "𝅝", keyHint: "7" },
		{ value: "h", label: "𝅗𝅥", keyHint: "6" },
		{ value: "q", label: "𝅘𝅥", keyHint: "5" },
		{ value: "8", label: "𝅘𝅥𝅮", keyHint: "4" },
		{ value: "16", label: "𝅘𝅥𝅯", keyHint: "3" },
		{ value: "32", label: "𝅘𝅥𝅰", keyHint: "2" },
	];

/**
 * The clef a staff is written in.
 *
 * A part carries one or more staves, and each staff names its own clef rather
 * than inheriting it from the instrument. That is what lets a piano part hold a
 * treble staff and a bass staff at once, and what lets a part keep a staff an
 * older score gave it even after the instrument changed.
 */
export type Clef = "treble" | "bass" | "alto" | "tenor" | "percussion";

/** A written dynamic. The model stores the marking, not a fixed velocity. */
export type Dynamic = "ppp" | "pp" | "p" | "mp" | "mf" | "f" | "ff" | "fff";

/** Articulations that change how a note is played and how it is drawn. */
export type Articulation = "staccato" | "accent" | "tenuto" | "marcato";

export type DrumKey =
	| "kick"
	| "snare"
	| "crossstick"
	| "rimshot"
	| "hihat"
	| "openhat"
	| "tom1"
	| "tom2"
	| "floortom"
	| "crash"
	| "crash2"
	| "china"
	| "splash"
	| "ride"
	| "ride2"
	| "bell";

export interface NotePitch {
	/** Sounding MIDI note number. For drums this is the GM percussion key. */
	midi: number;
	/** Tab position (string number, 1 = highest) for fretted instruments. */
	string?: number;
	fret?: number;
	drum?: DrumKey;
}

/**
 * One syllable under one note.
 *
 * Lyrics are stored on the event that carries them rather than as a separate
 * line, so a note and the word sung on it cannot drift apart under an edit.
 * A melisma is a syllable that holds through the following notes; the renderer
 * draws an extender rather than repeating the word.
 */
export interface Lyric {
	text: string;
	/** 1-based verse line. Most songs use verse 1 only. */
	verse: number;
	/** This syllable is held through the notes that follow. */
	melisma?: boolean;
}

export interface ScoreEvent {
	id: string;
	duration: Duration;
	dotted: boolean;
	rest: boolean;
	/** Empty when rest. Multiple entries form a chord. */
	notes: NotePitch[];
	/**
	 * Two-thirds of the written length, so three eighths fill a beat. The
	 * renderer brackets consecutive triplet events that add up to whole beats.
	 */
	triplet?: boolean;
	/**
	 * Struck just before the beat and written small — a flam or drag. Graces
	 * take no time of their own; the event's duration is untouched.
	 */
	graceNotes?: NotePitch[];
	/** Tremolo slashes, for rolls: the strokes blur into one written note. */
	tremolo?: number;
	/** Syllables sung on this note, one per verse. */
	lyrics?: Lyric[];
	/** This note is held into the next event of the same pitch. */
	tieToNext?: boolean;
	/** A slur begins on this event. */
	slurStart?: boolean;
	/** The slur that began earlier ends on this event. */
	slurEnd?: boolean;
	/** Written dynamic, which also sets the playback velocity. */
	dynamic?: Dynamic;
	/** Articulations drawn on the note and applied to playback. */
	articulations?: Articulation[];
	/**
	 * Chord symbol above the staff, stored at concert pitch.
	 *
	 * Everything the model calls a pitch is sounding pitch; a chord is the same
	 * fact in letters. It is drawn transposed for a written-pitch part, the way
	 * the notes are, and the chart view reads this one field.
	 */
	chord?: string;
}

/**
 * One staff of a part: its own clef and its own rhythmic timeline.
 *
 * Staves are independent rather than two views of one stream. A piano's hands
 * can hold a whole note against four quarters, which a single flat event list
 * cannot express.
 */
export interface Staff {
	id: string;
	clef: Clef;
	/** Voice 1. Every staff has at least this one. */
	events: ScoreEvent[];
	/**
	 * Additional independent voices, each with its own timeline. Voice 2 is
	 * `voices[0]`; stem direction and rests keep them apart on the staff.
	 */
	voices?: ScoreEvent[][];
}

export interface Part {
	id: string;
	instrumentId: string;
	name: string;
	/**
	 * The sound kit this part is played with, from `core/kits.ts`. Absent on
	 * scores written before kits existed, and on parts left on the built-in
	 * synth — either way the player falls back rather than falling silent.
	 */
	kitId?: string;
	/** At least one staff. Most instruments have exactly one. */
	staves: Staff[];
	/**
	 * Sounding MIDI of each open string, string 1 (highest) first. Overrides
	 * the instrument's default tuning; absent means "as the instrument is
	 * tuned". Only fretted parts use it.
	 */
	tuning?: number[];
	/**
	 * Capo fret. A string sounds `tuning + capo`, and a written fret is counted
	 * from the capo. Changing it re-fingers existing notes to keep their pitch.
	 */
	capo?: number;
	/**
	 * Semitones added to a sounding pitch to get the written pitch. Absent means
	 * "use the instrument's own written offset". Set by MusicXML import when a
	 * part names a transposition the registry does not know.
	 */
	writtenTranspose?: number;
	/**
	 * Mixer level for this part, 0..1. Absent means full.
	 *
	 * The mix is a fact about how the piece is heard, not about how it is
	 * written: the renderer ignores it, and MusicXML does not carry it. It is
	 * saved with the score so a bandmate opening the same file hears the same
	 * balance.
	 */
	volume?: number;
	/** Silence this part in playback, MIDI export and WAV rendering. */
	mute?: boolean;
	/** Play only soloed parts; mute still wins on a part that is both. */
	solo?: boolean;
}

export interface TimeSignature {
	beats: number;
	beatValue: number; // 4 = quarter gets the beat, 8 = eighth
}

/**
 * A marking attached to one measure, keyed by a zero-based measure index.
 *
 * One array carries repeats, endings, jumps and text because they all travel
 * together through insert/delete and all export to the same MusicXML barline
 * and direction elements. Absent fields mean "nothing here".
 */
export interface MeasureMark {
	measure: number;
	/** A forward repeat barline at the start of this measure. */
	repeatStart?: boolean;
	/** A backward repeat barline at the end of this measure, played this many times. */
	repeatEnd?: number;
	/** The ending number that begins here (1 for a first ending). */
	endingStart?: number;
	/** The ending bracket closes at the end of this measure. */
	endingStop?: boolean;
	segno?: boolean;
	coda?: boolean;
	toCoda?: boolean;
	fine?: boolean;
	/** D.C. al Fine: return to the start, then stop at Fine. */
	dcAlFine?: boolean;
	/** D.S. al Coda: return to Segno, then jump to Coda at To Coda. */
	dsAlCoda?: boolean;
	/** Rehearsal letter or figure, drawn above the staff. */
	rehearsal?: string;
	/** Section label, drawn above the staff. */
	section?: string;
	/** Free text or a tempo direction. */
	text?: string;
	/** Tempo change at this measure, in quarter notes per minute. */
	tempo?: number;
}

/** Page setup for print and PDF. Values are CSS pixels at 96 dpi. */
export interface ScoreLayout {
	pageSize?: "letter" | "a4";
	landscape?: boolean;
	margin?: number;
	systemsPerPage?: number;
	titleBlock?: boolean;
	pageNumbers?: boolean;
}

export interface Score {
	title: string;
	composer: string;
	tempo: number; // quarter notes per minute
	timeSig: TimeSignature;
	keyFifths: number; // -7..7, 0 = C major
	parts: Part[];
	/** Length of an anacrusis (pickup) in ticks. Absent means a full first bar. */
	pickup?: number;
	/** Repeats, endings, jumps and text, keyed by measure. */
	marks?: MeasureMark[];
	/** Print/page settings, kept with the piece so a file prints the same way. */
	layout?: ScoreLayout;
	/** Master output level, 0..1. Absent means full. */
	masterVolume?: number;
}

let idCounter = 0;
export function newId(): string {
	idCounter += 1;
	return `e${Date.now().toString(36)}${idCounter}`;
}

export function newStaff(clef: Clef = "treble"): Staff {
	return { id: newId(), clef, events: [] };
}

export function eventTicks(e: ScoreEvent): number {
	let ticks = DURATION_TICKS[e.duration];
	if (e.dotted) ticks *= 1.5;
	// Three in the time of two, so each one is shorter than it is written.
	if (e.triplet) ticks = (ticks * 2) / 3;
	return ticks;
}

export function measureTicks(ts: TimeSignature): number {
	return ts.beats * ((PPQ * 4) / ts.beatValue);
}

/**
 * Slice a flat event list into measures (greedy: an event that straddles a
 * barline is kept in the measure it starts in).
 *
 * `firstMeasureTicks` makes the first bar shorter, for an anacrusis. The rest
 * use the time signature's own length.
 */
export function sliceMeasures(
	events: ScoreEvent[],
	ts: TimeSignature,
	firstMeasureTicks?: number,
): ScoreEvent[][] {
	const fullTicks = measureTicks(ts);
	let measureLength = firstMeasureTicks ?? fullTicks;
	const measures: ScoreEvent[][] = [];
	let current: ScoreEvent[] = [];
	let filled = 0;
	for (const e of events) {
		if (filled >= measureLength) {
			measures.push(current);
			current = [];
			filled = 0;
			measureLength = fullTicks;
		}
		current.push(e);
		filled += eventTicks(e);
	}
	if (current.length > 0) measures.push(current);
	return measures;
}

export function totalTicks(events: ScoreEvent[]): number {
	return events.reduce((sum, e) => sum + eventTicks(e), 0);
}

/** Start tick of each event, plus the total as the last element. */
export function eventStartTicks(events: ScoreEvent[]): number[] {
	const starts: number[] = [];
	let t = 0;
	for (const e of events) {
		starts.push(t);
		t += eventTicks(e);
	}
	starts.push(t);
	return starts;
}

/** All events in a part, every staff and voice, for counting and playback. */
export function partEvents(part: Part): ScoreEvent[] {
	return part.staves.flatMap((staff) => staffVoices(staff).flat());
}

/**
 * Every voice on a staff, voice 1 first.
 *
 * The first voice is the staff's own `events`; additional voices live in
 * `voices`. Most staves have exactly one, so callers that do not care about
 * voices can keep using `staff.events` and ignore this.
 */
export function staffVoices(staff: Staff): ScoreEvent[][] {
	return [staff.events, ...(staff.voices ?? [])];
}

/** The voice at `voiceIndex`, or an empty list for a voice that is not there. */
export function staffVoice(staff: Staff, voiceIndex: number): ScoreEvent[] {
	return staffVoices(staff)[voiceIndex] ?? [];
}
