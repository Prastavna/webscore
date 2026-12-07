// MusicXML export tests.
//
// Import is not covered here: `importMusicXml` drives a DOMParser, which this
// Node test environment does not provide, and the project carries no DOM shim.
import { describe, expect, it } from "vite-plus/test";

import type { Clef, Score, ScoreEvent, Staff } from "./model";
import {
	clefFromSign,
	exportMusicXml,
	guessInstrument,
	importedStaffNumber,
	transposeXmlParts,
	writtenTransposeFromXml,
} from "./musicxml";
import { toSoundingMidi } from "./pitch";

function staff(
	id: string,
	clef: Clef,
	events: ScoreEvent[],
	voices?: ScoreEvent[][],
): Staff {
	return voices ? { id, clef, events, voices } : { id, clef, events };
}

function event(
	id: string,
	duration: ScoreEvent["duration"],
	midi?: number,
): ScoreEvent {
	return {
		id,
		duration,
		dotted: false,
		rest: midi === undefined,
		notes: midi === undefined ? [] : [{ midi }],
	};
}

function score(parts: Score["parts"]): Score {
	return {
		title: "Export Test",
		composer: "A. Tester",
		tempo: 120,
		timeSig: { beats: 4, beatValue: 4 },
		keyFifths: 0,
		parts,
	};
}

describe("musicxml grand staff export", () => {
	it("writes two staves, both clefs and a backup between them", () => {
		const xml = exportMusicXml(
			score([
				{
					id: "part-piano",
					instrumentId: "piano",
					name: "Piano",
					staves: [
						staff("upper", "treble", [event("upper-note", "w", 72)]),
						staff("lower", "bass", [event("lower-note", "w", 48)]),
					],
				},
			]),
		);
		expect(xml).toContain("<staves>2</staves>");
		expect(xml).toContain(
			'<clef number="1"><sign>G</sign><line>2</line></clef>',
		);
		expect(xml).toContain(
			'<clef number="2"><sign>F</sign><line>4</line></clef>',
		);
		expect(xml).toContain("<staff>1</staff>");
		expect(xml).toContain("<staff>2</staff>");
		const backup = xml.indexOf("<backup><duration>1920</duration></backup>");
		expect(backup).toBeGreaterThan(-1);
		expect(xml.indexOf("<staff>1</staff>")).toBeLessThan(backup);
		expect(xml.indexOf("<staff>2</staff>")).toBeGreaterThan(backup);
	});

	it("pads a short staff rather than adding a measure", () => {
		const xml = exportMusicXml(
			score([
				{
					id: "part-piano",
					instrumentId: "piano",
					name: "Piano",
					staves: [
						staff("upper", "treble", [event("upper-note", "q", 72)]),
						staff("lower", "bass", []),
					],
				},
			]),
		);
		expect(xml.match(/<measure number=/g)).toHaveLength(1);
		// The upper staff gets a dotted half rest, the empty lower a whole rest.
		expect(xml).toContain("<rest/><duration>1440</duration>");
		expect(xml).toContain("<rest/><duration>1920</duration>");
	});
});

describe("musicxml voices export", () => {
	it("writes each voice with its number and a backup between them", () => {
		const xml = exportMusicXml(
			score([
				{
					id: "part-voice",
					instrumentId: "flute",
					name: "Flute",
					staves: [
						staff(
							"flute-staff",
							"treble",
							[event("voice-one", "w", 72)],
							[[event("voice-two", "w", 64)]],
						),
					],
				},
			]),
		);

		expect(xml).toContain("<voice>1</voice>");
		expect(xml).toContain("<voice>2</voice>");
		const backup = xml.indexOf("<backup><duration>1920</duration></backup>");
		expect(backup).toBeGreaterThan(-1);
		expect(xml.indexOf("<voice>1</voice>")).toBeLessThan(backup);
		expect(xml.indexOf("<voice>2</voice>")).toBeGreaterThan(backup);
	});

	it("pairs a tie inside its voice instead of across voices", () => {
		const xml = exportMusicXml(
			score([
				{
					id: "part-voice",
					instrumentId: "flute",
					name: "Flute",
					staves: [
						staff(
							"flute-staff",
							"treble",
							[
								{ ...event("one-a", "q", 72), tieToNext: true },
								event("one-b", "q", 72),
							],
							[[event("two-a", "q", 72), event("two-b", "q", 72)]],
						),
					],
				},
			]),
		);

		// Only voice 1 wrote a tie; voice 2 has the same pitch twice but no tie,
		// so it must not inherit the stop.
		expect(xml.match(/<tie type="start"\/>/g)).toHaveLength(1);
		expect(xml.match(/<tie type="stop"\/>/g)).toHaveLength(1);
	});
});

