import { describe, expect, it } from "vite-plus/test";

import {
	CloudConflictError,
	buildAccountBundle,
	conflictChoiceLabel,
	conflictMessage,
	isVersionConflict,
	nextVersion,
} from "./cloud-sync";

const conflict = {
	scoreId: "row-1",
	expectedVersion: 2,
	serverVersion: 4,
	serverUpdatedAt: "2026-12-07T10:00:00.000Z",
	title: "Rehearsal",
};

describe("cloud versions", () => {
	it("only calls a save a conflict when the server moved", () => {
		expect(isVersionConflict(3, 3)).toBe(false);
		expect(isVersionConflict(2, 3)).toBe(true);
		expect(isVersionConflict(2, 1)).toBe(true);
	});

	it("advances from a known or missing version", () => {
		expect(nextVersion(null)).toBe(1);
		expect(nextVersion(4)).toBe(5);
		expect(nextVersion(0)).toBe(1);
	});

	it("carries the conflict in a typed error", () => {
		const error = new CloudConflictError(conflict);
		expect(error).toBeInstanceOf(Error);
		expect(error.conflict.serverVersion).toBe(4);
		expect(error.message).toContain("Rehearsal");
	});

	it("describes both versions and every choice", () => {
		expect(conflictMessage(conflict)).toContain("version 4");
		expect(conflictMessage(conflict)).toContain("version 2");
		expect(conflictChoiceLabel("overwrite")).toContain("Overwrite");
		expect(conflictChoiceLabel("open")).toContain("Open");
		expect(conflictChoiceLabel("copy")).toContain("new copy");
	});
});

describe("account export", () => {
	it("wraps every score in one JSON archive", () => {
		const bundle = JSON.parse(
			buildAccountBundle(
				[
					{
						title: "One",
						updatedAt: "2026-12-01T00:00:00.000Z",
						version: 3,
						score: { title: "One" },
					},
				],
				"2026-12-07T00:00:00.000Z",
			),
		) as {
			kind: string;
			count: number;
			exportedAt: string;
			scores: { title: string; version: number }[];
		};
		expect(bundle.kind).toBe("account-export");
		expect(bundle.count).toBe(1);
		expect(bundle.exportedAt).toBe("2026-12-07T00:00:00.000Z");
		expect(bundle.scores[0]).toMatchObject({ title: "One", version: 3 });
	});
});
