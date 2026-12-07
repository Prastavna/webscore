import { describe, expect, it } from "vite-plus/test";

import type { Score } from "@/core/model";

import {
	LIBRARY_BACKUP_SCHEMA_VERSION,
	buildLibraryBackup,
	parseLibraryBackup,
	serialiseLibraryBackup,
} from "./backup";

function score(title = "Sketch"): Score {
	return {
		title,
		composer: "",
		tempo: 96,
		timeSig: { beats: 4, beatValue: 4 },
		keyFifths: 0,
		parts: [
			{
				id: "guitar",
				instrumentId: "guitar",
				name: "Guitar",
				staves: [
					{
						id: "staff",
						clef: "treble",
						events: [
							{
								id: "e1",
								duration: "q",
								dotted: false,
								rest: false,
								notes: [{ midi: 64 }],
							},
						],
					},
				],
			},
		],
	};
}

function record(id = "one") {
	return {
		id,
		title: "Sketch",
		createdAt: "2026-01-01T00:00:00.000Z",
		updatedAt: "2026-01-02T00:00:00.000Z",
		openedAt: "2026-01-03T00:00:00.000Z",
		tags: ["gig"],
		folder: "Set one",
		score: score(),
	};
}

describe("library backups", () => {
	it("carries the score and the library facts around a round trip", () => {
		const backup = buildLibraryBackup([record()], "2026-02-01T00:00:00.000Z");
		const parsed = parseLibraryBackup(serialiseLibraryBackup(backup));

		expect(parsed).toMatchObject({
			app: "webscore",
			kind: "library-backup",
			schemaVersion: LIBRARY_BACKUP_SCHEMA_VERSION,
			createdAt: "2026-02-01T00:00:00.000Z",
		});
		expect(parsed.scores).toHaveLength(1);
		expect(parsed.scores[0]).toMatchObject({
			id: "one",
			title: "Sketch",
			createdAt: "2026-01-01T00:00:00.000Z",
			updatedAt: "2026-01-02T00:00:00.000Z",
			openedAt: "2026-01-03T00:00:00.000Z",
			tags: ["gig"],
			folder: "Set one",
		});
		expect(parsed.scores[0].score.parts[0].staves[0].events).toHaveLength(1);
	});

	it("leaves cloud identity behind", () => {
		const withCloud = { ...record(), cloudId: "row-1", cloudVersion: 3 };
		const backup = buildLibraryBackup([withCloud]);
		expect(backup.scores[0]).not.toHaveProperty("cloudId");
		expect(backup.scores[0]).not.toHaveProperty("cloudVersion");
	});

	it("accepts an empty library", () => {
		const parsed = parseLibraryBackup(
			serialiseLibraryBackup(buildLibraryBackup([])),
		);
		expect(parsed.scores).toEqual([]);
	});

	it("rejects a file that is not a backup", () => {
		expect(() => parseLibraryBackup("not json")).toThrow(/not valid JSON/);
		expect(() => parseLibraryBackup('{"app":"webscore"}')).toThrow(
			/not a WebScore library backup/,
		);
	});

	it("rejects a backup written by a newer version", () => {
		const backup = buildLibraryBackup([record()]);
		expect(() =>
			parseLibraryBackup(
				JSON.stringify({
					...backup,
					schemaVersion: LIBRARY_BACKUP_SCHEMA_VERSION + 1,
				}),
			),
		).toThrow(/newer version/);
	});

	it("rejects a broken score instead of writing half of it", () => {
		const backup = buildLibraryBackup([record()]);
		const broken = {
			...backup,
			scores: [
				{
					...backup.scores[0],
					score: { ...backup.scores[0].score, tempo: "fast" },
				},
			],
		};
		expect(() => parseLibraryBackup(JSON.stringify(broken))).toThrow(
			/scores\[0\]\.score is not a valid WebScore score/,
		);
	});

	it("rejects duplicate ids so a restore cannot write two records over one", () => {
		const backup = buildLibraryBackup([record(), record()]);
		expect(() => parseLibraryBackup(JSON.stringify(backup))).toThrow(
			/lists the score id "one" more than once/,
		);
	});
});
