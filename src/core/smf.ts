// Standard MIDI Files, read and written.
//
// MusicXML already carries a score between notation programs. This carries it
// between the programs that play: a DAW, a sampler, a hardware sequencer. The
// two formats disagree about what a piece *is* — MusicXML is engraving and
// knows about beams and stems, SMF is performance and knows only when a key
// went down — which is why this is a separate module rather than another
// branch inside `musicxml.ts`.
//
// Writing is exact. The model already counts time in ticks at 480 PPQ, which
// is a legal SMF division, so every event lands on the tick it was written on
// with no rounding anywhere.
//
// Reading cannot be exact, and pretending otherwise is the trap. A file from a
// sequencer holds overlapping notes at arbitrary ticks, while a `Part` is a
// flat list of durations with no overlap and no ties. So an imported track is
// converted to seconds and handed to `eventsFromPerformance` — the same
// quantizer a played-in take and an audio transcription go through. A file
// that was already on the grid survives it unchanged; a humanised one is
// straightened, which is the only thing the model can represent.

import { type Grid, decompose, eventsFromPerformance } from "./arrange";
import type { DrumHit } from "./drums";
import { performanceMeasures, performanceTotalTicks } from "./form";
import {
	GM_DRUM_CHANNEL,
	INSTRUMENTS,
	drumForDeviceNote,
	getInstrument,
	gmChannels,
} from "./instruments";
import { programFor } from "./kits";
import { stavesForInstrument } from "./migrate";
import { mixVelocity, partGain } from "./mix";
import {
	DURATION_TICKS,
	PPQ,
	type Part,
	type Score,
	type ScoreEvent,
	type TimeSignature,
	measureTicks,
	newId,
	totalTicks,
} from "./model";
import { performanceNotesForPart } from "./performance";
import type { RawNote } from "./transcribe";

/** Enough for any real score, and a guard against a malformed file. */
const MAX_PARTS = 16;

/**
 * A tiny file can name a performance days long: SMF delta-times reach 2^28-1
 * per event and the importer turns every rest into one event per legal
 * duration. These bounds keep an accepted file's *work* proportional to a real
 * piece rather than to the integer in it.
 */
const MAX_IMPORT_BARS = 10_000;
const MAX_IMPORT_NOTES = 200_000;

// ------------------------------------------------------------------ writing --

/** MIDI's variable-length quantity: seven bits per byte, high bit means more. */
function varLen(value: number): number[] {
	const bytes = [value & 0x7f];
	let rest = value >>> 7;
	while (rest > 0) {
		bytes.unshift((rest & 0x7f) | 0x80);
		rest >>>= 7;
	}
	return bytes;
}

function u16(value: number): number[] {
	return [(value >> 8) & 0xff, value & 0xff];
}

function u32(value: number): number[] {
	return [
		(value >>> 24) & 0xff,
		(value >>> 16) & 0xff,
		(value >>> 8) & 0xff,
		value & 0xff,
	];
}

/**
 * Latin-1 bytes. The format predates Unicode and text appears only in names,
 * so anything outside the range becomes "?" — a readable stand-in, where
 * masking the code unit down to a byte would have written a different letter.
 */
function latin1(text: string): number[] {
	const bytes: number[] = [];
	for (let i = 0; i < text.length; i++) {
		const code = text.charCodeAt(i);
		bytes.push(code <= 0xff ? code : 0x3f);
	}
	return bytes;
}

function chunk(id: string, body: number[]): number[] {
	return [...latin1(id), ...u32(body.length), ...body];
}

function textMeta(type: number, text: string): number[] {
	const bytes = latin1(text).slice(0, 127);
	return [0x00, 0xff, type, ...varLen(bytes.length), ...bytes];
}

const END_OF_TRACK = [0x00, 0xff, 0x2f, 0x00];

function tempoBytes(usPerQuarter: number): number[] {
	return [
		0xff,
		0x51,
		0x03,
		(usPerQuarter >> 16) & 0xff,
		(usPerQuarter >> 8) & 0xff,
		usPerQuarter & 0xff,
	];
}

