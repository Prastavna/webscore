import type { Clef, DrumKey } from "./model";

export type { Clef } from "./model";

export type PlaybackKind = "pluck" | "synth" | "drums";

/** How a part is written into, which decides what the keyboard does. */
export type EntryModel = "letter" | "tab" | "drums" | "lyrics";

export type InstrumentFamily =
	| "fretted"
	| "keys"
	| "percussion"
	| "vocal"
	| "strings"
	| "winds"
	| "brass";

export interface InstrumentDef {
	id: string;
	name: string;
	family: InstrumentFamily;
	/**
	 * The clef of the first staff. Kept alongside `clefs` so the many places
	 * that draw or describe a single staff do not have to index an array; it is
	 * always `clefs[0]`.
	 */
	clef: Clef;
	/**
	 * One clef per staff a new part of this instrument starts with. Piano is
	 * the only two-staff instrument today: treble above, bass below.
	 */
	clefs: Clef[];
	entryModel: EntryModel;
	/** Fretted instruments get a linked tab stave. Sounding MIDI, string 1 first. */
	strings?: number[];
	/** Semitones added to sounding pitch for display on the staff (guitar is written an octave up). */
	displayTranspose: number;
	/**
	 * Chromatic transposition: semitones added to a sounding pitch to get the
	 * written pitch a player reads. Bb clarinet is +2, Eb alto sax +9. Zero or
	 * absent means a concert-pitch instrument (apart from `displayTranspose`).
	 */
	transposition?: number;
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
		family: "fretted",
		clef: "treble",
		clefs: ["treble"],
		entryModel: "tab",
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
		family: "fretted",
		clef: "bass",
		clefs: ["bass"],
		entryModel: "tab",
		strings: [43, 38, 33, 28], // G2 D2 A1 E1
		displayTranspose: 12,
		playback: "pluck",
		midiProgram: 34,
		defaultMidi: 40,
		range: [28, 67],
	},
	{
		id: "bass5",
		name: "5-String Bass",
		family: "fretted",
		clef: "bass",
		clefs: ["bass"],
		entryModel: "tab",
		strings: [43, 38, 33, 28, 23], // G2 D2 A1 E1 B0
		displayTranspose: 12,
		playback: "pluck",
		midiProgram: 34,
		defaultMidi: 40,
		range: [23, 67],
	},
	{
		id: "ukulele",
		name: "Ukulele",
		family: "fretted",
		clef: "treble",
		clefs: ["treble"],
		entryModel: "tab",
		// Reentrant GCEA: string 4 is the high G above string 3.
		strings: [69, 64, 60, 67], // A4 E4 C4 G4
		displayTranspose: 12,
		playback: "pluck",
		midiProgram: 25,
		defaultMidi: 60,
		range: [60, 84],
	},
	{
		id: "piano",
		name: "Piano",
		family: "keys",
		clef: "treble",
		clefs: ["treble", "bass"],
		entryModel: "letter",
		displayTranspose: 0,
		playback: "synth",
		midiProgram: 1,
		defaultMidi: 60,
		range: [21, 108],
	},
	{
		id: "organ",
		name: "Organ",
		family: "keys",
		clef: "treble",
		clefs: ["treble", "bass"],
		entryModel: "letter",
		displayTranspose: 0,
		playback: "synth",
		midiProgram: 20,
		defaultMidi: 60,
		range: [36, 96],
	},
	{
		id: "synth",
		name: "Synth",
		family: "keys",
		clef: "treble",
		clefs: ["treble"],
		entryModel: "letter",
		displayTranspose: 0,
		playback: "synth",
		midiProgram: 81,
		defaultMidi: 60,
		range: [0, 127],
	},
	{
		id: "marimba",
		name: "Marimba",
		family: "keys",
		clef: "treble",
		clefs: ["treble"],
		entryModel: "letter",
		displayTranspose: 0,
		playback: "synth",
		midiProgram: 13,
		defaultMidi: 60,
		range: [45, 96],
	},
	{
		id: "voice",
		name: "Voice",
		family: "vocal",
		clef: "treble",
		clefs: ["treble"],
		entryModel: "lyrics",
		displayTranspose: 0,
		playback: "synth",
		midiProgram: 54, // Synth Voice
		defaultMidi: 60,
		range: [48, 84],
	},
	{
		id: "violin",
		name: "Violin",
		family: "strings",
		clef: "treble",
		clefs: ["treble"],
		entryModel: "letter",
		displayTranspose: 0,
		playback: "synth",
		midiProgram: 41,
		defaultMidi: 67,
		range: [55, 100],
	},
	{
		id: "viola",
		name: "Viola",
		family: "strings",
		clef: "alto",
		clefs: ["alto"],
		entryModel: "letter",
		displayTranspose: 0,
		playback: "synth",
		midiProgram: 42,
		defaultMidi: 60,
		range: [48, 88],
	},
	{
		id: "cello",
		name: "Cello",
		family: "strings",
		clef: "bass",
		clefs: ["bass"],
		entryModel: "letter",
		displayTranspose: 0,
		playback: "synth",
		midiProgram: 43,
		defaultMidi: 48,
		range: [36, 76],
	},
	{
		id: "doublebass",
		name: "Double Bass",
		family: "strings",
		clef: "bass",
		clefs: ["bass"],
		entryModel: "letter",
		// Written an octave above sounding, like the guitar.
		displayTranspose: 12,
		playback: "synth",
		midiProgram: 44,
		defaultMidi: 40,
		range: [28, 67],
	},
	{
		id: "flute",
		name: "Flute",
		family: "winds",
		clef: "treble",
		clefs: ["treble"],
		entryModel: "letter",
		displayTranspose: 0,
		playback: "synth",
		midiProgram: 74,
		defaultMidi: 72,
		range: [60, 96],
	},
	{
		id: "clarinet",
		name: "Clarinet in B♭",
		family: "winds",
		clef: "treble",
		clefs: ["treble"],
		entryModel: "letter",
		displayTranspose: 0,
		// Written C sounds Bb, so the written pitch is two semitones higher.
		transposition: 2,
		playback: "synth",
		midiProgram: 72,
		defaultMidi: 62,
		range: [50, 94],
	},
	{
		id: "altsax",
		name: "Alto Sax in E♭",
		family: "winds",
		clef: "treble",
		clefs: ["treble"],
		entryModel: "letter",
		displayTranspose: 0,
		// Written C sounds Eb a major sixth below.
		transposition: 9,
		playback: "synth",
		midiProgram: 66,
		defaultMidi: 63,
		range: [49, 81],
	},
	{
		id: "tenorsax",
		name: "Tenor Sax in B♭",
		family: "winds",
		clef: "treble",
		clefs: ["treble"],
		entryModel: "letter",
		displayTranspose: 0,
		// A major ninth above sounding.
		transposition: 14,
		playback: "synth",
		midiProgram: 67,
		defaultMidi: 58,
		range: [44, 75],
	},
	{
		id: "horn",
		name: "Horn in F",
		family: "brass",
		clef: "treble",
		clefs: ["treble"],
		entryModel: "letter",
		displayTranspose: 0,
		// Written C sounds F a perfect fifth below.
		transposition: 7,
		playback: "synth",
		midiProgram: 61,
		defaultMidi: 53,
		range: [46, 77],
	},
	{
		id: "trumpet",
		name: "Trumpet in B♭",
		family: "brass",
		clef: "treble",
		clefs: ["treble"],
		entryModel: "letter",
		displayTranspose: 0,
		transposition: 2,
		playback: "synth",
		midiProgram: 57,
		defaultMidi: 62,
		range: [50, 82],
	},
	{
		id: "drums",
		name: "Drum Kit",
		family: "percussion",
		clef: "percussion",
		clefs: ["percussion"],
		entryModel: "drums",
		displayTranspose: 0,
		playback: "drums",
		midiProgram: 1,
		defaultMidi: 38,
		range: [35, 81],
	},
];