describe("musicxml lyrics export", () => {
	it("writes syllables, verse numbers and melisma extenders", () => {
		const xml = exportMusicXml(
			score([
				{
					id: "part-voice",
					instrumentId: "voice",
					name: "Voice",
					staves: [
						staff("voice-staff", "treble", [
							{
								...event("syllable-1", "q", 60),
								lyrics: [
									{ text: "Hel &", verse: 1 },
									{ text: "Lo", verse: 2 },
								],
							},
							{
								...event("syllable-2", "q", 62),
								lyrics: [{ text: "lo", verse: 1, melisma: true }],
							},
						]),
					],
				},
			]),
		);
		expect(xml).toContain(
			'<lyric number="1"><syllabic>begin</syllabic>' +
				"<text>Hel &amp;</text></lyric>",
		);
		expect(xml).toContain(
			'<lyric number="2"><syllabic>single</syllabic>' +
				"<text>Lo</text></lyric>",
		);
		expect(xml).toContain(
			'<lyric number="1"><syllabic>end</syllabic>' +
				"<text>lo</text><extend/></lyric>",
		);
	});
});

describe("musicxml fretted export", () => {
	it("writes staff lines, per-string tuning and a capo", () => {
		const xml = exportMusicXml(
			score([
				{
					id: "part-guitar",
					instrumentId: "guitar",
					name: "Guitar",
					tuning: [64, 59, 55, 50, 45, 40],
					capo: 2,
					staves: [
						staff("guitar-staff", "treble", [
							{
								...event("tab-note", "q", 64),
								notes: [{ midi: 64, string: 1, fret: 0 }],
							},
						]),
					],
				},
			]),
		);
		expect(xml).toContain("<staff-lines>6</staff-lines>");
		expect(xml).toContain(
			'<staff-tuning line="1"><tuning-step>E</tuning-step>' +
				"<tuning-octave>2</tuning-octave></staff-tuning>",
		);
		expect(xml).toContain(
			'<staff-tuning line="6"><tuning-step>E</tuning-step>' +
				"<tuning-octave>4</tuning-octave></staff-tuning>",
		);
		expect(xml).toContain("<capo>2</capo>");
		expect(xml).toContain(
			"<technical><string>1</string><fret>0</fret></technical>",
		);
	});

	it("writes the guitar's written octave, not its sounding one", () => {
		const xml = exportMusicXml(
			score([
				{
					id: "part-guitar",
					instrumentId: "guitar",
					name: "Guitar",
					staves: [
						staff("guitar-staff", "treble", [
							{
								...event("middle-c", "q", 60),
								notes: [{ midi: 60, string: 2, fret: 1 }],
							},
						]),
					],
				},
			]),
		);
		// Sounding C4 is written C5 on a guitar staff.
		expect(xml).toContain("<step>C</step><octave>5</octave>");
	});
});

describe("musicxml drum export", () => {
	it("names the voice, carries its GM number and marks the notehead", () => {
		const xml = exportMusicXml(
			score([
				{
					id: "part-drums",
					instrumentId: "drums",
					name: "Drums",
					staves: [
						staff("drum-staff", "percussion", [
							{
								...event("crossstick", "q", 37),
								notes: [{ midi: 37, drum: "crossstick" }],
							},
						]),
					],
				},
			]),
		);
		expect(xml).toContain(
			'<score-instrument id="P1-I1">' +
				"<instrument-name>Cross-Stick</instrument-name>" +
				"</score-instrument>",
		);
		expect(xml).toContain(
			'<midi-instrument id="P1-I1">' +
				"<midi-unpitched>38</midi-unpitched>" +
				"</midi-instrument>",
		);
		expect(xml).toContain('<instrument id="P1-I1"/>');
		expect(xml).toContain(
			"<unpitched><display-step>C</display-step>" +
				"<display-octave>5</display-octave></unpitched>",
		);
		expect(xml).toContain("<notehead>x</notehead>");
	});
});

const STEP_SEMITONE: Record<string, number> = {
	C: 0,
	D: 2,
	E: 4,
	F: 5,
	G: 7,
	A: 9,
	B: 11,
};

/** The first written pitch in an exported file, read the way a parser would. */
function firstWrittenMidi(xml: string): number {
	const match =
		/<pitch><step>([A-G])<\/step>(?:<alter>(-?\d+)<\/alter>)?<octave>(-?\d+)<\/octave><\/pitch>/.exec(
			xml,
		);
	if (!match) throw new Error("no pitched note in the export");
	return (
		(Number(match[3]) + 1) * 12 +
		STEP_SEMITONE[match[1]] +
		Number(match[2] ?? 0)
	);
}

