// Which voice a part is actually heard in.
//
// `InstrumentDef` says what a part *is* — its clef, its range, the staff it is
// written on. That is a fact about the music and never changes. A kit says what
// it *sounds like*, which is a choice: the same guitar part is a nylon-string
// ballad or an overdriven riff depending only on what is loaded to play it.
// Keeping the two apart is what lets the sound be changed without touching a
// note, and what keeps a score readable on a machine that never loads a sample.
//
// Everything here is data. Loading and playing live in `core/soundbank.ts`; the
// separation matters because this table is imported by the UI, which should be
// able to list and describe kits without pulling in an audio engine.

import { type PlaybackKind, getInstrument } from "./instruments";
import type { DrumKey } from "./model";

/**
 * Where a kit's sound comes from.
 *
 * `builtin` is the hand-written Web Audio synth in `core/playback.ts` — no
 * download, no network, always available. The rest are sampled and arrive over
 * the wire the first time they are asked for.
 */
export type KitSource =
	/** The synthesized voice the player has always had. */
	| { engine: "builtin" }
	/**
	 * A General MIDI program from Benjamin Gleitzman's pre-rendered soundfonts.
	 * `instrument` is the GM program's snake_case name.
	 */
	| { engine: "soundfont"; instrument: string }
	/** One of smplr's curated drum machines, by folder name. */
	| { engine: "drum-machine"; machine: string }
	/** A machine from the Synthabuse collection, which smplr indexes by id. */
	| { engine: "drum-abuse"; machine: string };

export interface KitDef {
	id: string;
	/** Shown in the picker. Short enough to read in a narrow rail. */
	name: string;
	/** One line on what it sounds like, shown under the picker. */
	blurb: string;
	/** Instrument ids this kit can voice. */
	instruments: string[];
	source: KitSource;
	/**
	 * Roughly what the first play costs to download, in MB. Zero for the
	 * built-in synth. Shown before the fetch, because a kit that quietly pulls
	 * three megabytes on a metered connection should have said so first.
	 */
	weightMb: number;
	/**
	 * The General MIDI program this kit stands for, numbered from one, or
	 * undefined to keep the instrument's own. Exports follow it, so a part
	 * played here as a nylon string opens as a nylon string in a DAW.
	 */
	gmProgram?: number;
	/**
	 * Which sample each drum voice is struck with.
	 *
	 * Only drum kits carry it, and it is deliberately partial: a machine with no
	 * pad for the ride bell or the china simply omits it, and that voice falls
	 * back to the built-in synth rather than playing silence. Machines disagree
	 * about names and about how many toms they have — the TR-909 has exactly
	 * one, so all three tom voices land on it. Adding a kit means checking every
	 * entry actually sounds, not just that the name is spelled right: smplr
	 * numbers a machine's samples from MIDI 36 upward, so on a set of more than
	 * 92 the last names resolve past 127 and play silence.
	 */
	drumVoices?: Partial<Record<DrumKey, string>>;
}

/** The kit every instrument falls back to: synthesized, offline, instant. */
export const BUILTIN_KIT_ID = "builtin";

const ALL_INSTRUMENTS = [
	"guitar",
	"bass",
	"bass5",
	"ukulele",
	"piano",
	"voice",
	"violin",
	"flute",
	"drums",
];

/**
 * A soundfont kit, which is nearly all of them.
 *
 * The weights are the measured size of the FluidR3_GM mp3 bundle for that
 * program, rounded to a tenth — near enough to warn with, and wrong by less
 * than the variation between connections.
 */
function sf(
	id: string,
	name: string,
	instrument: string,
	gmProgram: number,
	instruments: string[],
	weightMb: number,
	blurb: string,
): KitDef {
	return {
		id,
		name,
		blurb,
		instruments,
		source: { engine: "soundfont", instrument },
		weightMb,
		gmProgram,
	};
}

const GUITAR = ["guitar", "ukulele"];
const BASS = ["bass", "bass5"];
const PIANO = ["piano"];
const VIOLIN = ["violin"];
const FLUTE = ["flute"];
const VOICE = ["voice"];

/**
 * Drum voices on the machines whose sample names happen to agree, which is
 * most of the ones that spell "hi-hat" out in full.
 */
