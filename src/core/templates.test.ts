// Starter scores have to be real scores: parts, notes, marks and lyrics.

import { describe, expect, it } from "vite-plus/test";

import { getInstrument } from "./instruments";
import { partEvents } from "./model";
import { buildTemplate, TEMPLATES } from "./templates";

describe("templates", () => {
	it("offers a starter for each family and the blank page", () => {
		expect(TEMPLATES.length).toBeGreaterThanOrEqual(8);
		const ids = new Set(TEMPLATES.map((template) => template.id));
		for (const id of [
			"blank",
			"piano-grand",
			"drum-groove",
			"lead-sheet",
			"band",
			"quartet",
			"wind-etude",
			"march-form",
		]) {
			expect(ids.has(id)).toBe(true);
		}
	});

	it("writes a blank score for the chosen instrument", () => {
		const score = buildTemplate("blank", "clarinet");
		expect(score?.parts[0].instrumentId).toBe("clarinet");
		expect(score?.parts[0].staves.length).toBe(
			getInstrument("clarinet").clefs.length,
		);
	});

	it("gives a piano template both hands", () => {
		const score = buildTemplate("piano-grand");
		expect(score?.parts[0].staves).toHaveLength(2);
		expect(score?.parts[0].staves[0].events.length).toBeGreaterThan(0);
		expect(score?.parts[0].staves[1].events.length).toBeGreaterThan(0);
	});

	it("puts a viola on the alto clef in the quartet", () => {
		const score = buildTemplate("quartet");
		const viola = score?.parts.find((part) => part.name === "Viola");
		expect(viola?.staves[0].clef).toBe("alto");
		expect(score?.parts).toHaveLength(4);
	});

	it("keeps a drum template on drum voices", () => {
		const score = buildTemplate("drum-groove");
		const part = score?.parts[0];
		expect(part).toBeDefined();
		if (!part) return;
		const notes = partEvents(part);
		expect(notes.length).toBeGreaterThan(0);
		expect(notes.every((note) => note.notes.every((n) => n.drum))).toBe(true);
	});

	it("writes lyrics on the lead sheet", () => {
		const score = buildTemplate("lead-sheet");
		const part = score?.parts[0];
		expect(part).toBeDefined();
		if (!part) return;
		const notes = partEvents(part);
		expect(notes.some((note) => (note.lyrics?.[0].text.length ?? 0) > 0)).toBe(
			true,
		);
	});

	it("carries form marks on the march", () => {
		const score = buildTemplate("march-form");
		expect(score?.marks?.some((mark) => mark.repeatEnd === 2)).toBe(true);
		expect(score?.marks?.some((mark) => mark.endingStart === 1)).toBe(true);
	});

	it("keeps every pitch inside the MIDI range", () => {
		for (const template of TEMPLATES) {
			const score = template.build();
			for (const part of score.parts) {
				for (const event of partEvents(part)) {
					for (const note of event.notes) {
						expect(note.midi).toBeGreaterThanOrEqual(0);
						expect(note.midi).toBeLessThanOrEqual(127);
					}
				}
			}
		}
	});
});
