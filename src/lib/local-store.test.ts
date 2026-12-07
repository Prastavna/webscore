// Library metadata is derived from the score and normalised on the way in.

import { describe, expect, it } from "vite-plus/test";

import type { Score } from "@/core/model";

import {
	type LocalScoreRecord,
	describeScore,
	metaFromRecord,
	normalizeFolder,
	normalizeTags,
} from "./local-store";

function score(): Score {
	return {
		title: "Library",
		composer: "",
		tempo: 108,
		timeSig: { beats: 4, beatValue: 4 },
		keyFifths: -3,
		parts: [
			{
				id: "piano",
				instrumentId: "piano",
				name: "Piano",
				staves: [
					{
						id: "upper",
						clef: "treble",
						events: Array.from({ length: 8 }, (_, i) => ({
							id: `e${i}`,
							duration: "w" as const,
							dotted: false,
							rest: false,
							notes: [{ midi: 60 }],
						})),
					},
				],
			},
		],
	};
}

describe("score metadata", () => {
	it("names the instrument, tempo, key and written bars", () => {
		expect(describeScore(score())).toEqual({
			instruments: ["Piano"],
			tempo: 108,
			keyFifths: -3,
			bars: 8,
		});
	});

	it("fills in metadata an older record did not carry", () => {
		const record: LocalScoreRecord = {
			id: "old",
			title: "Old",
			createdAt: "2026-01-01T00:00:00.000Z",
			updatedAt: "2026-01-02T00:00:00.000Z",
			score: score(),
		};
		expect(metaFromRecord(record)).toMatchObject({
			id: "old",
			title: "Old",
			openedAt: "2026-01-02T00:00:00.000Z",
			tags: [],
			folder: null,
			instruments: ["Piano"],
			tempo: 108,
			keyFifths: -3,
			bars: 8,
			cloudId: null,
			cloudVersion: null,
		});
	});

	it("carries an explicit cloud identity with the local record", () => {
		const record: LocalScoreRecord = {
			id: "cloud-linked",
			title: "Linked",
			createdAt: "2026-01-01T00:00:00.000Z",
			updatedAt: "2026-01-02T00:00:00.000Z",
			cloudId: "row-9",
			cloudVersion: 4,
			cloudOwnerId: "user-1",
			score: score(),
		};
		expect(metaFromRecord(record)).toMatchObject({
			cloudId: "row-9",
			cloudVersion: 4,
			cloudOwnerId: "user-1",
		});
	});
});

describe("tags and folders", () => {
	it("trims, de-duplicates and caps tags", () => {
		expect(normalizeTags(["  gig ", "GIG", "", "set list"])).toEqual([
			"gig",
			"set list",
		]);
		expect(
			normalizeTags(Array.from({ length: 20 }, (_, i) => `t${i}`)),
		).toHaveLength(12);
		expect(normalizeTags(undefined)).toEqual([]);
	});

	it("treats an empty folder as unfiled", () => {
		expect(normalizeFolder("  ")).toBeNull();
		expect(normalizeFolder(null)).toBeNull();
		expect(normalizeFolder("  Set 2  ")).toBe("Set 2");
	});
});
