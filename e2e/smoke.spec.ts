/// <reference types="node" />

import { readFile } from "node:fs/promises";

import { type Page, expect, test } from "@playwright/test";

const SCORE = "#score";

/**
 * The number of written notes, not symbols. An empty measure still draws a
 * whole-bar rest as a .vf-stavenote, so stems are the honest count: rests have
 * none, and every quarter note here gets its own.
 */
function noteCount(page: Page): Promise<number> {
	return page.locator(`${SCORE} svg .vf-stem`).count();
}

/**
 * Later builds may open on a first-run instrument picker or a recovery prompt.
 * This smoke test is about the editor, so step past such a gate when it exists.
 */
async function dismissStartupUi(page: Page) {
	const dialog = page.getByRole("dialog");
	if ((await dialog.count()) === 0) return;
	const dismiss = dialog
		.getByRole("button", { name: /not now|skip|dismiss|later|close/i })
		.first();
	if (await dismiss.isVisible().catch(() => false)) {
		await dismiss.click();
	} else {
		await page.keyboard.press("Escape");
	}
}

test("type notes, undo, export MusicXML, import MusicXML", async ({ page }) => {
	// Writing makes the score dirty, so replacing it on import asks to confirm.
	// This path means to replace it; accept any such prompt rather than guess
	// at the wording of a guard that may change.
	page.on("dialog", (dialog) => void dialog.accept());

	await page.goto("/");
	await expect(page.locator(SCORE)).toBeVisible();
	await dismissStartupUi(page);

	// ----- Write a few notes -----
	// Click the first bar so the cursor is somewhere definite, then use the
	// same letter keys a person would. The score region owns the keyboard.
	await page.locator(SCORE).click({ position: { x: 80, y: 60 } });
	await page.keyboard.press("c");
	await page.keyboard.press("d");
	await page.keyboard.press("e");

	await expect.poll(() => noteCount(page)).toBe(3);
	await expect(page.locator(`${SCORE} .vf-stavenote`).first()).toBeVisible();

	// ----- Undo, then redo -----
	await page.keyboard.press("Control+z");
	await expect.poll(() => noteCount(page)).toBe(2);

	await page.keyboard.press("Control+y");
	await expect.poll(() => noteCount(page)).toBe(3);

	// ----- Export MusicXML -----
	await page.getByRole("button", { name: "Run a command" }).click();
	const paletteSearch = page.getByRole("combobox", {
		name: "Search commands",
	});
	await paletteSearch.fill("Export MusicXML");

	const downloadPromise = page.waitForEvent("download");
	await page
		.getByRole("option", { name: /Export MusicXML/ })
		.first()
		.click();
	const download = await downloadPromise;

	expect(download.suggestedFilename()).toMatch(/\.musicxml$/);
	const downloadPath = await download.path();
	expect(downloadPath).not.toBeNull();
	const xml = await readFile(downloadPath as string, "utf8");
	expect(xml.length).toBeGreaterThan(0);
	expect(xml).toContain("<score-partwise");
	expect(xml).toContain("<step>C</step>");

	// ----- Import MusicXML -----
	await page.getByRole("button", { name: "Run a command" }).click();
	await paletteSearch.fill("Import MusicXML");

	const chooserPromise = page.waitForEvent("filechooser");
	await page
		.getByRole("option", { name: /Import MusicXML/ })
		.first()
		.click();
	const chooser = await chooserPromise;
	await chooser.setFiles("e2e/fixtures/simple.musicxml");

	await expect(page.getByLabel("Score title")).toHaveValue("Smoke Import");
	await expect(
		page.locator("[data-sonner-toast]").filter({ hasText: "Imported" }),
	).toBeVisible();
	// Four quarter notes arrive; the empty bar after them draws a rest, no stem.
	await expect.poll(() => noteCount(page)).toBe(4);
});

test("import a two-staff piano score and write on either hand", async ({
	page,
}) => {
	page.on("dialog", (dialog) => void dialog.accept());

	await page.goto("/");
	await expect(page.locator(SCORE)).toBeVisible();
	await dismissStartupUi(page);

	await page.getByRole("button", { name: "Run a command" }).click();
	const paletteSearch = page.getByRole("combobox", {
		name: "Search commands",
	});
	await paletteSearch.fill("Import MusicXML");

	const chooserPromise = page.waitForEvent("filechooser");
	await page
		.getByRole("option", { name: /Import MusicXML/ })
		.first()
		.click();
	const chooser = await chooserPromise;
	await chooser.setFiles("e2e/fixtures/grandstaff.musicxml");

	await expect(page.getByLabel("Score title")).toHaveValue(
		"Grand Staff Import",
	);
	// Eight quarter notes, four on each hand, all with stems.
	await expect.poll(() => noteCount(page)).toBe(8);

	// The rail offers both staves. Writing on the lower one puts the next note
	// on the bass staff rather than above it.
	const bass = page.getByRole("button", { name: "Bass", exact: true });
	await expect(bass).toBeVisible();
	await bass.click();
	await page.locator(SCORE).focus();
	await page.keyboard.press("End");
	await page.keyboard.press("c");
	await expect.poll(() => noteCount(page)).toBeGreaterThanOrEqual(9);

	// Undo takes only that note back; the imported score is still there.
	await page.keyboard.press("Control+z");
	await expect.poll(() => noteCount(page)).toBe(8);
});

test("keep voice 1 intact while writing on voice 2", async ({ page }) => {
	page.on("dialog", (dialog) => void dialog.accept());

	await page.goto("/");
	await expect(page.locator(SCORE)).toBeVisible();
	await dismissStartupUi(page);

	await page.getByRole("button", { name: "Run a command" }).click();
	const paletteSearch = page.getByRole("combobox", {
		name: "Search commands",
	});
	await paletteSearch.fill("Import MusicXML");

	const chooserPromise = page.waitForEvent("filechooser");
	await page
		.getByRole("option", { name: /Import MusicXML/ })
		.first()
		.click();
	const chooser = await chooserPromise;
	await chooser.setFiles("e2e/fixtures/twovoices.musicxml");

	await expect(page.getByLabel("Score title")).toHaveValue("Two Voice Import");
	// Two quarter notes in each of two voices.
	await expect.poll(() => noteCount(page)).toBe(4);

	// The rail names both voices. Writing now lands on voice 2.
	await page.getByRole("button", { name: "Select voice 2" }).click();
	await expect(page.getByText("Writing on voice 2 of 2.")).toBeVisible();
	await page.locator(SCORE).focus();
	await page.keyboard.press("End");
	await page.keyboard.press("a");
	await expect.poll(() => noteCount(page)).toBe(5);

	// Export and read the file the way another program would: everything before
	// the first backup is voice 1 of staff 1. It still has exactly the two
	// imported notes, so the new note went to voice 2.
	await page.getByRole("button", { name: "Run a command" }).click();
	await paletteSearch.fill("Export MusicXML");
	const downloadPromise = page.waitForEvent("download");
	await page
		.getByRole("option", { name: /Export MusicXML/ })
		.first()
		.click();
	const download = await downloadPromise;
	const xml = await readFile((await download.path()) as string, "utf8");
	const voice1 = xml.slice(0, xml.indexOf("<backup>"));
	// The two imported notes, plus the half rest that pads the short measure.
	expect(voice1.match(/<pitch>/g)).toHaveLength(2);
	expect(voice1).toContain("<step>C</step>");
	expect(voice1).toContain("<step>D</step>");
	expect(xml).toContain("<voice>2</voice>");
	expect(xml).toContain("<backup>");
});
