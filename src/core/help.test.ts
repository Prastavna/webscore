import { describe, expect, it } from "vite-plus/test";

import { HELP_TOPICS, TOUR_STEPS, searchHelp } from "./help";

describe("in-app help", () => {
	it("finds a topic by title, keyword or body", () => {
		expect(searchHelp("clipboard").map((topic) => topic.id)).toContain(
			"selection",
		);
		expect(searchHelp("offline").map((topic) => topic.id)).toContain("offline");
		expect(searchHelp("Bb clarinet").length).toBe(0);
	});

	it("returns every topic for an empty search", () => {
		expect(searchHelp("   ")).toHaveLength(HELP_TOPICS.length);
	});

	it("covers the jobs M5 added", () => {
		const ids = HELP_TOPICS.map((topic) => topic.id);
		expect(ids).toEqual(
			expect.arrayContaining([
				"selection",
				"practice",
				"mixer",
				"ai",
				"cloud",
				"keyboard",
				"touch",
				"theme",
				"privacy",
			]),
		);
	});

	it("has a tour that points at real selectors", () => {
		expect(TOUR_STEPS).toHaveLength(6);
		expect(TOUR_STEPS.every((step) => step.title && step.body)).toBe(true);
		expect(TOUR_STEPS.some((step) => step.target === "#score")).toBe(true);
	});
});
