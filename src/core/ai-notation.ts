// Parses the compact notation the AI composer writes into playable parts.
//
// The model writes bars of pitch/duration tokens and nothing else — every tick,
// range fold and fret assignment happens here. That keeps the same boundary the
// transcription path has (`arrange.ts` owns note math, the model only makes
// musical choices), so a weak response can produce a dull phrase but never an
// unrenderable score.
//
// Grammar, per part:
//
//   |C4/q E4/8 E4/8 G4/h | r/q C4+E4+G4/h. |
//
//   * `|` separates bars; leading and trailing bars are optional.
//   * A token is PITCHES/DURATION with an optional trailing `.` for dotted.
//   * PITCHES is `r` for a rest, one pitch like `F#3` or `Bb5`, or several
//     joined with `+` to sound as a chord.
//   * On a drum part PITCHES are kit voices (`kick`, `snare`, `hihat`, …) or
//     their editor shortcut letters (`k`, `s`, `h`, …).
//   * DURATION is one of w h q 8 16 32.
//
// Nothing here throws on bad input. An unparseable token is dropped, a bar that
// overflows is truncated, a short bar is padded with rests — each with a warning
// the caller can surface. The score always renders; the warnings say what the
// model got wrong.

import { decompose, foldIntoRange } from "./arrange";
import { DRUMS, getInstrument } from "./instruments";
import { stavesForInstrument } from "./migrate";
import {
	DURATION_TICKS,
	type DrumKey,
	type Duration,
	type NotePitch,
	type Part,
	type ScoreEvent,
	type TimeSignature,
	measureTicks,
	newId,
	partEvents,
} from "./model";
import { findStringFret, midiFromName } from "./pitch";

/** One part as the model writes it: an instrument plus a notation string. */
export interface NotationPart {
	instrumentId: string;
	name?: string;
	notation: string;
}

export interface ParsedNotation {
	parts: Part[];
	warnings: string[];
	/** Sounding events across every part — 0 means the response was unusable. */
	noteCount: number;
}

const DURATION_VALUES = new Set<string>(["w", "h", "q", "8", "16", "32"]);

/** Both the full kit-voice name and its editor shortcut are accepted. */
const DRUM_TOKENS = new Map<string, DrumKey>([
	...DRUMS.map((d) => [d.key, d.key] as [string, DrumKey]),
	...DRUMS.map((d) => [d.shortcut, d.key] as [string, DrumKey]),
]);

/** Keeps a pathological response from producing hundreds of warning lines. */
const MAX_WARNINGS = 12;

interface Timing {
	duration: Duration;
	dotted: boolean;
	ticks: number;
}

function ticksOf(duration: Duration, dotted: boolean): number {
	return DURATION_TICKS[duration] * (dotted ? 1.5 : 1);
}

function parseDuration(text: string): Timing | null {
	const dotted = text.endsWith(".");
	const base = dotted ? text.slice(0, -1) : text;
	if (!DURATION_VALUES.has(base)) return null;
	const duration = base as Duration;
	return { duration, dotted, ticks: ticksOf(duration, dotted) };
}

interface ParsedToken extends Timing {
	rest: boolean;
	/** Sounding MIDI pitches, or drum keys on a percussion part. Empty if rest. */
	midis: number[];
	drums: DrumKey[];
	/** Pitches the model wrote outside the instrument's range. */
	outOfRange: number;
}

function parseToken(raw: string, isDrums: boolean): ParsedToken | null {
	const slash = raw.lastIndexOf("/");
	if (slash <= 0) return null;

	const timing = parseDuration(raw.slice(slash + 1));
	if (!timing) return null;

	const head = raw.slice(0, slash);
	if (head.toLowerCase() === "r") {
		return { ...timing, rest: true, midis: [], drums: [], outOfRange: 0 };
	}

	const pieces = head.split("+").filter((p) => p.length > 0);
	if (pieces.length === 0) return null;

	if (isDrums) {
		const drums: DrumKey[] = [];
		for (const piece of pieces) {
			const key = DRUM_TOKENS.get(piece.toLowerCase());
			if (!key) return null;
			if (!drums.includes(key)) drums.push(key);
		}
		return { ...timing, rest: false, midis: [], drums, outOfRange: 0 };
	}

	const midis: number[] = [];
	for (const piece of pieces) {
		const midi = midiFromName(piece);
		if (midi === null) return null;
		if (!midis.includes(midi)) midis.push(midi);
	}
	return { ...timing, rest: false, midis, drums: [], outOfRange: 0 };
}

