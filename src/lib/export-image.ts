// Image export for the rendered score.
//
// VexFlow has already drawn the score as SVG, so both formats come from the
// same clone: the SVG goes straight to disk, the PNG is that SVG drawn into a
// canvas. Everything here is browser-only; no `document` is touched until an
// export function is called, which keeps the module safe to import in tests.
import { renderFullScore } from "@/lib/render-bus";

const SVG_NS = "http://www.w3.org/2000/svg";
const INK = "#16181d";
const PAPER = "#ffffff";
// Rubric red marks "where you are" on screen; an exported score has no cursor.
const RUBRIC = "#c1272d";
const RUBRIC_RGB = "rgb(193, 39, 45)";

/** Bravura draws the notes; Bravura Text draws words inside the staves. */
const FONT_SOURCES = [
	{
		family: "Bravura",
		url: "https://cdn.jsdelivr.net/npm/@vexflow-fonts/bravura/bravura.woff2",
	},
	{
		family: "Bravura Text",
		url: "https://cdn.jsdelivr.net/npm/@vexflow-fonts/bravuratext/bravuratext.woff2",
	},
];

function noScore(): Error {
	return new Error("There is no drawn score to export yet.");
}

function renderedScoreSvg(): SVGSVGElement {
	const svg = document.querySelector<SVGSVGElement>(
		"#score svg, .score-canvas svg",
	);
	if (!svg) throw noScore();
	return svg;
}

/** The size the SVG currently occupies on screen, in CSS pixels. */
function scoreSize(svg: SVGSVGElement): { width: number; height: number } {
	const box = svg.getBoundingClientRect();
	const width = Math.ceil(
		box.width || svg.width.baseVal.value || Number(svg.getAttribute("width")),
	);
	const height = Math.ceil(
		box.height ||
			svg.height.baseVal.value ||
			Number(svg.getAttribute("height")),
	);
	if (!Number.isFinite(width) || !Number.isFinite(height)) throw noScore();
	if (width < 1 || height < 1) throw noScore();
	return { width, height };
}

/**
 * Swap the selection colour for ink wherever VexFlow wrote it, in attributes
 * or inline styles. Selection exists only while editing.
 */
