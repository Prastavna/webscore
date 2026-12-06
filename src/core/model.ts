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
export type Clef = "treble" | "bass" | "percussion";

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
	events: ScoreEvent[];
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
}

export interface TimeSignature {
	beats: number;
	beatValue: number; // 4 = quarter gets the beat, 8 = eighth
}

export interface Score {
	title: string;
	composer: string;
	tempo: number; // quarter notes per minute
	timeSig: TimeSignature;
	keyFifths: number; // -7..7, 0 = C major
	parts: Part[];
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
 */
export function sliceMeasures(
	events: ScoreEvent[],
	ts: TimeSignature,
): ScoreEvent[][] {
	const mTicks = measureTicks(ts);
	const measures: ScoreEvent[][] = [];
	let current: ScoreEvent[] = [];
	let filled = 0;
	for (const e of events) {
		if (filled >= mTicks) {
			measures.push(current);
			current = [];
			filled = 0;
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

/** All events in a part, staff by staff, for counting and playback. */
export function partEvents(part: Part): ScoreEvent[] {
	return part.staves.flatMap((staff) => staff.events);
}