/** Tempo, metre and key on their own track, the way format 1 expects. */
function conductorTrack(score: Score): number[] {
	const usPerQuarter = Math.round(60_000_000 / score.tempo);
	const body: number[] = [
		...textMeta(0x03, score.title || "Untitled Score"),
		0x00,
		...tempoBytes(usPerQuarter),
		0x00,
		0xff,
		0x58,
		0x04,
		score.timeSig.beats,
		// The denominator is written as its power of two: 4 becomes 2, 8 becomes 3.
		Math.round(Math.log2(score.timeSig.beatValue)),
		24, // MIDI clocks per metronome click
		8, // thirty-second notes per quarter
		0x00,
		0xff,
		0x59,
		0x02,
		score.keyFifths & 0xff,
		0x00, // major
	];

	// A tempo mark is written at every performance occurrence, so a DAW hears
	// the same repeats the score does. The first bar's mark is the score tempo,
	// already written above; skipping it avoids two tempos on tick zero.
	const markTempo = new Map<number, number>();
	for (const mark of score.marks ?? []) {
		if (mark.tempo !== undefined) markTempo.set(mark.measure, mark.tempo);
	}
	let last = 0;
	for (const span of performanceMeasures(score)) {
		const tempo = markTempo.get(span.measure);
		if (tempo === undefined || span.startTick === 0) continue;
		body.push(
			...varLen(span.startTick - last),
			...tempoBytes(Math.round(60_000_000 / tempo)),
		);
		last = span.startTick;
	}
	body.push(...END_OF_TRACK);
	return chunk("MTrk", body);
}

interface RawEvent {
	tick: number;
	bytes: number[];
}

function partTrack(
	part: Part,
	channel: number,
	score: Score,
	gain: number,
): number[] {
	const events: RawEvent[] = [];
	// Staves are simultaneous, so the performance reading already merges them
	// by absolute tick. It also carries repeats, ties, dynamics and voices, so
	// what is exported here is what the app plays.
	const timed = performanceNotesForPart(part, score).map((note) => ({
		tick: note.startTick,
		midi: note.midi,
		durTicks: note.durTicks,
		velocity: mixVelocity(note.velocity, gain),
	}));
	const endTick = performanceTotalTicks(score);
	timed.sort((a, b) => a.tick - b.tick);
	for (const note of timed) {
		events.push({
			tick: note.tick,
			bytes: [0x90 | channel, note.midi & 0x7f, note.velocity & 0x7f],
		});
		events.push({
			tick: note.tick + note.durTicks,
			bytes: [0x80 | channel, note.midi & 0x7f, 0],
		});
	}

	// Note-offs sort before note-ons at the same tick, so a repeated pitch is
	// released before it is struck again rather than being silenced by its own
	// predecessor's note-off arriving late.
	events.sort(
		(a, b) => a.tick - b.tick || (a.bytes[0] & 0xf0) - (b.bytes[0] & 0xf0),
	);

	const body: number[] = [
		...textMeta(0x03, part.name),
		0x00,
		0xc0 | channel,
		// The kit, not just the instrument: a part switched to an upright bass
		// should open in a DAW as an upright bass rather than as the fingered
		// electric the instrument table names first.
		(programFor(part.instrumentId, part.kitId) - 1) & 0x7f,
	];
	let last = 0;
	for (const event of events) {
		body.push(...varLen(event.tick - last), ...event.bytes);
		last = event.tick;
	}
	// End the track at the part's full length rather than at its last note-off,
	// so a part that finishes with rests keeps them: they are silence in a file,
	// and the only record of them is where the track stops.
	body.push(...varLen(Math.max(0, endTick - last)), 0xff, 0x2f, 0x00);
	return chunk("MTrk", body);
}

/**
 * The score as a type 1 Standard MIDI File.
 *
 * Format 1 rather than 0 so the parts stay separate: a DAW opening this gets
 * one track per instrument, which is what makes it editable rather than a
 * single lump to be split by hand.
 */
