import { describe, expect, it } from "vite-plus/test";

import type { Clef, Score, ScoreEvent, Staff } from "./model";
import {
	WEBSCORE_SCHEMA_VERSION,
	exportWebscore,
	importWebscore,
} from "./webscore";

function staff(id: string, clef: Clef, events: ScoreEvent[]): Staff {
	return { id, clef, events };
}

function fullScore(): Score {
	return {
		title: "Round Trip",
		composer: "A. Tester",
		tempo: 96,
		timeSig: { beats: 6, beatValue: 8 },
		keyFifths: -3,
		parts: [
			{
				id: "part-piano",
				instrumentId: "piano",
				name: "Piano",
				kitId: "builtin",
				staves: [
					staff("staff-upper", "treble", [
						{
							id: "ev-chord",
							duration: "q",
							dotted: true,
							rest: false,
							notes: [{ midi: 60 }, { midi: 64 }, { midi: 67 }],
						},
						{
							id: "ev-triplet",
							duration: "8",
							dotted: false,
							rest: false,
							notes: [{ midi: 72 }],
							triplet: true,
						},
					]),
					staff("staff-lower", "bass", [
						{
							id: "ev-grace",
							duration: "h",
							dotted: false,
							rest: false,
							notes: [{ midi: 48 }],
							graceNotes: [{ midi: 50 }, { midi: 52 }],
							tremolo: 3,
							lyrics: [
								{ text: "Hel", verse: 1 },
								{ text: "lo", verse: 2, melisma: true },
							],
						},
						{
							id: "ev-rest",
							duration: "w",
							dotted: false,
							rest: true,
							notes: [],
						},
					]),
				],
			},
			{
				id: "part-guitar",
				instrumentId: "guitar",
				name: "Guitar",
				kitId: "gtr-steel",
				tuning: [64, 59, 55, 50, 45, 40],
				capo: 2,
				staves: [
					staff("staff-guitar", "treble", [
						{
							id: "ev-tab",
							duration: "16",
							dotted: false,
							rest: false,
							notes: [
								{ midi: 64, string: 1, fret: 0 },
								{ midi: 59, string: 2, fret: 1 },
							],
						},
					]),
				],
			},
			{
				id: "part-drums",
				instrumentId: "drums",
				name: "Drums",
				kitId: "drum-808",
				staves: [
					staff("staff-drums", "percussion", [
						{
							id: "ev-drums",
							duration: "8",
							dotted: false,
							rest: false,
							notes: [
								{ midi: 36, drum: "kick" },
								{ midi: 37, drum: "crossstick" },
								{ midi: 42, drum: "hihat" },
							],
						},
					]),
				],
			},
		],
	};
}

describe("webscore export", () => {
	it("writes the wrapped file with the current schema", () => {
		const parsed = JSON.parse(exportWebscore(fullScore())) as {
			schemaVersion: number;
			app: string;
			savedAt: string;
			score: Score;
		};
		expect(parsed.schemaVersion).toBe(WEBSCORE_SCHEMA_VERSION);
		expect(parsed.app).toBe("webscore");
		expect(Number.isNaN(Date.parse(parsed.savedAt))).toBe(false);
		expect(parsed.score.title).toBe("Round Trip");
	});
});

