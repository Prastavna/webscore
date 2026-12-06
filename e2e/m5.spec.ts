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

test("select a range, copy and paste it, then loop the selection", async ({
	page,
}) => {
	await startWithNotes(page);
	const footer = page.locator("footer").first();

	// Three quarter notes are written. Start at the top and grow a two-note
	// range with shift-arrow, the keyboard equivalent of shift-click.
	await page.keyboard.press("Home");
	await page.keyboard.press("Shift+ArrowRight");
	await expect(footer).toContainText("2 events selected");

	// The selection is drawn, not only stored: notes carry the selected class
	// and the range band sits behind them.
	await expect(page.locator(`${SCORE} svg .vf-note.is-selected`).first()).toBeVisible();
	await expect(page.locator(`${SCORE} svg .selection-band`).first()).toBeVisible();

	// The practice loop can follow the selected bars rather than only the bar
	// under the caret.
	await page.keyboard.press("Shift+l");
	await expect(page.getByTitle("Looping Bar 1")).toBeVisible();
	const rail = page.locator("aside.rail");
	await expect(
		rail.getByRole("button", { name: /Loop Bar 1 · 2 events selected/ }),
	).toBeVisible();

	// Copy, move to the end and paste. It is one undo step.
	await page.keyboard.press("Control+c");
	await page.keyboard.press("End");
	await page.keyboard.press("Control+v");
	await expect
		.poll(() => page.locator(`${SCORE} svg .vf-stem`).count())
		.toBe(5);
	await expect(footer).toContainText("2 events selected");

	await page.keyboard.press("Control+z");
	await expect
		.poll(() => page.locator(`${SCORE} svg .vf-stem`).count())
		.toBe(3);
});

test("delete a selected range and bring it back with one undo", async ({
	page,
}) => {
	await startWithNotes(page);
	await page.keyboard.press("Home");
	await page.keyboard.press("Shift+End");
	await expect(page.locator("footer").first()).toContainText(
		"3 events selected",
	);
	await page.keyboard.press("Delete");
	await expect
		.poll(() => page.locator(`${SCORE} svg .vf-stem`).count())
		.toBe(0);
	await page.keyboard.press("Control+z");
	await expect
		.poll(() => page.locator(`${SCORE} svg .vf-stem`).count())
		.toBe(3);
});
