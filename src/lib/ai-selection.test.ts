import { describe, expect, it } from "vite-plus/test";

import { SELECTION_TASKS } from "@/core/ai-selection";
import type { Score } from "@/core/model";

import { selectionPrompts } from "./ai-selection";

const task = SELECTION_TASKS.find((candidate) => candidate.id === "simplify")!;

function score(): Score {
	return {
		title: "Prompt Test",
		composer: "",
		tempo: 96,
		timeSig: { beats: 4, beatValue: 4 },
		keyFifths: -1,
		parts: [
			{
				id: "piano",
				instrumentId: "piano",
				name: "Piano",
				staves: [
					{
						id: "upper",
						clef: "treble",
						events: [
							{
								id: "e1",
								duration: "q",
								dotted: false,
								rest: false,
								notes: [{ midi: 60 }],
							},
							{
								id: "e2",
								duration: "q",
								dotted: false,
								rest: false,
								notes: [{ midi: 62 }],
							},
							{
								id: "e3",
								duration: "h",
								dotted: false,
								rest: true,
								notes: [],
							},
						],
					},
				],
			},
		],
	};
}

function request() {
	return {
		score: score(),
		partIndex: 0,
		staffIndex: 0,
		voiceIndex: 0,
		start: 0,
		end: 1,
		task,
		instruction: "Keep it simple",
		config: {
			presetId: "anthropic",
			protocol: "anthropic" as const,
			baseUrl: "https://api.anthropic.com/v1",
			apiKey: "test",
			model: "claude-opus-5",
		},
	};
}

describe("selection prompts", () => {
	it("names the passage, key and instrument", () => {
		const { system, user } = selectionPrompts(request());
		expect(system).toContain("same number of bars");
		expect(user).toContain("Prompt Test");
		expect(user).toContain("Piano");
		expect(user).toContain("B♭ major");
		expect(user).toContain("C4/q D4/q");
		expect(user).toContain("Keep it simple");
	});

	it("asks for one chord per bar when the task is harmonic", () => {
		const chords = SELECTION_TASKS.find(
			(candidate) => candidate.id === "reharmonize",
		)!;
		const { system } = selectionPrompts({ ...request(), task: chords });
		expect(system).toContain("one chord symbol per bar");
		expect(system).toContain("concert pitch");
	});
});