describe("webscore round trip", () => {
	it("keeps staves, kits, triplets, graces, tremolo, drum voices, chords and dots", () => {
		const score = fullScore();
		expect(importWebscore(exportWebscore(score))).toEqual(score);
	});

	it("accepts a bare score, as older drafts and experiments wrote it", () => {
		const score = fullScore();
		const wrapped = JSON.parse(exportWebscore(score)) as { score: Score };
		expect(importWebscore(JSON.stringify(wrapped.score))).toEqual(score);
	});

	it("keeps an alternate tuning and a capo", () => {
		const imported = importWebscore(exportWebscore(fullScore()));
		const guitar = imported.parts.find((part) => part.id === "part-guitar");
		expect(guitar?.tuning).toEqual([64, 59, 55, 50, 45, 40]);
		expect(guitar?.capo).toBe(2);
	});

	it("keeps lyrics, their verse numbers and melismas", () => {
		const imported = importWebscore(exportWebscore(fullScore()));
		const lower = imported.parts[0].staves[1];
		expect(lower.events[0].lyrics).toEqual([
			{ text: "Hel", verse: 1 },
			{ text: "lo", verse: 2, melisma: true },
		]);
	});

	it("keeps a drum voice added after the original nine", () => {
		const imported = importWebscore(exportWebscore(fullScore()));
		const drums = imported.parts.find((part) => part.id === "part-drums");
		expect(drums?.staves[0].events[0].notes[1]).toEqual({
			midi: 37,
			drum: "crossstick",
		});
	});

	it("keeps every schema-v3 field", () => {
		const score: Score = {
			title: "M3 Round Trip",
			composer: "",
			tempo: 100,
			timeSig: { beats: 4, beatValue: 4 },
			keyFifths: 2,
			pickup: 480,
			layout: {
				pageSize: "letter",
				landscape: true,
				margin: 32,
				systemsPerPage: 3,
				titleBlock: true,
				pageNumbers: false,
			},
			marks: [
				{
					measure: 1,
					repeatStart: true,
					repeatEnd: 2,
					endingStart: 1,
					endingStop: true,
					segno: true,
					coda: true,
					toCoda: true,
					fine: true,
					dcAlFine: true,
					dsAlCoda: true,
					rehearsal: "A",
					section: "Verse",
					text: "Quietly",
					tempo: 84,
				},
			],
			parts: [
				{
					id: "part-clarinet",
					instrumentId: "clarinet",
					name: "Clarinet in Bb",
					writtenTranspose: 3,
					staves: [
						{
							id: "staff-clarinet",
							clef: "treble",
							events: [
								{
									id: "ev-one",
									duration: "q",
									dotted: false,
									rest: false,
									notes: [{ midi: 60 }],
									tieToNext: true,
									slurStart: true,
									dynamic: "mf",
									articulations: ["accent", "staccato"],
								},
							],
							voices: [
								[
									{
										id: "ev-two",
										duration: "q",
										dotted: false,
										rest: false,
										notes: [{ midi: 64 }],
										slurEnd: true,
									},
								],
							],
						},
					],
				},
			],
		};
		expect(importWebscore(exportWebscore(score))).toEqual(score);
	});

	it("keeps every schema-v4 field", () => {
		const score: Score = {
			title: "M4 Round Trip",
			composer: "",
			tempo: 108,
			timeSig: { beats: 4, beatValue: 4 },
			keyFifths: -1,
			masterVolume: 0.72,
			parts: [
				{
					id: "part-keys",
					instrumentId: "clarinet",
					name: "Clarinet",
					volume: 0.55,
					solo: true,
					staves: [
						{
							id: "staff-keys",
							clef: "treble",
							events: [
								{
									id: "ev-chord-symbol",
									duration: "h",
									dotted: false,
									rest: false,
									notes: [{ midi: 60 }, { midi: 64 }, { midi: 67 }],
									chord: "Cmaj7",
								},
							],
						},
					],
				},
				{
					id: "part-bass",
					instrumentId: "bass",
					name: "Bass",
					mute: true,
					staves: [
						{
							id: "staff-bass",
							clef: "bass",
							events: [
								{
									id: "ev-bass",
									duration: "q",
									dotted: false,
									rest: false,
									notes: [{ midi: 36 }],
								},
							],
						},
					],
				},
			],
		};
		expect(importWebscore(exportWebscore(score))).toEqual(score);
	});
});

describe("webscore import of a version 1 score", () => {
	it("puts the flat event list on the first staff", () => {
		const file = JSON.stringify({
			title: "Old File",
			composer: "",
			tempo: 120,
			timeSig: { beats: 4, beatValue: 4 },
			keyFifths: 0,
			parts: [
				{
					id: "part-guitar",
					instrumentId: "guitar",
					name: "Guitar",
					events: [
						{
							id: "ev-old",
							duration: "q",
							dotted: false,
							rest: false,
							notes: [{ midi: 64, string: 1, fret: 0 }],
						},
					],
				},
			],
		});
		const imported = importWebscore(file);
		const part = imported.parts[0];
		expect(part.staves).toHaveLength(1);
		expect(part.staves[0].clef).toBe("treble");
		expect(part.staves[0].events).toHaveLength(1);
		expect(part.staves[0].events[0].notes[0].midi).toBe(64);
	});
});

describe("webscore import errors", () => {
	it("rejects text that is not JSON", () => {
		expect(() => importWebscore("{ not json")).toThrow(/not valid JSON/);
	});

	it("rejects a file from a newer WebScore", () => {
		const file = JSON.stringify({
			schemaVersion: WEBSCORE_SCHEMA_VERSION + 1,
			app: "webscore",
			score: fullScore(),
		});
		expect(() => importWebscore(file)).toThrow(
			"This score was saved by a newer version of WebScore.",
		);
	});

	it("rejects an instrument WebScore does not know", () => {
		const score = fullScore();
		score.parts[0].instrumentId = "theremin";
		expect(() => importWebscore(JSON.stringify(score))).toThrow(/theremin/);
	});

	it("rejects a MIDI number outside 0–127", () => {
		const score = fullScore();
		score.parts[0].staves[0].events[0].notes[1].midi = 128;
		expect(() => importWebscore(JSON.stringify(score))).toThrow(/midi/);
	});

	it("rejects a staff clef it does not know", () => {
		const score = JSON.parse(exportWebscore(fullScore())) as {
			score: Score;
		};
		(score.score.parts[0].staves[0] as { clef: string }).clef = "soprano";
		expect(() => importWebscore(JSON.stringify(score))).toThrow(/clef/);
	});

	it("names the bad field in its message", () => {
		const score = fullScore();
		score.tempo = 500;
		expect(() => importWebscore(JSON.stringify(score))).toThrow(/tempo/);
	});

	it("rejects a score with no parts", () => {
		expect(() =>
			importWebscore(JSON.stringify({ ...fullScore(), parts: [] })),
		).toThrow(/at least one part/);
	});
});
