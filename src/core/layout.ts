// Page geometry for print and PDF.
//
// A score that is good enough to hand to a bandmate needs a page it fits on,
// a title, and a page number. The screen is one long scroll; paper is not. The
// planner decides how many systems go on each page, and the print sheet crops
// the already-rendered SVG into those pages rather than re-engraving it.

import type { Score, ScoreLayout } from "./model";

export interface ResolvedLayout {
	pageSize: "letter" | "a4";
	landscape: boolean;
	margin: number;
	systemsPerPage: number;
	titleBlock: boolean;
	pageNumbers: boolean;
}

/** A4 with a comfortable margin and two systems to a page. */
export const DEFAULT_LAYOUT: ResolvedLayout = {
	pageSize: "a4",
	landscape: false,
	margin: 48,
	systemsPerPage: 2,
	titleBlock: true,
	pageNumbers: true,
};

/** Page sizes at 96 CSS pixels per inch, which is what a print stylesheet uses. */
export const PAGE_SIZES: Record<
	"letter" | "a4",
	{ width: number; height: number }
> = {
	letter: { width: 816, height: 1056 },
	a4: { width: 794, height: 1123 },
};

export function layoutFor(
	score: Score | ScoreLayout | undefined,
): ResolvedLayout {
	const layout: ScoreLayout =
		score && "parts" in score ? (score.layout ?? {}) : (score ?? {});
	return {
		pageSize:
			layout?.pageSize === "letter" || layout?.pageSize === "a4"
				? layout.pageSize
				: DEFAULT_LAYOUT.pageSize,
		landscape: layout?.landscape ?? DEFAULT_LAYOUT.landscape,
		margin:
			typeof layout?.margin === "number"
				? Math.min(200, Math.max(0, Math.round(layout.margin)))
				: DEFAULT_LAYOUT.margin,
		systemsPerPage:
			typeof layout?.systemsPerPage === "number"
				? Math.min(12, Math.max(1, Math.round(layout.systemsPerPage)))
				: DEFAULT_LAYOUT.systemsPerPage,
		titleBlock: layout?.titleBlock ?? DEFAULT_LAYOUT.titleBlock,
		pageNumbers: layout?.pageNumbers ?? DEFAULT_LAYOUT.pageNumbers,
	};
}

/** The page box in CSS pixels, with landscape applied. */
export function pageDimensions(layout: ResolvedLayout): {
	width: number;
	height: number;
} {
	const base = PAGE_SIZES[layout.pageSize];
	return layout.landscape
		? { width: base.height, height: base.width }
		: { width: base.width, height: base.height };
}

export interface PrintPage {
	/** Zero-based page number. */
	index: number;
	/** First system on the page, counting from zero. */
	firstSystem: number;
	/** How many systems this page carries. */
	systems: number;
}

/**
 * Split systems into pages.
 *
 * The first page gives up one system when a title block is on, because the
 * title is not part of the rendered score and would otherwise push the bottom
 * system onto the next page. A score with no systems still gets one page so the
 * title can print.
 */
export function planPrintPages(
	systemCount: number,
	layout: ResolvedLayout,
): PrintPage[] {
	if (systemCount <= 0) {
		return [{ index: 0, firstSystem: 0, systems: 0 }];
	}
	const pages: PrintPage[] = [];
	let first = 0;
	let index = 0;
	while (first < systemCount) {
		const room =
			index === 0 && layout.titleBlock
				? Math.max(1, layout.systemsPerPage - 1)
				: layout.systemsPerPage;
		pages.push({
			index,
			firstSystem: first,
			systems: Math.min(room, systemCount - first),
		});
		first += room;
		index++;
	}
	return pages;
}
