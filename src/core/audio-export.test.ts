// WAV planning helpers: how long a render is and what it is called.

import { describe, expect, it } from "vite-plus/test";

import { scoreDurationSeconds, wavFilename } from "./audio-export";
import type { Score } from "./model";

function score(): Score {
	return {
		title: "Night & Day / take 2",
		composer: "",
		tempo: 120,
		timeSig: { beats: 4, beatValue: 4 },
		keyFifths: 0,
		parts: [
			{
				id: "piano",
				instrumentId: "piano",
				name: "Piano",
				staves: [
					{
						id: "staff",
						clef: "treble",
						events: Array.from({ length: 4 }, (_, i) => ({
							id: `e${i}`,
							duration: "w" as const,
							dotted: false,
							rest: false,
							notes: [{ midi: 60 }],
						})),
					},
				],
			},
		],
	};
}

describe("WAV duration", () => {
	it("reads the performance length at the score tempo", () => {
		expect(scoreDurationSeconds(score())).toBe(8);
	});

	it("scales with tempo", () => {
		const value = score();
		value.tempo = 240;
		expect(scoreDurationSeconds(value)).toBe(4);
	});
});

describe("WAV filename", () => {
	it("keeps safe words and spaces turned into dashes", () => {
		expect(wavFilename(score())).toBe("Night-Day-take-2.wav");
	});

	it("adds the part name to a stem", () => {
		expect(wavFilename(score(), "Piano")).toBe("Night-Day-take-2-Piano.wav");
	});
});