const HYPHENATED_HATS = {
	hihat: "hihat-closed",
	openhat: "hihat-open",
} as const;

export const KITS: KitDef[] = [
	{
		id: BUILTIN_KIT_ID,
		name: "Built-in",
		blurb: "Synthesized in the browser. Nothing to download, always ready.",
		instruments: ALL_INSTRUMENTS,
		source: { engine: "builtin" },
		weightMb: 0,
	},

	// ----- guitar -----
	sf(
		"gtr-nylon",
		"Nylon Acoustic",
		"acoustic_guitar_nylon",
		25,
		GUITAR,
		1.8,
		"Classical strings — soft attack, warm and close.",
	),
	sf(
		"gtr-steel",
		"Steel Acoustic",
		"acoustic_guitar_steel",
		26,
		GUITAR,
		1.9,
		"Bright dreadnought, the default strummed sound.",
	),
	sf(
		"gtr-clean",
		"Clean Electric",
		"electric_guitar_clean",
		28,
		GUITAR,
		2.0,
		"Undriven single-coil through a clean amp.",
	),
	sf(
		"gtr-jazz",
		"Jazz Electric",
		"electric_guitar_jazz",
		27,
		GUITAR,
		2.2,
		"Hollow-body with the tone rolled back.",
	),
	sf(
		"gtr-muted",
		"Muted Electric",
		"electric_guitar_muted",
		29,
		GUITAR,
		1.6,
		"Palm-muted and percussive; rings for almost nothing.",
	),
	sf(
		"gtr-overdrive",
		"Overdrive",
		"overdriven_guitar",
		30,
		GUITAR,
		2.8,
		"Pushed amp — sustains, but still tracks picking.",
	),
	sf(
		"gtr-distortion",
		"Distortion",
		"distortion_guitar",
		31,
		GUITAR,
		2.8,
		"Saturated and compressed. Chords smear; single notes sing.",
	),

	// ----- bass -----
	sf(
		"bass-finger",
		"Fingered Electric",
		"electric_bass_finger",
		34,
		BASS,
		1.9,
		"Round and even, the workhorse bass.",
	),
	sf(
		"bass-pick",
		"Picked Electric",
		"electric_bass_pick",
		35,
		BASS,
		2.0,
		"Harder attack, more string noise, cuts through a mix.",
	),
	sf(
		"bass-upright",
		"Upright",
		"acoustic_bass",
		33,
		BASS,
		1.9,
		"Double bass, plucked. Woody and short.",
	),
	sf(
		"bass-fretless",
		"Fretless",
		"fretless_bass",
		36,
		BASS,
		2.0,
		"Singing and vocal, with no fret buzz to stop the note.",
	),
	sf(
		"bass-slap",
		"Slap",
		"slap_bass_1",
		37,
		BASS,
		1.8,
		"Thumbed and popped — all transient.",
	),
	sf(
		"bass-synth",
		"Synth Bass",
		"synth_bass_1",
		39,
		BASS,
		1.9,
		"Analog-style, sub-heavy, no acoustic body at all.",
	),

	// ----- piano and keys -----
	sf(
		"keys-grand",
		"Concert Grand",
		"acoustic_grand_piano",
		1,
		PIANO,
		2.5,
		"Full-size grand, lid up. The reference piano.",
	),
	sf(
		"keys-bright",
		"Bright Upright",
		"bright_acoustic_piano",
		2,
		PIANO,
		2.5,
		"Harder hammers and more edge; carries over a band.",
	),
	sf(
		"keys-rhodes",
		"Electric Rhodes",
		"electric_piano_1",
		5,
		PIANO,
		2.1,
		"Tine piano — bell-like on top, soft underneath.",
	),
	sf(
		"keys-fm",
		"Electric FM",
		"electric_piano_2",
		6,
		PIANO,
		2.4,
		"Glassy digital electric piano.",
	),
	sf(
		"keys-harpsichord",
		"Harpsichord",
		"harpsichord",
		7,
		PIANO,
		2.2,
		"Plucked, unvarying, no dynamics to speak of.",
	),
	sf(
		"keys-organ",
		"Drawbar Organ",
		"drawbar_organ",
		17,
		PIANO,
		2.4,
		"Tonewheel organ. Holds a note forever, so write rests.",
	),

	// ----- violin and strings -----
	sf(
		"str-violin",
		"Solo Violin",
		"violin",
		41,
		VIOLIN,
		2.7,
		"One player, bowed and exposed.",
	),
	sf(
		"str-cello",
		"Cello",
		"cello",
		43,
		VIOLIN,
		2.9,
		"Cello samples at the written pitch — darker and thicker than a violin.",
	),
	sf(
		"str-ensemble",
		"String Ensemble",
		"string_ensemble_1",
		49,
		VIOLIN,
		2.7,
		"A whole section, slow to speak.",
	),
	sf(
		"str-tremolo",
		"Tremolo Strings",
		"tremolo_strings",
		45,
		VIOLIN,
		2.7,
		"Bowed fast on one pitch. Tension, not melody.",
	),
	sf(
		"str-pizzicato",
		"Pizzicato",
		"pizzicato_strings",
		46,
		VIOLIN,
		1.9,
		"Plucked rather than bowed — short, dry, rhythmic.",
	),

	// ----- flute and winds -----
	sf(
		"wind-flute",
		"Concert Flute",
		"flute",
		74,
		FLUTE,
		2.8,
		"Orchestral flute with the breath left in.",
	),
	sf(
		"wind-piccolo",
		"Piccolo",
		"piccolo",
		73,
		FLUTE,
		2.8,
		"An octave up and twice as loud.",
	),
	sf(
		"wind-recorder",
		"Recorder",
		"recorder",
		75,
		FLUTE,
		2.3,
		"Pure and toneless, almost a sine.",
	),
	sf(
		"wind-panflute",
		"Pan Flute",
		"pan_flute",
		76,
		FLUTE,
		2.8,
		"Breathy and hollow, with a slow attack.",
	),
	sf(
		"wind-clarinet",
		"Clarinet",
		"clarinet",
		72,
		FLUTE,
		2.8,
		"Woody and round; the low register is the point.",
	),
	sf(
		"wind-oboe",
		"Oboe",
		"oboe",
		69,
		FLUTE,
		2.7,
		"Reedy and nasal, impossible to bury.",
	),
	sf(
		"wind-sax",
		"Alto Sax",
		"alto_sax",
		66,
		FLUTE,
		2.5,
		"Reed with a bite. Nothing like a flute, and that is the point.",
	),
	sf(
		"voice-choir",
		"Choir",
		"choir_aahs",
		53,
		VOICE,
		1.6,
		"An 'aah' ensemble, for a vocal line that needs a body.",
	),
	sf(
		"voice-oohs",
		"Voice Oohs",
		"voice_oohs",
		54,
		VOICE,
		1.4,
		"Rounded and wordless; the classic pad under a melody.",
	),

	// ----- drum kits -----
	{
		id: "drum-lm2",
		name: "LinnDrum LM-2",
		blurb:
			"Sampled real drums, 1982. The closest thing here to an acoustic kit.",
		instruments: ["drums"],
		source: { engine: "drum-machine", machine: "LM-2" },
		weightMb: 0.5,
		drumVoices: {
			kick: "kick",
			snare: "snare-m",
			hihat: "hhclosed",
			openhat: "hhopen",
			tom1: "tom-h",
			tom2: "tom-m",
			floortom: "tom-l",
			crash: "crash",
			ride: "ride",
		},
	},
	{
		id: "drum-808",
		name: "Roland TR-808",
		blurb:
			"Analog and synthetic — long booming kick, thin snap of a snare. " +
			"One tom sample serves all three.",
		instruments: ["drums"],
		// The Synthabuse 808 rather than smplr's curated one, which ships 116
		// samples: see the note on `drumVoices` about the sixteenth-sample limit.
		source: { engine: "drum-abuse", machine: "roland-tr-808" },
		weightMb: 0.8,
		drumVoices: {
			kick: "Kick",
			snare: "Snare",
			hihat: "Hi-Hat Closed",
			openhat: "Hi-Hat Open",
			tom1: "Tom",
			tom2: "Tom",
			floortom: "Tom",
			crash: "Ride",
			ride: "Ride",
		},
	},
	{
		id: "drum-909",
		name: "Roland TR-909",
		blurb: "Analog drums, sampled cymbals. One tom sample serves all three.",
		instruments: ["drums"],
		source: { engine: "drum-abuse", machine: "roland-tr-909" },
		weightMb: 1.0,
		drumVoices: {
			kick: "Kick",
			snare: "Snare",
			hihat: "Hi-Hat Closed",
			openhat: "Hi-Hat Open",
			tom1: "Tom",
			tom2: "Tom",
			floortom: "Tom",
			crash: "Crash",
			ride: "Ride",
		},
	},
	{
		id: "drum-rz1",
		name: "Casio RZ-1",
		blurb: "Lo-fi sampled kit — 8-bit, gritty, and complete.",
		instruments: ["drums"],
		source: { engine: "drum-machine", machine: "Casio-RZ1" },
		weightMb: 0.2,
		drumVoices: {
			kick: "kick",
			snare: "snare",
			...HYPHENATED_HATS,
			tom1: "tom-1",
			tom2: "tom-2",
			floortom: "tom-3",
			crash: "crash",
			ride: "ride",
		},
	},
	{
		id: "drum-cr8000",
		name: "Roland CR-8000",
		blurb: "Preset-box analog. Two toms, one cymbal, no ride to speak of.",
		instruments: ["drums"],
		source: { engine: "drum-machine", machine: "Roland CR-8000" },
		weightMb: 0.2,
		drumVoices: {
			kick: "kick",
			snare: "snare",
			...HYPHENATED_HATS,
			tom1: "tom-high",
			tom2: "tom-high",
			floortom: "tom-low",
			crash: "cymball",
			ride: "cymball",
		},
	},
	{
		id: "drum-mfb512",
		name: "MFB-512",
		blurb: "Spare German analog box. Dry, clicky, and very short.",
		instruments: ["drums"],
		source: { engine: "drum-machine", machine: "MFB-512" },
		weightMb: 0.2,
		drumVoices: {
			kick: "kick",
			snare: "snare",
			...HYPHENATED_HATS,
			tom1: "tom-hi",
			tom2: "tom-mid",
			floortom: "tom-low",
			crash: "cymbal",
			ride: "cymbal",
		},
	},
];

