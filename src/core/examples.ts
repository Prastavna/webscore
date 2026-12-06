// Built-in example scores demonstrating each instrument type.

import { getDrum, getInstrument } from "./instruments";
import { stavesForInstrument } from "./migrate";
import {
	type DrumKey,
	type Duration,
	type NotePitch,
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

/** "C4" = 60, "F#3", "Bb2" ... */
function midi(name: string): number {
	const m = /^([A-G])([#b]?)(-?\d)$/.exec(name);
	if (!m) throw new Error(`Bad note name: ${name}`);
	const alter = m[2] === "#" ? 1 : m[2] === "b" ? -1 : 0;
	return (Number(m[3]) + 1) * 12 + LETTER_SEMITONE[m[1]] + alter;
}

type Spec = string; // "E4:q", "E4+B3:q" (chord), "r:h", "D5:h." (dotted)

function parseSpec(spec: Spec): ScoreEvent {
	const [names, durRaw] = spec.split(":");
	const dotted = durRaw.endsWith(".");
	const duration = (dotted ? durRaw.slice(0, -1) : durRaw) as Duration;
	if (names === "r") {
		return { id: newId(), duration, dotted, rest: true, notes: [] };
	}
	const notes: NotePitch[] = names.split("+").map((n) => ({ midi: midi(n) }));
	return { id: newId(), duration, dotted, rest: false, notes };
}

function drumSpec(spec: string): ScoreEvent {
	const [names, durRaw] = spec.split(":");
	const dotted = durRaw.endsWith(".");
	const duration = (dotted ? durRaw.slice(0, -1) : durRaw) as Duration;
	if (names === "r") {
		return { id: newId(), duration, dotted, rest: true, notes: [] };
	}
	const notes: NotePitch[] = names.split("+").map((key) => {
		const d = getDrum(key as DrumKey);
		return { midi: d.gmMidi, drum: d.key };
	});
	return { id: newId(), duration, dotted, rest: false, notes };
}

function makePart(
	instrumentId: string,
	name: string,
	specs: Spec[],
	parser: (s: Spec) => ScoreEvent = parseSpec,
) {
	const instr = getInstrument(instrumentId);
	const events = specs.map(parser);
	if (instr.strings) {
		for (const e of events) {
			const used: number[] = [];
			for (const n of e.notes) {
				const pos = findStringFret(n.midi, instr.strings, used);
				if (pos) {
					n.string = pos.string;
					n.fret = pos.fret;
					used.push(pos.string);
				}
			}
		}
	}
	const staves = stavesForInstrument(instrumentId);
	staves[0].events = events;
	return { id: newId(), instrumentId, name, staves };
}

export interface ExampleDef {
	id: string;
	name: string;
	build: () => Score;
}

function odeToJoy(): Score {
	const melody = [
		"E4:q",
		"E4:q",
		"F4:q",
		"G4:q",
		"G4:q",
		"F4:q",
		"E4:q",
		"D4:q",
		"C4:q",
		"C4:q",
		"D4:q",
		"E4:q",
		"E4:q.",
		"D4:8",
		"D4:h",
		"E4:q",
		"E4:q",
		"F4:q",
		"G4:q",
		"G4:q",
		"F4:q",
		"E4:q",
		"D4:q",
		"C4:q",
		"C4:q",
		"D4:q",
		"E4:q",
		"D4:q.",
		"C4:8",
		"C4:h",
	];
	return {
		title: "Ode to Joy",
		composer: "L. van Beethoven",
		tempo: 120,
		timeSig: { beats: 4, beatValue: 4 },
		keyFifths: 0,
		parts: [makePart("piano", "Piano", melody)],
	};
}

function amazingGrace(): Score {
	const melody = [
		"r:h",
		"D4:q",
		"G4:h",
		"B4:8",
		"G4:8",
		"B4:h",
		"A4:q",
		"G4:h",
		"E4:q",
		"D4:h",
		"D4:q",
		"G4:h",
		"B4:8",
		"G4:8",
		"B4:h",
		"A4:q",
		"D5:h.",
		"B4:h",
		"G4:q",
		"E4:h",
		"G4:8",
		"E4:8",
		"D4:h.",
		"G4:h",
		"B4:8",
		"G4:8",
		"B4:h",
		"A4:q",
		"G4:h.",
	];
	return {
		title: "Amazing Grace",
		composer: "Traditional",
		tempo: 90,
		timeSig: { beats: 3, beatValue: 4 },
		keyFifths: 1,
		parts: [makePart("guitar", "Guitar", melody)],
	};
}

function twelveBarBlues(): Score {
	// One bar of boogie per chord root, 12-bar form in E.
	const boogie = (
		root: string,
		third: string,
		fifth: string,
		sixth: string,
	) => [`${root}:q`, `${third}:q`, `${fifth}:q`, `${sixth}:q`];
	const E = boogie("E2", "G#2", "B2", "C#3");
	const A = boogie("A2", "C#3", "E3", "F#3");
	const B = boogie("B2", "D#3", "F#3", "G#3");
	const bass = [
		...E,
		...E,
		...E,
		...E,
		...A,
		...A,
		...E,
		...E,
		...B,
		...A,
		...E,
		...B,
	];

	const strum = (chord: string) => [
		`${chord}:q`,
		`${chord}:q`,
		`${chord}:q`,
		`${chord}:q`,
	];
	const E5 = strum("E3+B3");
	const A5 = strum("A3+E4");
	const B5 = strum("B3+F#4");
	const guitar = [
		...E5,
		...E5,
		...E5,
		...E5,
		...A5,
		...A5,
		...E5,
		...E5,
		...B5,
		...A5,
		...E5,
		...B5,
	];

	const beat = [
		"kick+hihat:q",
		"snare+hihat:q",
		"kick+hihat:q",
		"snare+hihat:q",
	];
	const lastBar = [
		"crash+kick:q",
		"snare+hihat:q",
		"kick+hihat:q",
		"snare+hihat:q",
	];
	const drums = [...Array.from({ length: 11 }, () => beat).flat(), ...lastBar];

	return {
		title: "12-Bar Blues in E",
		composer: "Traditional",
		tempo: 100,
		timeSig: { beats: 4, beatValue: 4 },
		keyFifths: 4,
		parts: [
			makePart("guitar", "Guitar", guitar),
			makePart("bass", "Bass Guitar", bass),
			makePart("drums", "Drum Kit", drums, drumSpec),
		],
	};
}

function rockBeat(): Score {
	const bar = [
		"kick+hihat:8",
		"hihat:8",
		"snare+hihat:8",
		"hihat:8",
		"kick+hihat:8",
		"kick+hihat:8",
		"snare+hihat:8",
		"hihat:8",
	];
	const fillBar = [
		"kick+hihat:8",
		"hihat:8",
		"snare+hihat:8",
		"hihat:8",
		"snare:8",
		"tom1:8",
		"tom2:8",
		"floortom:8",
	];
	const endBar = ["crash+kick:q", "r:q", "snare:q", "r:q"];
	return {
		title: "Basic Rock Beat",
		composer: "",
		tempo: 110,
		timeSig: { beats: 4, beatValue: 4 },
		keyFifths: 0,
		parts: [
			makePart(
				"drums",
				"Drum Kit",
				[...bar, ...bar, ...fillBar, ...endBar],
				drumSpec,
			),
		],
	};
}

function begginStyleJam(): Score {
	// Same harmonic territory as Måneskin's "Beggin'" (Bm–D–A–E stomp at
	// ~134 BPM) with an ORIGINAL melody and lines — the real melody is
	// copyrighted, so this is a style study, not a transcription.

	// Guitar: off-beat chord stabs, one chord per bar.
	const stab = (chord: string) => [
		`r:8`,
		`${chord}:8`,
		`r:8`,
		`${chord}:8`,
		`r:8`,
		`${chord}:8`,
		`${chord}:q`,
	];
	const Bm = stab("B3+D4+F#4");
	const D = stab("A3+D4+F#4");
	const A = stab("A3+C#4+E4");
	const E = stab("G#3+B3+E4");
	const guitar = [...Bm, ...D, ...A, ...E, ...Bm, ...D, ...A, ...E];

	// Bass: root/octave/fifth eighth-note groove, one bar per chord.
	const groove = (r: string, o: string, f: string) => [
		`${r}:8`,
		`${r}:8`,
		`${o}:8`,
		`${r}:8`,
		`${f}:8`,
		`${r}:8`,
		`${o}:8`,
		`${f}:8`,
	];
	const bass = [
		...groove("B1", "B2", "F#2"),
		...groove("D2", "D3", "A2"),
		...groove("A1", "A2", "E2"),
		...groove("E2", "E3", "B2"),
		...groove("B1", "B2", "F#2"),
		...groove("D2", "D3", "A2"),
		...groove("A1", "A2", "E2"),
		...groove("E2", "E3", "B2"),
	];

	// Original hook in B minor pentatonic (not the Beggin' melody).
	const hook = [
		"B4:8",
		"D5:8",
		"B4:q",
		"F#4:8",
		"A4:8",
		"F#4:q",
		"D5:q",
		"D5:8",
		"C#5:8",
		"A4:h",
		"A4:8",
		"C#5:8",
		"A4:q",
		"E4:8",
		"A4:8",
		"E4:q",
		"E5:q",
		"D5:8",
		"B4:8",
		"B4:h",
		"B4:8",
		"D5:8",
		"B4:q",
		"F#4:8",
		"A4:8",
		"F#4:q",
		"D5:q",
		"D5:8",
		"C#5:8",
		"A4:h",
		"A4:8",
		"C#5:8",
		"E5:q",
		"E5:8",
		"D5:8",
		"C#5:q",
		"B4:w",
	];

	// Stomping beat: kick on every quarter, snare on 2 and 4, eighth hats.
	const stomp = [
		"kick+hihat:8",
		"hihat:8",
		"snare+kick+hihat:8",
		"hihat:8",
		"kick+hihat:8",
		"hihat:8",
		"snare+kick+hihat:8",
		"hihat:8",
	];
	const stompCrash = [
		"crash+kick:8",
		"hihat:8",
		"snare+kick+hihat:8",
		"hihat:8",
		"kick+hihat:8",
		"hihat:8",
		"snare+kick+hihat:8",
		"hihat:8",
	];
	const drums = [
		...stompCrash,
		...stomp,
		...stomp,
		...stomp,
		...stompCrash,
		...stomp,
		...stomp,
		...stomp,
	];

	return {
		title: "Beggin'-Style Jam (B minor)",
		composer: "Original, in the style of Måneskin",
		tempo: 134,
		timeSig: { beats: 4, beatValue: 4 },
		keyFifths: 2,
		parts: [
			makePart("piano", "Lead", hook),
			makePart("guitar", "Guitar", guitar),
			makePart("bass", "Bass Guitar", bass),
			makePart("drums", "Drum Kit", drums, drumSpec),
		],
	};
}

export const EXAMPLES: ExampleDef[] = [
	{
		id: "beggin-style",
		name: "Beggin'-Style Jam (full band)",
		build: begginStyleJam,
	},
	{ id: "ode-to-joy", name: "Ode to Joy (piano)", build: odeToJoy },
	{ id: "amazing-grace", name: "Amazing Grace (guitar)", build: amazingGrace },
	{
		id: "twelve-bar-blues",
		name: "12-Bar Blues (band)",
		build: twelveBarBlues,
	},
	{ id: "rock-beat", name: "Basic Rock Beat (drums)", build: rockBeat },
];
