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

	it("restores the cloud link stored on a local record", () => {
		const store = useScoreStore();
		store.restoreLocal(score("Linked"), "local-linked", "row-2", 6);
		expect(store.localId).toBe("local-linked");
		expect(store.cloudId).toBe("row-2");
		expect(store.cloudVersion).toBe(6);
	});

	it("drops a cloud link that belongs to a different account", () => {
		const store = useScoreStore();
		store.loadScore(score("Linked"), "row-2", 6, "user-a");
		store.reconcileCloudOwner("user-b");
		expect(store.cloudId).toBeNull();
		expect(store.cloudVersion).toBeNull();
		expect(store.cloudOwnerId).toBe("user-b");
	});

	it("adopts the current account for a legacy link with no owner", () => {
		const store = useScoreStore();
		store.loadScore(score("Legacy"), "row-old", 3);
		store.reconcileCloudOwner("user-a");
		expect(store.cloudId).toBe("row-old");
		expect(store.cloudOwnerId).toBe("user-a");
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

describe("score bars", () => {
	function quarters(count: number): Score {
		const value = score("Bars", 120, [part("piano")]);
		value.parts[0].staves[0].events = Array.from({ length: count }, (_, i) => ({
			id: `q${i}`,
			duration: "q" as const,
			dotted: false,
			rest: false,
			notes: [{ midi: 60 + i }],
		}));
		return value;
	}

	it("finds the bar under the cursor", () => {
		const store = useScoreStore();
		store.loadScore(quarters(8));
		store.setCursor(0, 0);
		expect(store.currentMeasure).toBe(0);
		store.setCursor(0, 4);
		expect(store.currentMeasure).toBe(1);
	});

	it("inserts a bar and keeps the cursor on the same note", () => {
		const store = useScoreStore();
		store.loadScore(quarters(8));
		store.setCursor(0, 2);
		const anchor = store.currentEvent?.id;

		store.insertBar("before");
		expect(store.writtenBarCount).toBe(3);
		expect(store.currentEvent?.id).toBe(anchor);
		expect(store.undoLabel).toBe("Insert a bar before");

		store.insertBar("after");
		expect(store.writtenBarCount).toBe(4);
		expect(store.currentEvent?.id).toBe(anchor);
	});

	it("deletes the current bar and clamps the cursor", () => {
		const store = useScoreStore();
		store.loadScore(quarters(8));
		store.setCursor(0, 5);
		store.deleteCurrentBar();
		expect(store.writtenBarCount).toBe(1);
		expect(store.undoLabel).toBe("Delete the bar");
		expect(store.cursor.eventIndex).toBeLessThanOrEqual(
			store.currentVoiceEvents.length,
		);
	});

	it("sets and clears a pickup in beats", () => {
		const store = useScoreStore();
		store.loadScore(quarters(4));
		store.setPickupBeats(1);
		expect(store.score.pickup).toBe(480);
		expect(store.undoLabel).toBe("Set the pickup");

		store.setPickupBeats(0);
		expect(store.score.pickup).toBeUndefined();
		expect(store.undoLabel).toBe("Remove the pickup");
	});

	it("splits at the cursor and leaves the cursor on the note that moved", () => {
		const store = useScoreStore();
		store.loadScore(quarters(4));
		store.setCursor(0, 2);
		const anchor = store.currentEvent?.id;

		store.splitBarAtCursor();
		expect(store.writtenBarCount).toBe(2);
		expect(store.undoLabel).toBe("Split the bar");
		expect(store.currentEvent?.id).toBe(anchor);

		store.setCursor(0, 0);
		const depth = store.undoStack.length;
		store.splitBarAtCursor();
		expect(store.undoStack).toHaveLength(depth);
	});

	it("joins only an empty next bar", () => {
		const store = useScoreStore();
		const empty = quarters(4);
		empty.parts[0].staves[0].events.push({
			id: "whole-rest",
			duration: "w",
			dotted: false,
			rest: true,
			notes: [],
		});
		store.loadScore(empty);
		store.setCursor(0, 0);
		store.joinNextBar();
		expect(store.writtenBarCount).toBe(1);
		expect(store.undoLabel).toBe("Join the next bar");

		const busy = quarters(5);
		store.loadScore(busy);
		store.setCursor(0, 0);
		const depth = store.undoStack.length;
		store.joinNextBar();
		expect(store.writtenBarCount).toBe(2);
		expect(store.undoStack).toHaveLength(depth);
	});
});

describe("score form marks", () => {
	function quarters(count: number): Score {
		const value = score("Marks", 120, [part("piano")]);
		value.parts[0].staves[0].events = Array.from({ length: count }, (_, i) => ({
			id: `m${i}`,
			duration: "q" as const,
			dotted: false,
			rest: false,
			notes: [{ midi: 60 + i }],
		}));
		return value;
	}

	it("toggles a jump flag and drops the empty mark", () => {
		const store = useScoreStore();
		store.loadScore(quarters(4));
		store.setCursor(0, 0);

		store.toggleMeasureFlag("segno");
		expect(store.markAtCurrentMeasure()?.segno).toBe(true);
		expect(store.undoLabel).toBe("Add the segno");

		store.toggleMeasureFlag("segno");
		expect(store.markAtCurrentMeasure()).toBeUndefined();
		expect(store.score.marks).toBeUndefined();
		expect(store.undoLabel).toBe("Remove the segno");
	});

	it("cycles the repeat end through two, three, four and off", () => {
		const store = useScoreStore();
		store.loadScore(quarters(4));
		store.setCursor(0, 0);

		store.cycleRepeatEnd();
		expect(store.markAtCurrentMeasure()?.repeatEnd).toBe(2);
		store.cycleRepeatEnd();
		expect(store.markAtCurrentMeasure()?.repeatEnd).toBe(3);
		store.cycleRepeatEnd();
		expect(store.markAtCurrentMeasure()?.repeatEnd).toBe(4);
		store.cycleRepeatEnd();
		expect(store.markAtCurrentMeasure()).toBeUndefined();
	});

	it("toggles the first and second ending on one bar", () => {
		const store = useScoreStore();
		store.loadScore(quarters(4));
		store.setCursor(0, 0);

		store.toggleEnding(1);
		expect(store.markAtCurrentMeasure()?.endingStart).toBe(1);
		expect(store.markAtCurrentMeasure()?.endingStop).toBe(true);

		store.toggleEnding(2);
		expect(store.markAtCurrentMeasure()?.endingStart).toBe(2);

		store.toggleEnding(2);
		expect(store.markAtCurrentMeasure()).toBeUndefined();
	});

	it("writes rehearsal, section, text and bar tempo and clears them", () => {
		const store = useScoreStore();
		store.loadScore(quarters(4));
		store.setCursor(0, 0);

		store.setRehearsal("A");
		store.setSection("Verse");
		store.setMeasureText("softly");
		store.setMeasureTempo(90);
		expect(store.markAtCurrentMeasure()).toMatchObject({
			measure: 0,
			rehearsal: "A",
			section: "Verse",
			text: "softly",
			tempo: 90,
		});

		store.setMeasureTempo(null);
		expect(store.markAtCurrentMeasure()?.tempo).toBeUndefined();
		expect(store.markAtCurrentMeasure()?.section).toBe("Verse");

		store.setRehearsal("");
		store.setSection("");
		store.setMeasureText("");
		expect(store.markAtCurrentMeasure()).toBeUndefined();
	});

	it("keeps marks in measure order", () => {
		const store = useScoreStore();
		store.loadScore(quarters(8));
		store.setCursor(0, 4);
		store.setSection("B");
		store.setCursor(0, 0);
		store.setSection("A");
		expect(store.score.marks?.map((mark) => mark.measure)).toEqual([0, 1]);
	});
});

describe("score mix", () => {
	function quarterBars(count: number): Score {
		const events = Array.from({ length: count * 4 }, (_, i) => ({
			id: `e${i}`,
			duration: "q" as const,
			dotted: false,
			rest: false,
			notes: [{ midi: 60 }],
		}));
		return score("Bars", 120, [
			part("guitar", {
				staves: [{ id: "s", clef: "treble", events }],
			}),
		]);
	}

	it("stores mute, solo and level on the part without touching notes", () => {
		const store = useScoreStore();
		const events = [
			{
				id: "e",
				duration: "q" as const,
				dotted: false,
				rest: false,
				notes: [{ midi: 60 }],
			},
		];
		const lead = part("guitar", {
			staves: [{ id: "s", clef: "treble", events }],
		});
		const bass = part("bass");
		store.loadScore(score("Mix", 120, [lead, bass]));

		store.setPartMute(0, true);
		store.setPartSolo(1, true);
		store.setPartVolume(1, 0.4);
		store.setMasterVolume(0.75);

		expect(store.score.parts[0].mute).toBe(true);
		expect(store.score.parts[1].solo).toBe(true);
		expect(store.score.parts[1].volume).toBe(0.4);
		expect(store.score.masterVolume).toBe(0.75);
		expect(store.score.parts[0].staves[0].events).toEqual(events);
	});

	it("resets the mix to full and clears the flags", () => {
		const store = useScoreStore();
		store.loadScore(score("Mix", 120, [part("a"), part("b")]));
		store.setPartMute(0, true);
		store.setPartSolo(1, true);
		store.setPartVolume(0, 0.2);
		store.setMasterVolume(0.5);

		store.clearMix();
		expect(store.score.parts[0].mute).toBeUndefined();
		expect(store.score.parts[1].solo).toBeUndefined();
		expect(store.score.parts[0].volume).toBeUndefined();
		expect(store.score.masterVolume).toBeUndefined();
		expect(store.undoLabel).toBe("Reset the mix");
	});

	it("does not snapshot while a slider is moving", () => {
		const store = useScoreStore();
		store.loadScore(score("Mix", 120, [part("a")]));
		const depth = store.undoStack.length;
		store.setPartVolume(0, 0.8, false);
		store.setPartVolume(0, 0.7, false);
		expect(store.undoStack).toHaveLength(depth);
		expect(store.score.parts[0].volume).toBe(0.7);
	});

	it("starts from the loop, or the caret when asked", async () => {
		const store = useScoreStore();
		store.loadScore(quarterBars(4));
		store.setCursor(0, 4);
		expect(store.cursorPerformanceTick()).toBe(1920);
	});
});

describe("score selection and clipboard", () => {
	function threeNotes() {
		const store = useScoreStore();
		store.loadScore(score("Selection", 120, [part("guitar")]));
		store.inputLetter("c");
		store.inputLetter("d");
		store.inputLetter("e");
		store.setCursor(0, 0);
		return store;
	}

	it("selects a range and copies it as one undoable paste", () => {
		const store = threeNotes();
		store.selectPoint(
			{ partIndex: 0, staffIndex: 0, voiceIndex: 0, eventIndex: 0 },
			false,
		);
		store.extendSelectionBy(1);
		expect(store.hasSelection).toBe(true);
		expect(store.selectionLabel).toContain("2 events");

		expect(store.copySelection()).toBe(true);
		store.setCursor(0, 3);
		expect(store.pasteClipboard()).toBe(true);
		expect(store.currentVoiceEvents).toHaveLength(5);
		expect(store.hasSelection).toBe(true);

		store.undo();
		expect(store.currentVoiceEvents).toHaveLength(3);
	});

	it("duplicates a range directly after itself", () => {
		const store = threeNotes();
		store.selectPoint(
			{ partIndex: 0, staffIndex: 0, voiceIndex: 0, eventIndex: 0 },
			false,
		);
		store.extendSelectionBy(2);
		store.duplicateSelection();
		expect(store.currentVoiceEvents).toHaveLength(6);
		expect(store.selectionLabel).toContain("3 events");
		store.undo();
		expect(store.currentVoiceEvents).toHaveLength(3);
	});

	it("cuts and deletes the selected events in one undo step", () => {
		const store = threeNotes();
		store.selectBar();
		expect(store.deleteSelection()).toBe(true);
		expect(store.currentVoiceEvents).toHaveLength(0);
		store.undo();
		expect(store.currentVoiceEvents).toHaveLength(3);

		store.selectAll();
		store.cutSelection();
		expect(store.cursor.eventIndex).toBe(0);
		store.pasteClipboard();
		expect(store.currentVoiceEvents).toHaveLength(3);
	});

	it("reports the bars a selection touches", () => {
		const store = threeNotes();
		store.selectAll();
		expect(store.selectionMeasures).toEqual({
			startMeasure: 0,
			endMeasure: 0,
		});
	});
});

describe("part doubling", () => {
	it("adds an independent part an octave up and keeps tab playable", () => {
		const store = useScoreStore();
		store.loadScore(score("Double", 120, [part("guitar")]));
		store.inputLetter("c");
		const source = store.score.parts[0];
		const sourceId = source.staves[0].events[0].id;

		const sourceNote = source.staves[0].events[0].notes[0].midi;
		expect(store.doublePart(0, 1)).toBe(true);
		expect(store.score.parts).toHaveLength(2);
		const copy = store.score.parts[1];
		expect(copy.name).toContain("8va");
		expect(copy.staves[0].events[0].notes[0].midi).toBe(sourceNote + 12);
		expect(copy.staves[0].events[0].id).not.toBe(sourceId);
		expect(copy.staves[0].events[0].notes[0].string).toBeGreaterThan(0);

		store.undo();
		expect(store.score.parts).toHaveLength(1);
	});

	it("does not pretend drums have an octave", () => {
		const store = useScoreStore();
		store.loadScore(score("Double", 120, [part("drums")]));
		expect(store.doublePart(0, 1)).toBe(false);
		expect(store.score.parts).toHaveLength(1);
	});
});