/** The sounding -> written offset the first `<transpose>` element states. */
function firstTranspose(xml: string): number {
	const element = /<transpose>([\s\S]*?)<\/transpose>/.exec(xml);
	if (!element) return 0;
	const chromatic = /<chromatic>(-?\d+)<\/chromatic>/.exec(element[1]);
	const octave = /<octave-change>(-?\d+)<\/octave-change>/.exec(element[1]);
	return writtenTransposeFromXml(
		Number(chromatic?.[1] ?? 0),
		Number(octave?.[1] ?? 0),
	);
}

describe("musicxml transposition export", () => {
	it("writes a Bb clarinet a major second up with a -2 transpose", () => {
		const xml = exportMusicXml(
			score([
				{
					id: "part-clarinet",
					instrumentId: "clarinet",
					name: "Clarinet in B♭",
					staves: [
						staff("clarinet-staff", "treble", [event("written-c", "q", 60)]),
					],
				},
			]),
		);
		// Sounding C4 is written D4 for a Bb clarinet.
		expect(firstWrittenMidi(xml)).toBe(62);
		expect(firstTranspose(xml)).toBe(2);
		expect(xml).toContain("<transpose><chromatic>-2</chromatic></transpose>");
		// Concert C major is written as D major on a Bb part.
		expect(xml).toContain("<key><fifths>2</fifths></key>");
	});

	it("round-trips the exported written pitch back to sounding", () => {
		const xml = exportMusicXml(
			score([
				{
					id: "part-clarinet",
					instrumentId: "clarinet",
					name: "Clarinet in B♭",
					staves: [
						staff("clarinet-staff", "treble", [event("written-c", "q", 60)]),
					],
				},
			]),
		);
		// This is what import does with the file: written pitch minus the
		// offset the `<transpose>` element states.
		const sounding = toSoundingMidi(firstWrittenMidi(xml), firstTranspose(xml));
		expect(sounding).toBe(60);
	});

	it("writes an octave as octave-change, not twelve chromatic steps", () => {
		const xml = exportMusicXml(
			score([
				{
					id: "part-bass",
					instrumentId: "doublebass",
					name: "Double Bass",
					staves: [staff("bass-staff", "bass", [event("written-e", "q", 40)])],
				},
			]),
		);
		// Sounding E2 is written E3, an octave up.
		expect(firstWrittenMidi(xml)).toBe(52);
		expect(xml).toContain(
			"<transpose><octave-change>-1</octave-change></transpose>",
		);
		expect(firstTranspose(xml)).toBe(12);
	});

	it("uses an imported offset rather than the registry's", () => {
		const xml = exportMusicXml(
			score([
				{
					id: "part-clarinet",
					instrumentId: "clarinet",
					name: "Clarinet in B♭",
					writtenTranspose: 3,
					staves: [
						staff("clarinet-staff", "treble", [event("written-c", "q", 60)]),
					],
				},
			]),
		);
		expect(firstWrittenMidi(xml)).toBe(63);
		expect(xml).toContain("<transpose><chromatic>-3</chromatic></transpose>");
	});

	it("leaves concert-pitch parts without a transpose", () => {
		const xml = exportMusicXml(
			score([
				{
					id: "part-piano",
					instrumentId: "piano",
					name: "Piano",
					staves: [staff("piano-staff", "treble", [event("c", "q", 60)])],
				},
			]),
		);
		expect(xml).not.toContain("<transpose>");
	});

	it("splits offsets into the chromatic and octave pair MusicXML expects", () => {
		expect(transposeXmlParts(2)).toEqual({ chromatic: -2, octaveChange: 0 });
		expect(transposeXmlParts(9)).toEqual({ chromatic: -9, octaveChange: 0 });
		expect(transposeXmlParts(12)).toEqual({ chromatic: 0, octaveChange: -1 });
		expect(transposeXmlParts(14)).toEqual({ chromatic: -2, octaveChange: -1 });
		expect(transposeXmlParts(21)).toEqual({ chromatic: -9, octaveChange: -1 });
		expect(transposeXmlParts(-12)).toEqual({ chromatic: 0, octaveChange: 1 });
	});
});

