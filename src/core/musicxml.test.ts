// MusicXML export tests.
//
// Import is not covered here: `importMusicXml` drives a DOMParser, which this
// Node test environment does not provide, and the project carries no DOM shim.
import { describe, expect, it } from "vite-plus/test";

import type { Clef, Score, ScoreEvent, Staff } from "./model";
import { exportMusicXml } from "./musicxml";

function staff(id: string, clef: Clef, events: ScoreEvent[]): Staff {
	return { id, clef, events };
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