/** Fretboard the instrument is built with, if it has one. */
export function defaultTuning(instrumentId: string): number[] | null {
	return getInstrument(instrumentId).strings ?? null;
}

/** The tuning a part is actually played in, its own override winning. */
export function tuningFor(part: {
	instrumentId: string;
	tuning?: number[];
}): number[] | null {
	return part.tuning ?? defaultTuning(part.instrumentId);
}

/**
 * Semitones added to a sounding pitch to get the written pitch for an
 * instrument. This is the octave convention (guitar, double bass) plus any
 * chromatic transposition (clarinet, sax, horn).
 */
export function instrumentWrittenTranspose(instr: InstrumentDef): number {
	return instr.displayTranspose + (instr.transposition ?? 0);
}

/**
 * The written offset for a part. A part imported from a file can carry its own
 * transposition; otherwise it follows the instrument registry, so changing the
 * instrument changes how the staff reads.
 */
export function writtenTransposeFor(part: {
	instrumentId: string;
	writtenTranspose?: number;
}): number {
	return (
		part.writtenTranspose ??
		instrumentWrittenTranspose(getInstrument(part.instrumentId))
	);
}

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
	/** Short name for the legend and the rail, where space is tight. */
	shortName: string;
	gmMidi: number;
	/** VexFlow key on the percussion staff, e.g. "c/5". */
	staffKey: string;
	notehead?: "x";
	/** Keyboard shortcut when a drum part is selected. */
	shortcut: string;
}

/**
 * The kit voices on the staff, in the order Up/Down cycles through them.
 *
 * Sixteen voices rather than the original nine. The additions are the ones
 * people actually write: a cross-stick for the quiet verse, a rimshot for the
 * accent, a bell for the ride pattern, and the second crash, splash and china
 * that a full kit carries. Each has its own General MIDI number, so a part
 * exported to a DAW keeps the distinction even where two voices share a staff
 * position.
 */
