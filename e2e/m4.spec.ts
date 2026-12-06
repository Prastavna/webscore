/// <reference types="node" />

import { type Page, expect, test } from "@playwright/test";

const SCORE = "#score";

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

async function startWithNotes(page: Page) {
	await page.goto("/");
	await expect(page.locator(SCORE)).toBeVisible();
	await dismissStartupUi(page);
	await page.locator(SCORE).click({ position: { x: 80, y: 60 } });
	await page.keyboard.press("c");
	await page.keyboard.press("d");
	await page.keyboard.press("e");
}

test("loop a bar and mute a part", async ({ page }) => {
	await startWithNotes(page);
	const rail = page.locator("aside.rail");

	// The practice section owns the loop; the current bar is bar 1.
	const loop = rail.getByRole("button", { name: "Loop this bar" });
	await expect(loop).toBeVisible();
	await loop.click();
	await expect(page.getByTitle("Looping Bar 1")).toBeVisible();
	await expect(rail.getByTitle("Stop looping")).toBeVisible();

	// The click and the count-in are independent switches.
	const click = rail.getByRole("button", { name: "Click", exact: true });
	await click.click();
	await expect(click).toHaveAttribute("aria-pressed", "true");
	const countIn = rail.getByRole("button", { name: "Count-in", exact: true });
	await countIn.click();
	await expect(countIn).toHaveAttribute("aria-pressed", "true");

	// Mute the first part and prove the score itself is untouched: the notes
	// still draw while the mixer says they are silent.
	const noteCount = await page.locator(`${SCORE} svg .vf-stem`).count();
	const mute = rail.getByRole("button", { name: /Mute Guitar/ });
	await mute.click();
	await expect(
		rail.getByRole("button", { name: /Unmute Guitar/ }),
	).toBeVisible();
	await expect
		.poll(() => page.locator(`${SCORE} svg .vf-stem`).count())
		.toBe(noteCount);
});

test("write a chord, open the chart, and read it back", async ({ page }) => {
	await startWithNotes(page);
	await page.keyboard.press("Home");

	const input = page.getByLabel("Chord symbol on the selected note");
	await expect(input).toBeEnabled();
	await input.fill("Cmaj7");
	await input.press("Enter");

	// The symbol is drawn over the staff, not only stored in the rail.
	await expect(page.locator(`${SCORE} svg`)).toContainText("Cmaj7");

	const rail = page.locator("aside.rail");
	await rail.getByRole("button", { name: "Chart view" }).click();
	const dialog = page.getByRole("dialog");
	await expect(
		dialog.getByRole("heading", { name: "Chart view" }),
	).toBeVisible();
	await expect(dialog).toContainText("Cmaj7");
	await dialog.getByRole("button", { name: "Chord chart" }).click();
	await expect(dialog).toContainText("Cmaj7");
	await page.keyboard.press("Escape");
});

test("the library shows the score it just saved", async ({ page }) => {
	await startWithNotes(page);
	// Autosave debounces; wait for the local record before asking the library.
	await page.waitForTimeout(1200);
	await page.getByRole("button", { name: "Run a command" }).click();
	await page
		.getByRole("combobox", { name: "Search commands" })
		.fill("Open a saved score");
	await page
		.getByRole("option", { name: /Open a saved score/ })
		.first()
		.click();

	const dialog = page.getByRole("dialog");
	await expect(dialog.getByLabel("Search saved scores")).toBeVisible();
	await expect(dialog.getByLabel("Sort saved scores")).toBeVisible();
	await expect(dialog).toContainText("Guitar");
	await expect(dialog).toContainText("120 bpm");
	await expect(dialog).toContainText("C major");
	await expect(
		dialog.getByRole("button", { name: /Edit tags for/ }),
	).toBeVisible();
	await expect(
		dialog.getByRole("button", { name: /File .* in a folder/ }),
	).toBeVisible();
});