export function exportMidi(score: Score): Uint8Array<ArrayBuffer> {
	const audible = score.parts
		.map((part, index) => ({ part, index, gain: partGain(part, score) }))
		.filter((entry) => entry.gain > 0);
	const bytes: number[] = [
		...chunk("MThd", [...u16(1), ...u16(audible.length + 1), ...u16(PPQ)]),
		...conductorTrack(score),
	];

	const channels = gmChannels(score.parts.map((p) => p.instrumentId));
	for (const { part, index, gain } of audible) {
		bytes.push(...partTrack(part, channels[index], score, gain));
	}
	return new Uint8Array(bytes);
}

// ------------------------------------------------------------------ reading --

class Reader {
	pos = 0;
	constructor(private readonly data: Uint8Array) {}

	get done(): boolean {
		return this.pos >= this.data.length;
	}

	u8(): number {
		if (this.pos >= this.data.length) throw new Error("Unexpected end of file");
		return this.data[this.pos++];
	}

	u16(): number {
		return (this.u8() << 8) | this.u8();
	}

	u32(): number {
		return ((this.u16() << 16) | this.u16()) >>> 0;
	}

	varLen(): number {
		let value = 0;
		for (let i = 0; i < 4; i++) {
			const byte = this.u8();
			value = (value << 7) | (byte & 0x7f);
			if ((byte & 0x80) === 0) return value;
		}
		throw new Error("Malformed variable-length value");
	}

	ascii(count: number): string {
		let out = "";
		for (let i = 0; i < count; i++) out += String.fromCharCode(this.u8());
		return out;
	}

	skip(count: number) {
		this.pos += count;
	}
}

interface ParsedNote {
	track: number;
	channel: number;
	midi: number;
	velocity: number;
	startTick: number;
	endTick: number;
}

interface ParsedFile {
	division: number;
	notes: ParsedNote[];
	tempos: { tick: number; usPerQuarter: number }[];
	programs: Map<string, number>;
	names: Map<number, string>;
	/** Where each track stops, which is a file's only record of trailing rests. */
	trackEnds: Map<number, number>;
	title: string;
	timeSig: TimeSignature;
	keyFifths: number;
}