export const DRUMS: DrumDef[] = [
	{
		key: "kick",
		name: "Kick",
		shortName: "Kick",
		gmMidi: 36,
		staffKey: "f/4",
		shortcut: "k",
	},
	{
		key: "snare",
		name: "Snare",
		shortName: "Snare",
		gmMidi: 38,
		staffKey: "c/5",
		shortcut: "s",
	},
	{
		key: "crossstick",
		name: "Cross-Stick",
		shortName: "Cross",
		gmMidi: 37,
		staffKey: "c/5",
		notehead: "x",
		shortcut: "x",
	},
	{
		key: "rimshot",
		name: "Rimshot",
		shortName: "Rim",
		gmMidi: 40,
		staffKey: "c/5",
		notehead: "x",
		shortcut: "i",
	},
	{
		key: "hihat",
		name: "Hi-Hat",
		shortName: "Hat",
		gmMidi: 42,
		staffKey: "g/5",
		notehead: "x",
		shortcut: "h",
	},
	{
		key: "openhat",
		name: "Open Hat",
		shortName: "Open",
		gmMidi: 46,
		staffKey: "g/5",
		notehead: "x",
		shortcut: "o",
	},
	{
		key: "tom1",
		name: "Hi Tom",
		shortName: "Tom 1",
		gmMidi: 48,
		staffKey: "e/5",
		shortcut: "t",
	},
	{
		key: "tom2",
		name: "Mid Tom",
		shortName: "Tom 2",
		gmMidi: 45,
		staffKey: "d/5",
		shortcut: "m",
	},
	{
		key: "floortom",
		name: "Floor Tom",
		shortName: "Floor",
		gmMidi: 41,
		staffKey: "a/4",
		shortcut: "f",
	},
	{
		key: "crash",
		name: "Crash",
		shortName: "Crash",
		gmMidi: 49,
		staffKey: "a/5",
		notehead: "x",
		shortcut: "c",
	},
	{
		key: "crash2",
		name: "Crash 2",
		shortName: "Crash 2",
		gmMidi: 57,
		staffKey: "b/5",
		notehead: "x",
		shortcut: "v",
	},
	{
		key: "china",
		name: "China",
		shortName: "China",
		gmMidi: 52,
		staffKey: "b/5",
		notehead: "x",
		shortcut: "n",
	},
	{
		key: "splash",
		name: "Splash",
		shortName: "Splash",
		gmMidi: 55,
		staffKey: "a/5",
		notehead: "x",
		shortcut: "p",
	},
	{
		key: "ride",
		name: "Ride",
		shortName: "Ride",
		gmMidi: 51,
		staffKey: "f/5",
		notehead: "x",
		shortcut: "d",
	},
	{
		key: "ride2",
		name: "Ride 2",
		shortName: "Ride 2",
		gmMidi: 59,
		staffKey: "f/5",
		notehead: "x",
		shortcut: "w",
	},
	{
		key: "bell",
		name: "Ride Bell",
		shortName: "Bell",
		gmMidi: 53,
		staffKey: "f/5",
		notehead: "x",
		shortcut: "b",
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
 * A kit has more pads than any one staff shows, and picks its own note number
 * for each. General MIDI names both 41 and 43 "floor tom", and a kit that chose
 * the other one would otherwise drop every floor tom hit on the floor. Aliasing
 * on the way in keeps `DRUMS` canonical, so playback and MusicXML export still
 * emit the GM numbers a reader expects.
 *
 * Measured on an Alesis Nitro Max: 40, 43 and 44. The rest are the standard GM
 * percussion names for voices the staff collapses, and are unverified against
 * hardware.
 */
const DEVICE_NOTE_ALIASES: Record<number, DrumKey> = {
	41: "floortom",
	43: "floortom", // High Floor Tom — DRUMS carries 41, the low one
	44: "hihat", // Pedal Hi-Hat, notated as a closed hat
	47: "tom2", // Low-Mid Tom
	50: "tom1", // High Tom
	54: "splash", // Tambourine shares the number on some kits
	56: "bell", // Cowbell
	58: "crash2", // Vibraslap? No: splash/China territory on many kits
	60: "bell", // Hi Bongo
	61: "bell", // Low Bongo
	62: "crossstick", // Mute Hi Conga
	63: "openhat", // Open Hi Conga
	64: "rimshot", // Low Conga
	65: "tom1", // High Timbale
	66: "tom2", // Low Timbale
	67: "bell", // High Agogo
	68: "bell", // Low Agogo
	69: "splash", // Cabasa
	70: "splash", // Maracas
	71: "splash", // Short Whistle
	72: "splash", // Long Whistle
	73: "ride", // Short Guiro
	74: "ride", // Long Guiro
	75: "bell", // Claves
	76: "bell", // Hi Wood Block
	77: "bell", // Low Wood Block
	78: "crossstick", // Mute Cuica
	79: "openhat", // Open Cuica
	80: "crossstick", // Mute Triangle
	81: "bell", // Open Triangle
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
