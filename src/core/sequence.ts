// The sounding shape of a written staff.
//
// Playback and MIDI export both ask the same question — which notes start when,
// how long do they sound, and how hard are they struck — and they must answer
// it the same way. Keeping that reading here, apart from both destinations,
// means a tie cannot be merged in one and retriggered in the other.

import {
	type Dynamic,
	PPQ,
	type ScoreEvent,
	type Staff,
	eventTicks,
	staffVoices,
} from "./model";

/** Written dynamics, softest first. */
export const DYNAMICS: Dynamic[] = [
	"ppp",
	"pp",
	"p",
	"mp",
	"mf",
	"f",
	"ff",
	"fff",
];

/**
 * The velocity each written dynamic stands for.
 *
 * These are deliberately spread across the usable MIDI range rather than
 * linear: a listener hears "twice as loud" closer to a fixed step than to a
 * doubled number.
 */
export const DYNAMIC_VELOCITY: Record<Dynamic, number> = {
	ppp: 24,
	pp: 32,
	p: 48,
	mp: 64,
	mf: 80,
	f: 96,
	ff: 112,
	fff: 127,
};

/** A note with no dynamic written on it plays at the old default. */
const DEFAULT_VELOCITY = 80;

/** How much an articulation adds to the written dynamic's velocity. */
const ACCENT_BOOST = 20;
const MARCATO_BOOST = 30;

/** Grace notes lean into the beat and take a thirty-second of it. */
const GRACE_LEAD_TICKS = PPQ / 8;
const GRACE_TICKS = PPQ / 16;

/** A tremolo is heard as strokes at this spacing across the written note. */
const TREMOLO_STROKE_TICKS = PPQ / 8;

export interface TimedNote {
	midi: number;
	startTick: number;
	durTicks: number;
	velocity: number;
}

/** The velocity an event is played at: its dynamic plus its articulations. */
export function velocityFor(event: ScoreEvent): number {
	let velocity = event.dynamic
		? DYNAMIC_VELOCITY[event.dynamic]
		: DEFAULT_VELOCITY;
	const articulations = event.articulations ?? [];
	if (articulations.includes("accent")) velocity += ACCENT_BOOST;
	if (articulations.includes("marcato")) velocity += MARCATO_BOOST;
	return Math.max(1, Math.min(127, velocity));
}

/**
 * How long an event actually sounds.
 *
 * Staccato halves the written length; everything else, tenuto included, holds
 * for what is written. Ties override this on continuation notes, where the
 * written length is added to the attack rather than re-articulated.
 */
function soundingTicks(event: ScoreEvent): number {
	const ticks = eventTicks(event);
	return event.articulations?.includes("staccato") ? ticks / 2 : ticks;
}

/**
 * Read one voice's events as timed notes.
 *
 * Ties merge note by note: a continuation of the same pitch extends the note
 * that was already sounding instead of striking it again. A tie whose next
 * event has a different pitch is left unmerged for that pitch — the written
 * mark survives, but there is nothing to hold. Rests end any tie in progress.
 *
 * Grace notes are emitted just before their event, and a tremolo is emitted as
 * strokes across the event's span, because those are what is heard rather than
 * what is drawn.
 */
export function timedNotesForVoice(events: ScoreEvent[]): TimedNote[] {
	const notes: TimedNote[] = [];
	/** Notes already sounding that a written tie holds into the next event. */
	const held = new Map<number, TimedNote>();
	let tick = 0;

	for (let i = 0; i < events.length; i++) {
		const event = events[i];
		const ticks = eventTicks(event);

		if (event.rest) {
			// A rest has nothing to tie into, so an incoming tie simply ends.
			held.clear();
			tick += ticks;
			continue;
		}

		const next = events[i + 1];
		const continuesIntoNext = new Set(
			event.tieToNext && next && !next.rest
				? next.notes.map((note) => note.midi)
				: [],
		);
		const velocity = velocityFor(event);

		for (const grace of event.graceNotes ?? []) {
			notes.push({
				midi: grace.midi,
				startTick: Math.max(0, tick - GRACE_LEAD_TICKS),
				durTicks: GRACE_TICKS,
				velocity,
			});
		}

		if (event.tremolo) {
			// A roll is written as one note but heard as strokes.
			const strokes = Math.max(2, Math.round(ticks / TREMOLO_STROKE_TICKS));
			for (const note of event.notes) {
				for (let stroke = 0; stroke < strokes; stroke++) {
					notes.push({
						midi: note.midi,
						startTick: tick + stroke * TREMOLO_STROKE_TICKS,
						durTicks: TREMOLO_STROKE_TICKS,
						velocity,
					});
				}
			}
			// Tremolo strokes are their own attacks; they do not carry a tie.
			held.clear();
		} else {
			const duration = soundingTicks(event);
			for (const note of event.notes) {
				let entry: TimedNote;
				const continuing = held.get(note.midi);
				if (continuing) {
					held.delete(note.midi);
					// The continuation is not struck again, and it is held for
					// its full written value whatever articulation it carries.
					continuing.durTicks += ticks;
					entry = continuing;
				} else {
					entry = {
						midi: note.midi,
						startTick: tick,
						durTicks: duration,
						velocity,
					};
					notes.push(entry);
				}
				if (continuesIntoNext.has(note.midi)) held.set(note.midi, entry);
			}
		}

		tick += ticks;
	}

	// A stable sort keeps a grace note ahead of the beat it leans into.
	return notes.sort((a, b) => a.startTick - b.startTick);
}

/**
 * Read every voice of a staff as one sounding timeline.
 *
 * Voices are simultaneous, not successive: each starts at tick 0 and the
 * merged list is sorted by absolute start tick. Merging after the per-voice
 * reading keeps each voice's ties and articulations to its own events.
 */
export function timedNotesForStaff(staff: Staff): TimedNote[] {
	const notes = staffVoices(staff).flatMap((voice) =>
		timedNotesForVoice(voice),
	);
	// A stable sort keeps graces ahead of the beat and voices in declared order
	// when two notes start at the same tick.
	return notes.sort((a, b) => a.startTick - b.startTick);
}
