import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

import type { Score } from "@/core/model";

import { useScoreStore } from "./score";

function score(title: string, tempo = 120): Score {
	return {
		title,
		composer: "",
		tempo,
		timeSig: { beats: 4, beatValue: 4 },
		keyFifths: 0,
		parts: [
			{
				id: `part-${title}`,
				instrumentId: "guitar",
				name: "Guitar",
				kitId: "builtin",
				events: [],
			},
		],
	};
}

beforeEach(() => {
	const values = new Map<string, string>();
	vi.stubGlobal("localStorage", {
		getItem: (key: string) => values.get(key) ?? null,
		setItem: (key: string, value: string) => values.set(key, value),
		removeItem: (key: string) => values.delete(key),
		clear: () => values.clear(),
		key: () => null,
		get length() {
			return values.size;
		},
	});
	setActivePinia(createPinia());
});

describe("score history storage identity", () => {
	it("puts local and cloud ids back when undoing a score replacement", () => {
		const store = useScoreStore();
		store.setLocalId("local-a");
		store.cloudId = "cloud-a";

		store.loadScore(score("Score B"), "cloud-b");
		store.setLocalId("local-b");
		expect(store.localId).toBe("local-b");
		expect(store.cloudId).toBe("cloud-b");

		store.undo();
		expect(store.score.title).toBe("Untitled Score");
		expect(store.localId).toBe("local-a");
		expect(store.cloudId).toBe("cloud-a");

		store.redo();
		expect(store.score.title).toBe("Score B");
		expect(store.localId).toBe("local-b");
		expect(store.cloudId).toBe("cloud-b");
	});

	it("returns a new score's undo to the record it came from", () => {
		const store = useScoreStore();
		store.setLocalId("local-a");
		store.cloudId = "cloud-a";
		store.setTitle("Score A");

		store.newScore();
		expect(store.localId).toBeNull();
		expect(store.cloudId).toBeNull();

		store.undo();
		expect(store.score.title).toBe("Score A");
		expect(store.localId).toBe("local-a");
		expect(store.cloudId).toBe("cloud-a");
	});

	it("leaves ids alone through ordinary edits", () => {
		const store = useScoreStore();
		store.setLocalId("local-a");
		store.cloudId = "cloud-a";

		store.setTempo(140);
		expect(store.undoLabel).toBe("Change the tempo");
		store.undo();
		expect(store.score.tempo).toBe(120);
		expect(store.localId).toBe("local-a");
		expect(store.cloudId).toBe("cloud-a");

		store.redo();
		expect(store.score.tempo).toBe(140);
		expect(store.localId).toBe("local-a");
		expect(store.cloudId).toBe("cloud-a");
	});

	it("does not make recovery an undo step", () => {
		const store = useScoreStore();
		const depth = store.undoStack.length;
		store.restoreLocal(score("Recovered"), "local-recovered");
		expect(store.undoStack).toHaveLength(depth);
		expect(store.localId).toBe("local-recovered");
		expect(store.cloudId).toBeNull();
	});
});