describe("musicxml clef export", () => {
	it("writes alto and tenor C clefs", () => {
		const xml = exportMusicXml(
			score([
				{
					id: "part-viola",
					instrumentId: "viola",
					name: "Viola",
					staves: [staff("viola-staff", "alto", [event("c", "q", 60)])],
				},
				{
					id: "part-tenor",
					instrumentId: "cello",
					name: "Tenor",
					staves: [staff("tenor-staff", "tenor", [event("c", "q", 60)])],
				},
			]),
		);
		expect(xml).toContain("<clef><sign>C</sign><line>3</line></clef>");
		expect(xml).toContain("<clef><sign>C</sign><line>4</line></clef>");
	});
});

describe("musicxml ties, slurs and expression export", () => {
	it("writes a tie as both a performance tie and a notation", () => {
		const xml = exportMusicXml(
			score([
				{
					id: "part-clarinet",
					instrumentId: "clarinet",
					name: "Clarinet",
					staves: [
						staff("clarinet-staff", "treble", [
							{ ...event("tie-from", "q", 60), tieToNext: true },
							event("tie-to", "q", 60),
						]),
					],
				},
			]),
		);
		expect(xml).toContain('<tie type="start"/>');
		expect(xml).toContain('<tie type="stop"/>');
		expect(xml).toContain('<tied type="start"/>');
		expect(xml).toContain('<tied type="stop"/>');
		// One start on the first pitch and one stop on the continuation.
		expect(xml.match(/<tie type="start"\/>/g)).toHaveLength(1);
		expect(xml.match(/<tie type="stop"\/>/g)).toHaveLength(1);
	});

	it("writes the start of a tie whose next note is a different pitch", () => {
		const xml = exportMusicXml(
			score([
				{
					id: "part-piano",
					instrumentId: "piano",
					name: "Piano",
					staves: [
						staff("piano-staff", "treble", [
							{ ...event("tie-from", "q", 60), tieToNext: true },
							event("other-pitch", "q", 62),
						]),
					],
				},
			]),
		);
		expect(xml).toContain('<tie type="start"/>');
		expect(xml).not.toContain('<tie type="stop"/>');
	});

	it("writes slurs on the first note of the event", () => {
		const xml = exportMusicXml(
			score([
				{
					id: "part-violin",
					instrumentId: "violin",
					name: "Violin",
					staves: [
						staff("violin-staff", "treble", [
							{ ...event("slur-start", "q", 72), slurStart: true },
							{ ...event("slur-end", "q", 74), slurEnd: true },
						]),
					],
				},
			]),
		);
		expect(xml).toContain('<slur type="start" number="1"/>');
		expect(xml).toContain('<slur type="end" number="1"/>');
	});

	it("writes a dynamic direction and articulations", () => {
		const xml = exportMusicXml(
			score([
				{
					id: "part-voice",
					instrumentId: "voice",
					name: "Voice",
					staves: [
						staff("voice-staff", "treble", [
							{
								...event("marked", "q", 60),
								dynamic: "mf",
								articulations: ["staccato", "accent"],
							},
						]),
					],
				},
			]),
		);
		expect(xml).toContain(
			'<direction placement="below"><direction-type><dynamics>' +
				"<mf/></dynamics></direction-type></direction>",
		);
		expect(xml).toContain(
			"<notations><articulations>" +
				"<staccato/><accent/></articulations></notations>",
		);
	});

	it("writes marcato with MusicXML's strong-accent element", () => {
		const xml = exportMusicXml(
			score([
				{
					id: "part-voice",
					instrumentId: "voice",
					name: "Voice",
					staves: [
						staff("voice-staff", "treble", [
							{
								...event("marked", "q", 60),
								articulations: ["marcato"],
							},
						]),
					],
				},
			]),
		);
		expect(xml).toContain("<articulations><strong-accent/></articulations>");
	});
});

describe("musicxml clef and name import", () => {
	it("reads G, F and C clefs, including alto and tenor lines", () => {
		expect(clefFromSign("G", 2)).toBe("treble");
		expect(clefFromSign("F", 4)).toBe("bass");
		expect(clefFromSign("percussion")).toBe("percussion");
		expect(clefFromSign("C", 3)).toBe("alto");
		expect(clefFromSign("C", 4)).toBe("tenor");
		expect(clefFromSign("C")).toBe("alto");
	});

	it("recognises the transposing and string instruments by name", () => {
		expect(guessInstrument("Clarinet in Bb", false)).toBe("clarinet");
		expect(guessInstrument("Alto Saxophone", false)).toBe("altsax");
		expect(guessInstrument("Tenor Sax in Bb", false)).toBe("tenorsax");
		expect(guessInstrument("Horn in F", false)).toBe("horn");
		expect(guessInstrument("Trumpet in Bb", false)).toBe("trumpet");
		expect(guessInstrument("Viola", false)).toBe("viola");
		expect(guessInstrument("Violoncello", false)).toBe("cello");
		expect(guessInstrument("Double Bass", false)).toBe("doublebass");
		expect(guessInstrument("Marimba", false)).toBe("marimba");
	});
});

