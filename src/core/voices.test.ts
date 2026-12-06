// Independent voices on one staff.
//
// The store has to keep every edit on the voice the cursor names. These tests
// drive the actions the editor and the rail use, then read the staff back to
// prove voice 1 was not touched by a keystroke meant for voice 2.
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

import type { Part, Score } from "@/core/model";
import { newStaff } from "@/core/model";
import { useScoreStore } from "@/stores/score";

function part(instrumentId = "guitar", overrides: Partial<Part> = {}): Part {
	return {
		id: `part-${instrumentId}`,
		instrumentId,
		name: instrumentId,
		staves: [newStaff("treble")],
		...overrides,
	};
}

function score(parts: Part[] = [part()]): Score {
	return {
		title: "Voices",
		composer: "",
		tempo: 120,
		timeSig: { beats: 4, beatValue: 4 },
		keyFifths: 0,
		parts,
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

describe("score voices", () => {
	it("adds a voice and leaves the cursor on it", () => {
		const store = useScoreStore();
		const staff = store.score.parts[0].staves[0];

		store.addVoice();

		expect(staff.voices).toHaveLength(1);
		expect(staff.voices?.[0]).toEqual([]);
		expect(store.cursor.voiceIndex).toBe(1);
		expect(store.undoLabel).toBe("Add a voice");
	});

	it("writes voice 2 without touching voice 1", () => {
		const store = useScoreStore();
		const staff = store.score.parts[0].staves[0];

		store.inputMidiNote(60);
		store.addVoice();
		store.inputMidiNote(67);

		expect(staff.events).toHaveLength(1);
		expect(staff.events[0].notes[0].midi).toBe(60);
		expect(staff.voices?.[0]).toHaveLength(1);
		expect(staff.voices?.[0][0].notes[0].midi).toBe(67);
	});

	it("keeps the current voice when moving within the staff", () => {
		const store = useScoreStore();
		store.inputMidiNote(60);
		store.addVoice();
		store.inputMidiNote(64);

		store.setCursor(0, 99, 0);

		expect(store.cursor.voiceIndex).toBe(1);
		// Voice 2 has one event, so the append position is 1.
		expect(store.cursor.eventIndex).toBe(1);
	});

	it("starts on voice 1 when moving to another part", () => {
		const store = useScoreStore();
		store.score = score([
			part("guitar", {
				staves: [{ ...newStaff("treble"), voices: [[]] }],
			}),
			part("guitar", { id: "part-2", name: "Guitar 2" }),
		]);
		store.setVoice(1);
		expect(store.cursor.voiceIndex).toBe(1);

		store.setCursor(1, 0);

		expect(store.cursor.voiceIndex).toBe(0);
	});

	it("clamps the voice and its event index", () => {
		const store = useScoreStore();
		store.inputMidiNote(60);
		store.inputMidiNote(62);
		store.addVoice();

		store.setVoice(9);
		expect(store.cursor.voiceIndex).toBe(1);

		store.setCursor(0, 99, 0, 0);
		expect(store.cursor.eventIndex).toBe(2);
		store.clampCursor();
		expect(store.cursor.voiceIndex).toBe(0);
		expect(store.cursor.eventIndex).toBe(2);
	});

	it("removes only an empty voice after voice 1", () => {
		const store = useScoreStore();
		const staff = store.score.parts[0].staves[0];

		store.addVoice();
		store.inputMidiNote(67);
		store.removeVoice();
		expect(staff.voices).toHaveLength(1);

		store.setVoice(1);
		store.deleteAtCursor();
		store.removeVoice();

		expect(staff.voices).toBeUndefined();
		expect(store.cursor.voiceIndex).toBe(0);
	});

	it("does not remove voice 1", () => {
		const store = useScoreStore();
		store.removeVoice();
		expect(store.score.parts[0].staves[0].voices).toBeUndefined();
		expect(store.cursor.voiceIndex).toBe(0);
	});
});