const BY_ID = new Map(KITS.map((kit) => [kit.id, kit]));

/** An unknown id — a kit removed since the score was saved — plays built-in. */
export function getKit(id: string | undefined): KitDef {
	return (id && BY_ID.get(id)) || (BY_ID.get(BUILTIN_KIT_ID) as KitDef);
}

/** Every kit that can voice this instrument, built-in first. */
export function kitsFor(instrumentId: string): KitDef[] {
	return KITS.filter((kit) => kit.instruments.includes(instrumentId));
}

/** Whether a kit is one this instrument can actually be played with. */
export function kitFits(kitId: string, instrumentId: string): boolean {
	return getKit(kitId).instruments.includes(instrumentId);
}

/**
 * What a part is played with: its kit, plus the synth voice to fall back on
 * when that kit is not loaded.
 *
 * The two travel together because every note needs both — the kit is what it
 * should sound like, the kind is what it will sound like until the samples
 * arrive, and nothing that plays a note ever wants one without the other.
 */
export interface Voice {
	kind: PlaybackKind;
	kitId: string;
}

export function voiceFor(instrumentId: string, kitId?: string): Voice {
	const instrument = getInstrument(instrumentId);
	return {
		kind: instrument.playback,
		kitId: kitFits(kitId ?? "", instrumentId)
			? (kitId as string)
			: BUILTIN_KIT_ID,
	};
}

/**
 * The General MIDI program a part should be announced as, kit included.
 *
 * Playback to a module and both exports go through here, so a part switched to
 * an upright bass leaves as an upright bass rather than as whatever the
 * instrument table happened to name first.
 */
export function programFor(instrumentId: string, kitId?: string): number {
	const instrument = getInstrument(instrumentId);
	if (instrument.playback === "drums") return instrument.midiProgram;
	return getKit(kitId).gmProgram ?? instrument.midiProgram;
}
