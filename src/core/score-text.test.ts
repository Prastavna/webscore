import { describe, expect, it } from "vite-plus/test";

import type { Score } from "./model";
import { scoreAsText } from "./score-text";

function score(): Score {
	return {
		title: "Text Score",
		composer: "A. Reader",
		tempo: 90,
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
								notes: [{ midi: 60 }, { midi: 64 }],
								chord: "C",
								dynamic: "mp",
								lyrics: [{ text: "la", verse: 1 }],
							},
							{
								id: "e2",
								duration: "h",
								dotted: true,
								rest: true,
								notes: [],
							},
							{
								id: "e3",
								duration: "q",
								dotted: false,
								rest: false,
								notes: [{ midi: 62 }],
							},
						],
					},
				],
			},
		],
	};
}

describe("score as text", () => {
	it("names the piece and reads every part and bar", () => {
		const text = scoreAsText(score());
		expect(text).toContain("Text Score");
		expect(text).toContain("Composer: A. Reader");
		expect(text).toContain("F major");
		expect(text).toContain("Piano (Piano)");
		expect(text).toContain("Bar 1:");
		expect(text).toContain("C4 + E4, quarter");
		expect(text).toContain("chord C");
		expect(text).toContain("dynamic mp");
		expect(text).toContain("words verse 1: la");
		expect(text).toContain("rest, dotted half");
	});

	it("keeps independent voices separate", () => {
		const value = score();
		value.parts[0].staves[0].voices = [
			[
				{
					id: "v2",
					duration: "w",
					dotted: false,
					rest: false,
					notes: [{ midi: 48 }],
				},
			],
		];
		expect(scoreAsText(value)).toContain("voice 2");
	});
});