function parse(data: Uint8Array): ParsedFile {
	const reader = new Reader(data);
	if (reader.ascii(4) !== "MThd") {
		throw new Error("Not a MIDI file — the header is missing.");
	}
	const headerLength = reader.u32();
	reader.u16(); // format: tracks are grouped by channel below either way
	const trackCount = reader.u16();
	const division = reader.u16();
	// Anything past the six bytes this reads is a later addition to the spec.
	reader.skip(headerLength - 6);

	if (division & 0x8000) {
		throw new Error(
			"This file is timed in SMPTE frames rather than beats, which WebScore cannot read.",
		);
	}
	if (division === 0) throw new Error("This file has no timebase.");

	const file: ParsedFile = {
		division,
		notes: [],
		tempos: [],
		programs: new Map(),
		names: new Map(),
		trackEnds: new Map(),
		title: "",
		timeSig: { beats: 4, beatValue: 4 },
		keyFifths: 0,
	};

	for (let track = 0; track < trackCount && !reader.done; track++) {
		if (reader.ascii(4) !== "MTrk") break;
		const length = reader.u32();
		const end = reader.pos + length;
		let tick = 0;
		let status = 0;
		/** Note-ons waiting for their off, keyed by channel and pitch. */
		const open = new Map<number, ParsedNote[]>();

		while (reader.pos < end) {
			tick += reader.varLen();
			if (tick > division * 4 * MAX_IMPORT_BARS) {
				throw new Error("This MIDI file is longer than WebScore can open.");
			}
			let byte = reader.u8();
			if (byte < 0x80) {
				// Running status: a repeated event omits its status byte.
				reader.pos--;
				byte = status;
			} else {
				status = byte;
			}

			if (byte === 0xff) {
				const type = reader.u8();
				const size = reader.varLen();
				const at = reader.pos;
				if (type === 0x51 && size === 3) {
					file.tempos.push({
						tick,
						usPerQuarter:
							(reader.u8() << 16) | (reader.u8() << 8) | reader.u8(),
					});
				} else if (type === 0x58 && size >= 2) {
					const beats = reader.u8();
					file.timeSig = { beats: beats || 4, beatValue: 2 ** reader.u8() };
				} else if (type === 0x59 && size >= 1) {
					// Signed: seven flats through seven sharps.
					const sf = reader.u8();
					file.keyFifths = sf > 127 ? sf - 256 : sf;
				} else if (type === 0x03) {
					const name = reader.ascii(size).trim();
					if (name) {
						file.names.set(track, name);
						if (!file.title) file.title = name;
					}
				}
				reader.pos = at + size;
				continue;
			}

			if (byte === 0xf0 || byte === 0xf7) {
				reader.skip(reader.varLen());
				continue;
			}

			const kind = byte & 0xf0;
			const channel = byte & 0x0f;
			if (kind === 0x90 || kind === 0x80) {
				const midi = reader.u8();
				const velocity = reader.u8();
				const key = channel * 128 + midi;
				// A note-on at velocity zero is how most writers say note-off.
				if (kind === 0x90 && velocity > 0) {
					const note: ParsedNote = {
						track,
						channel,
						midi,
						velocity,
						startTick: tick,
						endTick: tick,
					};
					const held = open.get(key) ?? [];
					held.push(note);
					open.set(key, held);
					file.notes.push(note);
					if (file.notes.length > MAX_IMPORT_NOTES) {
						throw new Error(
							"This MIDI file has more notes than WebScore can open.",
						);
					}
				} else {
					// First in, first out, which is what a sustained repeat means.
					const held = open.get(key);
					const note = held?.shift();
					if (note) note.endTick = tick;
				}
			} else if (kind === 0xc0) {
				const program = reader.u8();
				file.programs.set(`${track}:${channel}`, program);
			} else if (kind === 0xd0) {
				reader.u8();
			} else {
				// Every other channel message carries two data bytes.
				reader.u8();
				reader.u8();
			}
		}

		// A track that ends while notes are down: give them the track's length
		// rather than dropping them, the way a stopped recording does.
		for (const held of open.values()) {
			for (const note of held) note.endTick = Math.max(note.endTick, tick);
		}
		file.trackEnds.set(track, tick);
		reader.pos = end;
	}

	if (file.notes.length === 0) {
		throw new Error("This file has no notes in it.");
	}
	return file;
}

/** Seconds at a tick, walking the tempo changes that came before it. */
function secondsAt(
	tick: number,
	tempos: { tick: number; usPerQuarter: number }[],
	division: number,
): number {
	let seconds = 0;
	let last = 0;
	let usPerQuarter = 500_000; // 120 BPM, the default the spec assumes
	for (const change of tempos) {
		if (change.tick >= tick) break;
		seconds += ((change.tick - last) / division) * (usPerQuarter / 1_000_000);
		last = change.tick;
		usPerQuarter = change.usPerQuarter;
	}
	return seconds + ((tick - last) / division) * (usPerQuarter / 1_000_000);
}

/**
 * Fill the gap between a part's last note and where its track stopped.
 *
 * Rests are silence, so the end of the track is the only trace a file keeps of
 * a part that finishes with them. The padding is capped at one bar: writers
 * commonly end a track at the end of the arrangement rather than at the end of
 * the part, and importing a minute of that as rests would be worse than losing
 * it.
 */
function padToTrackEnd(
	events: ScoreEvent[],
	endSec: number,
	tempo: number,
	timeSig: TimeSignature,
) {
	const played = totalTicks(events);
	const wanted = Math.round(endSec * (tempo / 60) * PPQ);
	const gap = Math.min(measureTicks(timeSig), wanted - played);
	if (gap < DURATION_TICKS["32"]) return;
	for (const part of decompose(gap)) {
		events.push({
			id: newId(),
			duration: part.duration,
			dotted: part.dotted,
			rest: true,
			notes: [],
		});
	}
}

