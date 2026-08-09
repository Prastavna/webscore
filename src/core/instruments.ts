import type { DrumKey } from "./model";

export type Clef = "treble" | "bass" | "percussion";
export type PlaybackKind = "pluck" | "synth" | "drums";

export interface InstrumentDef {
	id: string;
	name: string;
	clef: Clef;
	/** Fretted instruments get a linked tab stave. Sounding MIDI, string 1 first. */
	strings?: number[];
	/** Semitones added to sounding pitch for display on the staff (guitar is written an octave up). */
	displayTranspose: number;
	playback: PlaybackKind;
	midiProgram: number;
	/** Default midi for the first entered note. */
	defaultMidi: number;
	/** Playable sounding range [low, high] as MIDI note numbers. */
	range: [number, number];
}

export const INSTRUMENTS: InstrumentDef[] = [
	{
		id: "guitar",
		name: "Guitar",
		clef: "treble",
		strings: [64, 59, 55, 50, 45, 40], // E4 B3 G3 D3 A2 E2
		displayTranspose: 12,
		playback: "pluck",
		midiProgram: 25,
		defaultMidi: 52, // E3
		range: [40, 88],
	},
	{
		id: "bass",
		name: "Bass Guitar",
		clef: "bass",
		strings: [43, 38, 33, 28], // G2 D2 A1 E1
		displayTranspose: 12,
		playback: "pluck",
		midiProgram: 34,
		defaultMidi: 40,
		range: [28, 67],
	},
	{
		id: "piano",
		name: "Piano",
		clef: "treble",
		displayTranspose: 0,
		playback: "synth",
		midiProgram: 1,
		defaultMidi: 60,
		range: [21, 108],
	},
	{
		id: "violin",
		name: "Violin",
		clef: "treble",
		displayTranspose: 0,
		playback: "synth",
		midiProgram: 41,
		defaultMidi: 67,
		range: [55, 100],
	},
	{
		id: "flute",
		name: "Flute",
		clef: "treble",
		displayTranspose: 0,
		playback: "synth",
		midiProgram: 74,
		defaultMidi: 72,
		range: [60, 96],
	},
	{
		id: "drums",
		name: "Drum Kit",
		clef: "percussion",
		displayTranspose: 0,
		playback: "drums",
		midiProgram: 1,
		defaultMidi: 38,
		range: [35, 81],
	},
];

export function getInstrument(id: string): InstrumentDef {
	return INSTRUMENTS.find((i) => i.id === id) ?? INSTRUMENTS[0];
}

/** General MIDI listens for percussion on channel 10, counting from zero. */
export const GM_DRUM_CHANNEL = 9;

/**
 * A MIDI channel for each part, in order.
 *
 * Percussion is pinned to channel 10 because that is where a General MIDI
 * device expects it — send a kick anywhere else and it plays as a pitch.
 * Everything else takes the next free channel around it. Parts past the
 * sixteenth share the last channel rather than being dropped: a wrong voice is
 * recoverable, a missing part is not.
 */
export function gmChannels(instrumentIds: string[]): number[] {
	let next = 0;
	return instrumentIds.map((id) => {
		if (getInstrument(id).playback === "drums") return GM_DRUM_CHANNEL;
		if (next === GM_DRUM_CHANNEL) next++;
		return Math.min(15, next++);
	});
}

export interface DrumDef {
	key: DrumKey;
	name: string;
	gmMidi: number;
	/** VexFlow key on the percussion staff, e.g. "c/5". */
	staffKey: string;
	notehead?: "x";
	/** Keyboard shortcut when a drum part is selected. */
	shortcut: string;
}

export const DRUMS: DrumDef[] = [
	{ key: "kick", name: "Kick", gmMidi: 36, staffKey: "f/4", shortcut: "k" },
	{ key: "snare", name: "Snare", gmMidi: 38, staffKey: "c/5", shortcut: "s" },
	{
		key: "hihat",
		name: "Hi-Hat",
		gmMidi: 42,
		staffKey: "g/5",
		notehead: "x",
		shortcut: "h",
	},
	{
		key: "openhat",
		name: "Open Hat",
		gmMidi: 46,
		staffKey: "g/5",
		notehead: "x",
		shortcut: "o",
	},
	{ key: "tom1", name: "Hi Tom", gmMidi: 48, staffKey: "e/5", shortcut: "t" },
	{ key: "tom2", name: "Mid Tom", gmMidi: 45, staffKey: "d/5", shortcut: "m" },
	{
		key: "floortom",
		name: "Floor Tom",
		gmMidi: 41,
		staffKey: "a/4",
		shortcut: "f",
	},
	{
		key: "crash",
		name: "Crash",
		gmMidi: 49,
		staffKey: "a/5",
		notehead: "x",
		shortcut: "c",
	},
	{
		key: "ride",
		name: "Ride",
		gmMidi: 51,
		staffKey: "f/5",
		notehead: "x",
		shortcut: "d",
	},
];

export function getDrum(key: DrumKey): DrumDef {
	return DRUMS.find((d) => d.key === key) ?? DRUMS[1];
}

export function drumByMidi(gmMidi: number): DrumDef | undefined {
	return DRUMS.find((d) => d.gmMidi === gmMidi);
}

/**
 * Pads an electronic kit sends that `DRUMS` has no entry for, folded onto the
 * voice they are notated as.
 *
 * The staff has nine drum voices; a kit has more pads than that, and picks its
 * own note number for each. General MIDI names both 41 and 43 "floor tom", and
 * a kit that chose the other one would otherwise drop every floor tom hit on
 * the floor. Aliasing on the way in keeps `DRUMS` canonical, so playback and
 * MusicXML export still emit the GM numbers a reader expects.
 *
 * Measured on an Alesis Nitro Max: 40, 43 and 44. The rest are the standard GM
 * percussion names for voices the staff collapses, and are unverified against
 * hardware.
 */
const DEVICE_NOTE_ALIASES: Record<number, DrumKey> = {
	37: "snare", // Side Stick
	40: "snare", // Electric Snare — the rim zone on most kits
	43: "floortom", // High Floor Tom — DRUMS carries 41, the low one
	44: "hihat", // Pedal Hi-Hat, notated as a closed hat
	47: "tom2", // Low-Mid Tom
	50: "tom1", // High Tom
	52: "crash", // Chinese Cymbal
	53: "ride", // Ride Bell
	55: "crash", // Splash Cymbal
	57: "crash", // Crash Cymbal 2
	59: "ride", // Ride Cymbal 2
};

/**
 * The drum voice a note off a MIDI device writes. Exact GM matches win; the
 * alias table catches the rest. Undefined means the pad has no place on the
 * staff and the hit should be ignored rather than guessed at.
 */
export function drumForDeviceNote(midi: number): DrumDef | undefined {
	const exact = drumByMidi(midi);
	if (exact) return exact;
	const key = DEVICE_NOTE_ALIASES[midi];
	return key ? getDrum(key) : undefined;
}
