import { describe, expect, it } from "vite-plus/test";

import { MAX_HISTORY_BYTES, historyBytes, trimHistory } from "./history";

function entries(lengths: number[]) {
	return lengths.map((length, i) => ({
		label: `edit ${i}`,
		snapshot: "x".repeat(length),
	}));
}

describe("undo history budget", () => {
	it("keeps the newest entries under the count ceiling", () => {
		const kept = trimHistory(entries([1, 1, 1, 1, 1]), 3, MAX_HISTORY_BYTES);
		expect(kept.map((entry) => entry.label)).toEqual([
			"edit 2",
			"edit 3",
			"edit 4",
		]);
	});

	it("evicts old snapshots until the byte ceiling is met", () => {
		// Each character is two bytes, so 1000 characters is 2000 bytes.
		const kept = trimHistory(entries([1000, 1000, 1000, 1000]), 100, 5000);
		expect(kept.map((entry) => entry.label)).toEqual(["edit 2", "edit 3"]);
		expect(historyBytes(kept)).toBeLessThanOrEqual(5000);
	});

	it("always keeps the newest step, even when it is over budget", () => {
		const kept = trimHistory(entries([10, 10_000]), 100, 5_000);
		expect(kept).toHaveLength(1);
		expect(kept[0].label).toBe("edit 1");
	});
});