/** The instrument a channel's program number is closest to. */
function instrumentFor(channel: number, program: number | undefined): string {
	if (channel === GM_DRUM_CHANNEL) return "drums";
	if (program === undefined) return "piano";
	// Programs are written from zero and the table counts from one.
	const gm = program + 1;
	const exact = INSTRUMENTS.find(
		(i) => i.playback !== "drums" && i.midiProgram === gm,
	);
	if (exact) return exact.id;
	// Failing an exact hit, the GM family the program belongs to is close enough
	// to be recognisable: pianos, guitars, basses, strings and winds.
	if (gm >= 25 && gm <= 32) return "guitar";
	if (gm >= 33 && gm <= 40) return "bass";
	if (gm >= 41 && gm <= 48) return "violin";
	if (gm >= 73 && gm <= 80) return "flute";
	return "piano";
}

export interface ImportMidiOptions {
	/** Quantization resolution. Anything shorter than this is rounded away. */
	grid?: Grid;
}

/**
 * Read a Standard MIDI File into a `Score`.
 *
 * Notes are grouped by track *and* channel rather than by track alone, which
 * is what makes a format 0 file — everything in one track, separated only by
 * channel — come back as separate parts instead of one unplayable pile.
 */
export function importMidi(
	data: Uint8Array,
	options: ImportMidiOptions = {},
): Score {
	const file = parse(data);
	const grid = options.grid ?? 16;
	const tempo = Math.round(
		60_000_000 / (file.tempos[0]?.usPerQuarter ?? 500_000),
	);

	const groups = new Map<string, ParsedNote[]>();
	for (const note of file.notes) {
		const key = `${note.track}:${note.channel}`;
		const group = groups.get(key) ?? [];
		group.push(note);
		groups.set(key, group);
	}

	// Everything shares one origin, so parts that start at different times keep
	// their offset instead of each being slid back to bar one.
	//
	// Only *whole bars* of leading silence are dropped, which is the same rule
	// `arrange` uses. Trimming to the first note instead would delete an
	// anacrusis: a piece that opens on beat three would be rewritten as opening
	// on beat one, which is a different piece.
	const firstTick = Math.min(...file.notes.map((n) => n.startTick));
	const barTicks =
		file.timeSig.beats * ((4 / file.timeSig.beatValue) * file.division);
	const trimTick =
		barTicks > 0 ? Math.floor(firstTick / barTicks) * barTicks : 0;
	const origin = secondsAt(trimTick, file.tempos, file.division);
	const at = (tick: number) =>
		Math.max(0, secondsAt(tick, file.tempos, file.division) - origin);

	const timeSig = file.timeSig;
	const parts: Part[] = [];
	for (const [key, notes] of groups) {
		if (parts.length >= MAX_PARTS) break;
		const [track, channel] = key.split(":").map(Number);
		const instrumentId = instrumentFor(channel, file.programs.get(key));
		const instrument = getInstrument(instrumentId);

		const raw: RawNote[] = [];
		const drums: DrumHit[] = [];
		for (const note of notes) {
			const startSec = at(note.startTick);
			raw.push({
				startSec,
				// A zero-length note is legal in a file and meaningless to the
				// quantizer; give it the floor a played-in pad gets.
				endSec: Math.max(startSec + 0.05, at(note.endTick)),
				midi: note.midi,
				amplitude: note.velocity / 127,
			});
			const drum = drumForDeviceNote(note.midi);
			if (drum) {
				drums.push({
					timeSec: startSec,
					drum: drum.key,
					strength: note.velocity / 127,
				});
			}
		}

		// A file states its own tempo and is quantized to the grid the importer
		// was given, so neither is inferred from the notes.
		const { events } = eventsFromPerformance(raw, drums, {
			instrumentId,
			tempo,
			grid,
		});
		if (events.length === 0) continue;
		padToTrackEnd(events, at(file.trackEnds.get(track) ?? 0), tempo, timeSig);
		const staves = stavesForInstrument(instrumentId);
		staves[0].events = events;
		parts.push({
			id: `p${parts.length + 1}`,
			instrumentId,
			name: file.names.get(track) || instrument.name,
			staves,
		});
	}

	if (parts.length === 0) {
		throw new Error("Nothing in this file could be written onto a staff.");
	}

	return {
		title: file.title || "Imported MIDI",
		composer: "",
		tempo,
		timeSig: file.timeSig,
		keyFifths: Math.max(-7, Math.min(7, file.keyFifths)),
		parts,
	};
}
