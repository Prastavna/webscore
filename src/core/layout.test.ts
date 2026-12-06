// Page planning: how many systems fit on a printed page.

import { describe, expect, it } from "vite-plus/test";

import {
	DEFAULT_LAYOUT,
	layoutFor,
	pageDimensions,
	planPrintPages,
} from "./layout";

describe("layout", () => {
	it("falls back to a readable A4 default", () => {
		expect(layoutFor(undefined)).toEqual(DEFAULT_LAYOUT);
		expect(layoutFor({})).toEqual(DEFAULT_LAYOUT);
	});

	it("clamps margins and systems per page", () => {
		const layout = layoutFor({ margin: 500, systemsPerPage: 99 });
		expect(layout.margin).toBe(200);
		expect(layout.systemsPerPage).toBe(12);
	});

	it("swaps the page box in landscape", () => {
		const portrait = pageDimensions(layoutFor({ pageSize: "a4" }));
		const landscape = pageDimensions(
			layoutFor({ pageSize: "a4", landscape: true }),
		);
		expect(landscape.width).toBe(portrait.height);
		expect(landscape.height).toBe(portrait.width);
	});

	it("gives the first page one fewer system when a title is shown", () => {
		const pages = planPrintPages(5, layoutFor({ systemsPerPage: 2 }));
		expect(pages).toEqual([
			{ index: 0, firstSystem: 0, systems: 1 },
			{ index: 1, firstSystem: 1, systems: 2 },
			{ index: 2, firstSystem: 3, systems: 2 },
		]);
	});

	it("uses the full page when the title block is off", () => {
		const pages = planPrintPages(
			5,
			layoutFor({ systemsPerPage: 2, titleBlock: false }),
		);
		expect(pages.map((page) => page.systems)).toEqual([2, 2, 1]);
	});

	it("still plans a title page for an empty score", () => {
		expect(planPrintPages(0, DEFAULT_LAYOUT)).toEqual([
			{ index: 0, firstSystem: 0, systems: 0 },
		]);
	});
});
