import { describe, expect, it } from "vite-plus/test";

import { contrastRatio } from "./contrast";

// The palette in `styles/global.css`. Keep these pairs in step with it.
const PAPER = "#ffffff";
const PLATE = "#eaecee";
const PLATE_2 = "#f4f5f6";
const INK = "#16181d";
const INK_2 = "#474d57";
const INK_3 = "#5f6672";
const SHELL = "#1b1f26";
const SHELL_INK = "#c8cdd4";
const RUBRIC = "#c1272d";
const RUBRIC_2 = "#9c1f24";
const SAFFRON_2 = "#8a6410";

// The dark palette in `styles/global.css`.
const DARK_PAPER = "#232830";
const DARK_PLATE = "#1a1e25";
const DARK_PLATE_2 = "#12151a";
const DARK_INK = "#e6e9ed";
const DARK_INK_2 = "#c3c9d1";
const DARK_INK_3 = "#a2aab5";
const DARK_SHELL = "#0d1015";
const DARK_SHELL_INK = "#c8cdd4";
const DARK_RUBRIC = "#e86f74";
const DARK_RUBRIC_2 = "#f08a8f";
const DARK_SAFFRON_2 = "#e8c477";

// The score sheet is white in both themes; the light pairs already cover it.
const SHEET = "#ffffff";

describe("palette contrast", () => {
	it("keeps body ink readable on every paper surface", () => {
		for (const surface of [PAPER, PLATE, PLATE_2]) {
			expect(contrastRatio(INK, surface)).toBeGreaterThanOrEqual(4.5);
			expect(contrastRatio(INK_2, surface)).toBeGreaterThanOrEqual(4.5);
			expect(contrastRatio(INK_3, surface)).toBeGreaterThanOrEqual(4.5);
		}
	});

	it("keeps the shell's text readable on the shell", () => {
		expect(contrastRatio(SHELL_INK, SHELL)).toBeGreaterThanOrEqual(4.5);
	});

	it("keeps the two status accents readable for text and icons", () => {
		expect(contrastRatio(RUBRIC, PAPER)).toBeGreaterThanOrEqual(4.5);
		expect(contrastRatio(RUBRIC_2, PAPER)).toBeGreaterThanOrEqual(4.5);
		expect(contrastRatio(SAFFRON_2, PAPER)).toBeGreaterThanOrEqual(4.5);
	});

	it("reports the trivial extremes correctly", () => {
		expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 0);
		expect(contrastRatio("#ffffff", "#ffffff")).toBeCloseTo(1, 5);
	});
});

describe("dark palette contrast", () => {
	it("keeps body ink readable on every dark surface", () => {
		for (const surface of [DARK_PAPER, DARK_PLATE, DARK_PLATE_2]) {
			expect(contrastRatio(DARK_INK, surface)).toBeGreaterThanOrEqual(4.5);
			expect(contrastRatio(DARK_INK_2, surface)).toBeGreaterThanOrEqual(4.5);
			expect(contrastRatio(DARK_INK_3, surface)).toBeGreaterThanOrEqual(4.5);
		}
	});

	it("keeps the shell's text readable on the dark shell", () => {
		expect(contrastRatio(DARK_SHELL_INK, DARK_SHELL)).toBeGreaterThanOrEqual(
			4.5,
		);
	});

	it("keeps the status accents readable in dark mode", () => {
		expect(contrastRatio(DARK_RUBRIC, DARK_PAPER)).toBeGreaterThanOrEqual(4.5);
		expect(contrastRatio(DARK_RUBRIC_2, DARK_PAPER)).toBeGreaterThanOrEqual(
			4.5,
		);
		expect(contrastRatio(DARK_SAFFRON_2, DARK_PAPER)).toBeGreaterThanOrEqual(
			4.5,
		);
	});

	it("keeps the score sheet black-on-white in either theme", () => {
		expect(contrastRatio(INK, SHEET)).toBeGreaterThanOrEqual(4.5);
	});
});