function inkOnly(root: SVGElement): void {
	const ink = (value: string): string => {
		if (value.trim().toLowerCase() === RUBRIC) return INK;
		if (value.replace(/\s+/g, " ").toLowerCase() === RUBRIC_RGB) return INK;
		return value
			.replace(/#c1272d/gi, INK)
			.replace(/rgb\(\s*193\s*,\s*39\s*,\s*45\s*\)/gi, INK);
	};
	for (const el of [root, ...root.querySelectorAll("*")]) {
		for (const attribute of ["fill", "stroke", "color"]) {
			const value = el.getAttribute(attribute);
			if (value) el.setAttribute(attribute, ink(value));
		}
		const style = el.getAttribute("style");
		if (style) el.setAttribute("style", ink(style));
	}
}

/**
 * A detached copy of the rendered SVG at its natural size, on white paper.
 *
 * `fontCss` is only supplied for PNG: an SVG loaded as an image cannot reach
 * the page's fonts, so the face has to travel inside the file.
 */
function prepareClone(fontCss?: string): {
	svg: SVGSVGElement;
	width: number;
	height: number;
} {
	// Draw every system before cloning; the editor may have drawn only the
	// window around the viewport.
	renderFullScore();
	const source = renderedScoreSvg();
	const { width, height } = scoreSize(source);
	const svg = source.cloneNode(true) as SVGSVGElement;
	svg.setAttribute("xmlns", SVG_NS);
	svg.setAttribute("width", String(width));
	svg.setAttribute("height", String(height));
	// The on-screen copy is width-constrained; the file is not.
	svg.style.width = `${width}px`;
	svg.style.height = `${height}px`;
	if (!svg.getAttribute("viewBox")) {
		svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
	}

	inkOnly(svg);

	const background = document.createElementNS(SVG_NS, "rect");
	background.setAttribute("x", "0");
	background.setAttribute("y", "0");
	background.setAttribute("width", String(width));
	background.setAttribute("height", String(height));
	background.setAttribute("fill", PAPER);
	svg.insertBefore(background, svg.firstChild);

	if (fontCss) {
		const defs = document.createElementNS(SVG_NS, "defs");
		const style = document.createElementNS(SVG_NS, "style");
		style.textContent = fontCss;
		defs.append(style);
		svg.insertBefore(defs, background.nextSibling);
	}
	return { svg, width, height };
}

function serialise(svg: SVGSVGElement): string {
	const markup = new XMLSerializer().serializeToString(svg);
	return `<?xml version="1.0" encoding="UTF-8"?>\n${markup}`;
}

function downloadBlob(filename: string, blob: Blob): void {
	const url = URL.createObjectURL(blob);
	const link = document.createElement("a");
	link.href = url;
	link.download = filename;
	link.style.display = "none";
	document.body.append(link);
	link.click();
	link.remove();
	// The click starts the download asynchronously; do not revoke under it.
	setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Write the drawn score as a standalone SVG file. */
export function exportSvg(filename: string): void {
	const { svg } = prepareClone();
	downloadBlob(
		filename,
		new Blob([serialise(svg)], { type: "image/svg+xml;charset=utf-8" }),
	);
}

function toBase64(bytes: Uint8Array): string {
	// Chunked because spreading a whole font into `fromCharCode` overflows the
	// argument limit on some browsers.
	const chunk = 0x2000;
	let binary = "";
	for (let i = 0; i < bytes.length; i += chunk) {
		binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
	}
	return btoa(binary);
}

/**
 * Fetch the notation fonts and turn them into data-URL `@font-face` rules.
 *
 * Offline is a supported state for this app, so a failed fetch degrades to a
 * PNG with fallback glyphs rather than failing the export outright.
 */
async function embeddedFontCss(): Promise<string> {
	const faces = await Promise.all(
		FONT_SOURCES.map(async ({ family, url }) => {
			try {
				const response = await fetch(url);
				if (!response.ok) return "";
				const bytes = new Uint8Array(await response.arrayBuffer());
				return `@font-face{font-family:"${family}";src:url(data:font/woff2;base64,${toBase64(bytes)}) format("woff2");}`;
			} catch {
				return "";
			}
		}),
	);
	return faces.filter(Boolean).join("\n");
}

function loadImage(url: string): Promise<HTMLImageElement> {
	return new Promise((resolve, reject) => {
		const image = new Image();
		image.onload = () => resolve(image);
		image.onerror = () =>
			reject(new Error("The score could not be drawn into a PNG."));
		image.src = url;
	});
}

/** Draw the rendered score onto a canvas and write it out as a PNG. */
export async function exportPng(filename: string, scale = 2): Promise<void> {
	const fontCss = await embeddedFontCss();
	const { svg, width, height } = prepareClone(fontCss);
	const svgUrl = URL.createObjectURL(
		new Blob([serialise(svg)], { type: "image/svg+xml;charset=utf-8" }),
	);
	try {
		const image = await loadImage(svgUrl);
		const canvas = document.createElement("canvas");
		canvas.width = Math.max(1, Math.round(width * scale));
		canvas.height = Math.max(1, Math.round(height * scale));
		const context = canvas.getContext("2d");
		if (!context) {
			throw new Error("This browser cannot turn the score into a PNG.");
		}
		context.fillStyle = PAPER;
		context.fillRect(0, 0, canvas.width, canvas.height);
		context.drawImage(image, 0, 0, canvas.width, canvas.height);
		const blob = await new Promise<Blob>((resolve, reject) => {
			canvas.toBlob((result) => {
				if (result) resolve(result);
				else reject(new Error("The PNG could not be created."));
			}, "image/png");
		});
		downloadBlob(filename, blob);
	} finally {
		URL.revokeObjectURL(svgUrl);
	}
}