function restEvents(ticks: number): ScoreEvent[] {
	return decompose(ticks).map(({ duration, dotted }) => ({
		id: newId(),
		duration,
		dotted,
		rest: true,
		notes: [],
	}));
}

/**
 * Turn one part's notation into a flat event list. Bars are enforced
 * individually so a miscounted bar cannot push every later note off the beat.
 */
function buildPart(
	spec: NotationPart,
	timeSig: TimeSignature,
	warn: (message: string) => void,
): Part {
	const instrument = getInstrument(spec.instrumentId);
	const isDrums = instrument.playback === "drums";
	const capacity = measureTicks(timeSig);
	const label = spec.name?.trim() || instrument.name;

	const events: ScoreEvent[] = [];
	let folded = 0;

	const bars = spec.notation
		.split("|")
		.map((bar) => bar.trim())
		.filter((bar) => bar.length > 0);

	bars.forEach((bar, barIndex) => {
		let filled = 0;

		for (const raw of bar.split(/\s+/)) {
			const token = parseToken(raw, isDrums);
			if (!token) {
				warn(`${label}, bar ${barIndex + 1}: skipped unreadable "${raw}".`);
				continue;
			}

			const remaining = capacity - filled;
			if (remaining <= 0) {
				warn(`${label}, bar ${barIndex + 1}: dropped notes past the barline.`);
				break;
			}

			// A token longer than the bar's remainder is shortened to the longest
			// legal duration that still fits rather than dropped, so the phrase
			// keeps its shape and the next bar still starts on the downbeat.
			let { duration, dotted, ticks } = token;
			if (ticks > remaining) {
				const [fit] = decompose(remaining);
				if (!fit) break;
				duration = fit.duration;
				dotted = fit.dotted;
				ticks = ticksOf(duration, dotted);
				warn(`${label}, bar ${barIndex + 1}: shortened a note to fit the bar.`);
			}

			let notes: NotePitch[] = [];
			if (isDrums) {
				notes = token.drums.map((drum) => ({
					midi: DRUMS.find((d) => d.key === drum)?.gmMidi ?? 38,
					drum,
				}));
			} else if (!token.rest) {
				const used: number[] = [];
				const inRange = token.midis.map((midi) => {
					const placed = foldIntoRange(midi, instrument.range);
					if (placed !== midi) folded++;
					return placed;
				});
				notes = inRange
					.filter((midi, i, all) => all.indexOf(midi) === i)
					.map((midi) => {
						if (!instrument.strings) return { midi };
						const position = findStringFret(midi, instrument.strings, used);
						if (!position) return { midi };
						used.push(position.string);
						return { midi, string: position.string, fret: position.fret };
					});
			}

			events.push({
				id: newId(),
				duration,
				dotted,
				rest: token.rest || notes.length === 0,
				notes,
			});
			filled += ticks;
		}

		if (filled > 0 && filled < capacity) {
			warn(`${label}, bar ${barIndex + 1}: padded a short bar with rests.`);
			events.push(...restEvents(capacity - filled));
		}
	});

	if (folded > 0) {
		warn(
			`${label}: moved ${folded} note${folded === 1 ? "" : "s"} by an octave to stay in range.`,
		);
	}

	const staves = stavesForInstrument(instrument.id);
	staves[0].events = events;
	return {
		id: newId(),
		instrumentId: instrument.id,
		name: spec.name?.trim().slice(0, 40) || instrument.name,
		staves,
	};
}

/** Parse every part the model returned. Never throws; check `noteCount`. */
export function parseNotation(
	specs: NotationPart[],
	timeSig: TimeSignature,
): ParsedNotation {
	const seen = new Set<string>();
	const warnings: string[] = [];
	let truncated = false;

	const warn = (message: string) => {
		if (seen.has(message)) return;
		seen.add(message);
		if (warnings.length < MAX_WARNINGS) warnings.push(message);
		else truncated = true;
	};

	const parts = specs.map((spec) => buildPart(spec, timeSig, warn));
	if (truncated) warnings.push("More issues were found and not listed.");

	return {
		parts,
		warnings,
		noteCount: parts.reduce(
			(total, part) => total + partEvents(part).filter((e) => !e.rest).length,
			0,
		),
	};
}
