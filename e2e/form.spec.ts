/// <reference types="node" />

import { readFile } from "node:fs/promises";

import { type Page, expect, test } from "@playwright/test";

const SCORE = "#score";
const RAIL = "aside.rail";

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

async function runCommand(page: Page, query: string, name: RegExp) {
	await page.getByRole("button", { name: "Run a command" }).click();
	await page.getByRole("combobox", { name: "Search commands" }).fill(query);
	await page.getByRole("option", { name }).first().click();
}

test("mark a repeat and ending, set a pickup, export and re-import", async ({
	page,
}) => {
	page.on("dialog", (dialog) => void dialog.accept());

	await page.goto("/");
	await expect(page.locator(SCORE)).toBeVisible();
	await dismissStartupUi(page);

	// Two bars of quarters, so the form marks land on real bars.
	await page.locator(SCORE).click({ position: { x: 80, y: 60 } });
	for (const letter of ["c", "d", "e", "f", "g", "a", "b", "c"]) {
		await page.keyboard.press(letter);
	}
	await expect
		.poll(() => page.locator(`${SCORE} svg .vf-stem`).count())
		.toBe(8);

	await page.keyboard.press("Home");
	await runCommand(page, "Start a repeat", /Start a repeat here/);
	await runCommand(page, "End the repeat", /End the repeat at this bar/);
	await runCommand(page, "first ending", /Add the first ending here/);

	// A one-beat anacrusis: the first bar becomes measure 0 implicit.
	const pickup = page.getByLabel("Pickup beats");
	await pickup.fill("1");
	await pickup.press("Tab");
	await expect(pickup).toHaveValue("1");

	// ----- Export and read the markup -----
	await page.getByRole("button", { name: "Run a command" }).click();
	await page
		.getByRole("combobox", { name: "Search commands" })
		.fill("Export MusicXML");
	const downloadPromise = page.waitForEvent("download");
	await page
		.getByRole("option", { name: /Export MusicXML/ })
		.first()
		.click();
	const download = await downloadPromise;
	const path = await download.path();
	expect(path).not.toBeNull();
	const xml = await readFile(path as string, "utf8");

	expect(xml).toContain('<measure number="0" implicit="yes">');
	expect(xml).toContain('<repeat direction="forward"/>');
	expect(xml).toContain('<repeat direction="backward" times="2"/>');
	expect(xml).toContain('<ending number="1" type="start"/>');
	expect(xml).toContain('<ending number="1" type="stop"/>');

	// ----- Import a fixture with the same form and read it in the rail -----
	const chooserPromise = page.waitForEvent("filechooser");
	await runCommand(page, "Import MusicXML", /Import MusicXML/);
	const chooser = await chooserPromise;
	await chooser.setFiles("e2e/fixtures/form.musicxml");

	await expect(page.locator(RAIL)).toContainText("Bar 0");
	await expect(page.getByLabel("Pickup beats")).toHaveValue("1");
	await expect(
		page.getByRole("button", { name: "Repeat start" }),
	).toHaveAttribute("aria-pressed", "true");
	await expect(page.getByRole("button", { name: "Ending 1" })).toHaveAttribute(
		"aria-pressed",
		"true",
	);
	await expect(page.getByRole("button", { name: "Segno" })).toHaveAttribute(
		"aria-pressed",
		"true",
	);
	await expect(page.getByRole("button", { name: "D.S." })).toHaveAttribute(
		"aria-pressed",
		"true",
	);
	await expect(page.getByLabel("Rehearsal mark at this bar")).toHaveValue("A");
	await expect(page.locator(RAIL)).toContainText("Verse");

	// The second bar carries a tempo change, read into the bar's mark.
	await page.keyboard.press("PageDown");
	await expect(page.locator(RAIL)).toContainText("Bar 1");
	await expect(page.getByLabel("Tempo at this bar")).toHaveValue("90");
});