describe("musicxml bars and form export", () => {
	it("writes a pickup as implicit measure 0 and counts the next bar as 1", () => {
		const value = score([
			{
				id: "part-piano",
				instrumentId: "piano",
				name: "Piano",
				staves: [
					staff("piano-staff", "treble", [
						event("anacrusis", "q", 60),
						event("bar-one", "w", 62),
					]),
				],
			},
		]);
		value.pickup = 480;
		const xml = exportMusicXml(value);
		expect(xml).toContain('<measure number="0" implicit="yes">');
		expect(xml).toContain('<measure number="1">');
		expect(xml).not.toContain('<measure number="2">');
	});

	it("writes forward and backward repeat barlines", () => {
		const value = score([
			{
				id: "part-piano",
				instrumentId: "piano",
				name: "Piano",
				staves: [
					staff("piano-staff", "treble", [
						event("one", "w", 60),
						event("two", "w", 62),
					]),
				],
			},
		]);
		value.marks = [
			{ measure: 0, repeatStart: true },
			{ measure: 1, endingStart: 1, endingStop: true, repeatEnd: 2 },
		];
		const xml = exportMusicXml(value);
		expect(xml).toContain(
			'<barline location="left"><repeat direction="forward"/></barline>',
		);
		expect(xml).toContain(
			'<barline location="left"><ending number="1" type="start"/></barline>',
		);
		expect(xml).toContain(
			'<barline location="right"><ending number="1" type="stop"/>' +
				'<repeat direction="backward" times="2"/></barline>',
		);
	});

	it("writes jumps, rehearsal marks, labels and a bar tempo", () => {
		const value = score([
			{
				id: "part-piano",
				instrumentId: "piano",
				name: "Piano",
				staves: [
					staff("piano-staff", "treble", [
						event("one", "w", 60),
						event("two", "w", 62),
					]),
				],
			},
		]);
		value.marks = [
			{
				measure: 0,
				segno: true,
				coda: true,
				toCoda: true,
				fine: true,
				dcAlFine: true,
				dsAlCoda: true,
				rehearsal: "A",
				section: "Verse",
				text: "softly",
			},
			{ measure: 1, rehearsal: "B", tempo: 90 },
		];
		const xml = exportMusicXml(value);
		expect(xml).toContain("<rehearsal>A</rehearsal>");
		expect(xml).toContain("<rehearsal>B</rehearsal>");
		expect(xml).toContain("<segno/>");
		expect(xml).toContain("<coda/>");
		expect(xml).toContain("<words>To Coda</words>");
		expect(xml).toContain('<sound tocoda="yes"/>');
		expect(xml).toContain("<words>Fine</words>");
		expect(xml).toContain('<sound fine="yes"/>');
		expect(xml).toContain("<words>D.C. al Fine</words>");
		expect(xml).toContain('<sound dacapo="yes"/>');
		expect(xml).toContain("<words>D.S. al Coda</words>");
		expect(xml).toContain('<sound dalsegno="yes"/>');
		expect(xml).toContain('<words font-style="italic">Verse</words>');
		expect(xml).toContain("<words>softly</words>");
		expect(xml).toContain("<per-minute>90</per-minute>");
		expect(xml).toContain('<sound tempo="90"/>');
	});

	it("writes chord symbols in the part's written key", () => {
		const lead = event("lead", "w", 60);
		lead.chord = "C";
		const value = score([
			{
				id: "part-clarinet",
				instrumentId: "clarinet",
				name: "Clarinet",
				writtenTranspose: 2,
				staves: [staff("clarinet-staff", "treble", [lead])],
			},
		]);
		const xml = exportMusicXml(value);
		expect(xml).toContain("<harmony>");
		expect(xml).toContain("<root-step>D</root-step>");
		expect(xml).toContain('<kind text="D">major</kind>');
	});
});

describe("musicxml import bounds", () => {
	it("bounds staff numbers before they size an allocation", () => {
		expect(importedStaffNumber("3")).toBe(3);
		expect(importedStaffNumber(null)).toBe(1);
		expect(importedStaffNumber("nonsense")).toBe(1);
		expect(() => importedStaffNumber("200000")).toThrow(/at most 16/);
		expect(() => importedStaffNumber("100000000000000000000")).toThrow(
			/at most 16/,
		);
	});
});
