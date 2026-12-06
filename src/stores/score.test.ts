import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

import type { Part, Score } from "@/core/model";
import { newStaff } from "@/core/model";

import { useScoreStore } from "./score";

function part(instrumentId = "guitar", overrides: Partial<Part> = {}): Part {
	return {
		id: `part-${instrumentId}`,
		instrumentId,
		name: instrumentId,
		staves: [newStaff(instrumentId === "bass" ? "bass" : "treble")],
		...overrides,
	};
}

function score(title: string, tempo = 120, parts: Part[] = [part()]): Score {
	return {
		title,
		composer: "",
		tempo,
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

describe("score staves", () => {
	it("loads a version-1 part into a staff and gives a piano its bass staff", () => {
		const store = useScoreStore();
		const legacy = score("Legacy", 120, [
			{
				id: "piano-1",
				instrumentId: "piano",
				name: "Piano",
				// A record written before staves existed.
				...({ events: [] } as unknown as Partial<Part>),
			} as Part,
		]);
		store.loadScore(legacy);
		expect(store.score.parts[0].staves).toHaveLength(2);
		expect(store.score.parts[0].staves[1].clef).toBe("bass");
	});

	it("writes into the staff the cursor is on", () => {
		const store = useScoreStore();
		const piano: Part = {
			id: "piano-1",
			instrumentId: "piano",
			name: "Piano",
			staves: [newStaff("treble"), newStaff("bass")],
		};
		store.loadScore(score("Piano", 120, [piano]));
		store.setStaff(1);
		store.inputLetter("c");
		expect(store.score.parts[0].staves[0].events).toHaveLength(0);
		expect(store.score.parts[0].staves[1].events).toHaveLength(1);

		store.undo();
		expect(store.score.parts[0].staves[1].events).toHaveLength(0);
	});

	it("puts the cursor on a staff that still exists after an instrument change", () => {
		const store = useScoreStore();
		const piano: Part = {
			id: "piano-1",
			instrumentId: "piano",
			name: "Piano",
			staves: [newStaff("treble"), newStaff("bass")],
		};
		store.loadScore(score("Piano", 120, [piano]));
		store.setStaff(1);
		store.setPartInstrument(0, "guitar");
		expect(store.cursor.staffIndex).toBe(0);
		expect(store.currentStaff).not.toBeNull();
	});

	it("re-fingers notes when the capo moves, keeping their pitch", () => {
		const store = useScoreStore();
		store.loadScore(score("Guitar", 120, [part()]));
		store.inputFretDigit("3");
		const event = store.score.parts[0].staves[0].events[0];
		const midi = event.notes[0].midi;
		const fret = event.notes[0].fret;
		store.setPartCapo(0, 2);
		const moved = store.score.parts[0].staves[0].events[0];
		expect(moved.notes[0].midi).toBe(midi);
		expect(moved.notes[0].fret).toBe((fret ?? 0) - 2);
	});

	it("stores a lyric on the event and removes it again", () => {
		const store = useScoreStore();
		store.loadScore(score("Song", 120, [part("voice")]));
		store.inputLetter("c");
		store.setLyric("Hel", 1, false, 0);
		expect(store.currentEvent?.lyrics).toBeUndefined();
		expect(store.score.parts[0].staves[0].events[0].lyrics?.[0].text).toBe(
			"Hel",
		);
		store.setLyric("", 1, false, 0);
		expect(store.score.parts[0].staves[0].events[0].lyrics).toBeUndefined();
	});
});

describe("score expression", () => {
	it("ties the current note to the next and unties it", () => {
		const store = useScoreStore();
		store.loadScore(score("Ties", 120, [part("piano")]));
		store.inputLetter("c");
		store.inputLetter("c");
		store.setCursor(0, 0);

		expect(store.hasTie).toBe(false);
		store.toggleTie();
		expect(store.hasTie).toBe(true);
		expect(store.undoLabel).toBe("Tie the note");
		expect(store.score.parts[0].staves[0].events[0].tieToNext).toBe(true);

		store.toggleTie();
		expect(store.hasTie).toBe(false);
		expect(store.score.parts[0].staves[0].events[0].tieToNext).toBeUndefined();
	});

	it("refuses a tie into a rest", () => {
		const store = useScoreStore();
		store.loadScore(score("Ties", 120, [part("piano")]));
		store.inputLetter("c");
		store.insertRest();
		store.setCursor(0, 0);
		store.toggleTie();
		expect(store.score.parts[0].staves[0].events[0].tieToNext).toBeUndefined();
	});

	it("puts both ends of a slur on the written events", () => {
		const store = useScoreStore();
		store.loadScore(score("Slurs", 120, [part("violin")]));
		store.inputLetter("c");
		store.inputLetter("d");
		store.setCursor(0, 0);
		store.slurToNext();

		expect(store.hasSlur).toBe(true);
		expect(store.undoLabel).toBe("Add a slur");
		const events = store.score.parts[0].staves[0].events;
		expect(events[0].slurStart).toBe(true);
		expect(events[1].slurEnd).toBe(true);

		store.clearSlur();
		expect(events[0].slurStart).toBeUndefined();
		expect(events[0].slurEnd).toBeUndefined();
	});

	it("sets and clears a dynamic and toggles articulations", () => {
		const store = useScoreStore();
		store.loadScore(score("Expression", 120, [part("piano")]));
		store.inputLetter("c");
		store.setCursor(0, 0);

		store.setDynamic("mf");
		expect(store.currentDynamic).toBe("mf");
		expect(store.undoLabel).toBe("Set the dynamic");

		store.toggleArticulation("staccato");
		store.toggleArticulation("accent");
		expect(store.currentArticulations).toEqual(["staccato", "accent"]);
		expect(store.undoLabel).toBe("Add the accent");

		store.toggleArticulation("staccato");
		expect(store.currentArticulations).toEqual(["accent"]);

		store.setDynamic(null);
		expect(store.currentDynamic).toBeNull();
		expect(store.undoLabel).toBe("Remove the dynamic");
	});
});
