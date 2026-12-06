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

test("first run offers a template as well as an instrument", async ({
	page,
}) => {
	await page.goto("/");
	await expect(page.locator(SCORE)).toBeVisible();

	// The picker is already on screen for a fresh browser. The template cards
	// sit below the instrument cards and load a real score, not a blank page.
	await page.getByRole("button", { name: /Drum groove/ }).click();
	await expect(page.getByLabel("Score title")).toHaveValue("Drum Groove");
});

test("open the full template shelf from the palette", async ({ page }) => {
	page.on("dialog", (dialog) => void dialog.accept());

	await page.goto("/");
	await expect(page.locator(SCORE)).toBeVisible();
	await dismissStartupUi(page);

	await page.getByRole("button", { name: "Run a command" }).click();
	const search = page.getByRole("combobox", { name: "Search commands" });
	await search.fill("Start from a template");
	await page
		.getByRole("option", { name: /Start from a template/ })
		.first()
		.click();

	await page.getByRole("button", { name: /String quartet/ }).click();
	await expect(page.getByLabel("Score title")).toHaveValue(
		"String Quartet Sketch",
	);
	// The quartet lands as four real parts, including the alto-clef viola.
	await expect(
		page.getByRole("button", { name: /Violin 1/ }).first(),
	).toBeVisible();
	await expect(
		page.getByRole("button", { name: /Viola/ }).first(),
	).toBeVisible();
	await expect(
		page.getByRole("button", { name: /Cello/ }).first(),
	).toBeVisible();
});
