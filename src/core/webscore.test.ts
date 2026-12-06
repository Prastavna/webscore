import { describe, expect, it } from "vite-plus/test";

import type { Score } from "./model";
import {
	WEBSCORE_SCHEMA_VERSION,
	exportWebscore,
	importWebscore,
} from "./webscore";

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
				events: [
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
					{
						id: "ev-grace",
						duration: "h",
						dotted: false,
						rest: false,
						notes: [{ midi: 60 }],
						graceNotes: [{ midi: 62 }, { midi: 64 }],
						tremolo: 3,
					},
					{
						id: "ev-rest",
						duration: "w",
						dotted: false,
						rest: true,
						notes: [],
					},
				],
			},
			{
				id: "part-guitar",
				instrumentId: "guitar",
				name: "Guitar",
				kitId: "gtr-steel",
				events: [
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
				],
			},
			{
				id: "part-drums",
				instrumentId: "drums",
				name: "Drums",
				kitId: "drum-808",
				events: [
					{
						id: "ev-drums",
						duration: "8",
						dotted: false,
						rest: false,
						notes: [
							{ midi: 36, drum: "kick" },
							{ midi: 42, drum: "hihat" },
						],
					},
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
	it("keeps kits, triplets, graces, tremolo, drum voices, chords and dots", () => {
		const score = fullScore();
		expect(importWebscore(exportWebscore(score))).toEqual(score);
	});

	it("accepts a bare score, as older drafts and experiments wrote it", () => {
		const score = fullScore();
		const wrapped = JSON.parse(exportWebscore(score)) as { score: Score };
		expect(importWebscore(JSON.stringify(wrapped.score))).toEqual(score);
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
		score.parts[0].events[0].notes[1].midi = 128;
		expect(() => importWebscore(JSON.stringify(score))).toThrow(/midi/);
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
