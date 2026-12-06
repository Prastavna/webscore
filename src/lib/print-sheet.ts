// Paper output: crop the rendered score into real pages.
//
// The editor draws one long SVG. Rather than engrave a second time for print,
// each page is a clone of that SVG with a `viewBox` that starts on a system
// boundary and carries the number of systems the layout asks for. The browser
// then has one box per page, a title block and a page number, and nothing is
// split through a staff.

import {
	layoutFor,
	pageDimensions,
	planPrintPages,
	type ResolvedLayout,
} from "@/core/layout";
import type { Score } from "@/core/model";
import { renderFullScore } from "@/lib/render-bus";

const PRINT_ROOT_ID = "print-pages";
const PRINT_STYLE_ID = "print-page-style";
const PAPER = "#ffffff";
const INK = "#16181d";

interface ScoreGeometry {
	/** Distance from one system's top to the next. */
	systemHeight: number;
	systemCount: number;
	/** Width the SVG was drawn at, in its own coordinates. */
	renderWidth: number;
	/** Y of the first system. */
	top: number;
}

function readGeometry(): ScoreGeometry | null {
	const host = document.querySelector<HTMLElement>(
		"#score [data-system-height]",
	);
	if (!host) return null;
	const systemHeight = Number(host.dataset.systemHeight);
	const systemCount = Number(host.dataset.systemCount);
	const renderWidth = Number(host.dataset.renderWidth);
	const top = Number(host.dataset.systemTop ?? "10");
	if (
		!Number.isFinite(systemHeight) ||
		!Number.isFinite(systemCount) ||
		!Number.isFinite(renderWidth) ||
		systemHeight <= 0 ||
		systemCount <= 0 ||
		renderWidth <= 0
	) {
		return null;
	}
	return { systemHeight, systemCount, renderWidth, top };
}

/** Remove a previous print sheet and its page-size rule. */
export function clearPrintPages(): void {
	document.getElementById(PRINT_ROOT_ID)?.remove();
	document.getElementById(PRINT_STYLE_ID)?.remove();
}

function pageStyle(
	layout: ResolvedLayout,
	width: number,
	height: number,
): string {
	return `
@media screen {
	#print-pages { display: none; }
}
@media print {
	#app { display: none !important; }
	body { margin: 0 !important; background: #fff !important; }
	body * { visibility: hidden !important; }
	#print-pages, #print-pages * { visibility: visible !important; }
	#print-pages { display: block !important; }
	.print-page { break-after: page; page-break-after: always; }
	.print-page:last-child { break-after: auto; page-break-after: auto; }
	.print-page [fill="#c1272d"] { fill: ${INK} !important; }
	.print-page [stroke="#c1272d"] { stroke: ${INK} !important; }
}
@page { size: ${width}px ${height}px; margin: 0; }
`;
}

function pageHeader(score: Score): HTMLElement {
	const header = document.createElement("header");
	header.style.flex = "0 0 auto";
	header.style.textAlign = "center";
	header.style.marginBottom = "10px";
	const title = document.createElement("h1");
	title.textContent = score.title || "Untitled Score";
	title.style.fontFamily = "'Bodoni Moda', Georgia, serif";
	title.style.fontSize = "22px";
	title.style.fontWeight = "700";
	title.style.margin = "0";
	title.style.color = INK;
	header.append(title);
	if (score.composer.trim()) {
		const composer = document.createElement("p");
		composer.textContent = score.composer;
		composer.style.fontFamily = "'IBM Plex Sans', system-ui, sans-serif";
		composer.style.fontSize = "12px";
		composer.style.margin = "2px 0 0";
		composer.style.color = INK;
		header.append(composer);
	}
	return header;
}

function pageFooter(page: number, total: number): HTMLElement {
	const footer = document.createElement("footer");
	footer.style.flex = "0 0 auto";
	footer.style.textAlign = "center";
	footer.style.fontFamily = "'IBM Plex Sans', system-ui, sans-serif";
	footer.style.fontSize = "10px";
	footer.style.color = INK;
	footer.textContent = `${page} / ${total}`;
	return footer;
}

/**
 * Build the print sheet for the current score.
 *
 * Returns false when there is no rendered SVG yet, so the caller can say so
 * instead of opening a blank print dialog. The sheet is removed by
 * `clearPrintPages`, normally on `afterprint`.
 */
export function preparePrintPages(score: Score): boolean {
	clearPrintPages();
	// The editor may have drawn only the systems near the viewport. Paper needs
	// every system, so ask for one complete pass before cloning the SVG.
	renderFullScore();
	const svg = document.querySelector<SVGSVGElement>("#score svg");
	const geometry = readGeometry();
	if (!svg || !geometry) return false;

	const layout = layoutFor(score);
	const { width, height } = pageDimensions(layout);
	const margin = Math.min(
		layout.margin,
		Math.floor(Math.min(width, height) / 3),
	);
	const pages = planPrintPages(geometry.systemCount, layout);
	const root = document.createElement("div");
	root.id = PRINT_ROOT_ID;

	for (const page of pages) {
		const pageEl = document.createElement("div");
		pageEl.className = "print-page";
		pageEl.style.width = `${width}px`;
		pageEl.style.height = `${height}px`;
		pageEl.style.boxSizing = "border-box";
		pageEl.style.padding = `${margin}px`;
		pageEl.style.background = PAPER;
		pageEl.style.color = INK;
		pageEl.style.position = "relative";
		pageEl.style.overflow = "hidden";
		pageEl.style.display = "flex";
		pageEl.style.flexDirection = "column";

		if (page.index === 0 && layout.titleBlock) {
			pageEl.append(pageHeader(score));
		}

		const content = document.createElement("div");
		content.style.flex = "1 1 auto";
		content.style.minHeight = "0";
		content.style.overflow = "hidden";

		if (page.systems > 0) {
			const clone = svg.cloneNode(true) as SVGSVGElement;
			const top = geometry.top + page.firstSystem * geometry.systemHeight;
			const slice = page.systems * geometry.systemHeight;
			clone.setAttribute(
				"viewBox",
				`0 ${top} ${geometry.renderWidth} ${slice}`,
			);
			clone.setAttribute("width", "100%");
			clone.setAttribute("height", "100%");
			clone.setAttribute("preserveAspectRatio", "xMidYMin meet");
			clone.removeAttribute("style");
			content.append(clone);
		}
		pageEl.append(content);

		if (layout.pageNumbers) {
			pageEl.append(pageFooter(page.index + 1, pages.length));
		}
		root.append(pageEl);
	}

	const style = document.createElement("style");
	style.id = PRINT_STYLE_ID;
	style.textContent = pageStyle(layout, width, height);
	document.head.append(style);
	document.body.append(root);
	return true;
}
