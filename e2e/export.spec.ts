/// <reference types="node" />

import { readFile } from "node:fs/promises";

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

test("render a WAV file offline", async ({ page }) => {
	await page.goto("/");
	await expect(page.locator(SCORE)).toBeVisible();
	await dismissStartupUi(page);

	// A few built-in guitar notes are enough: the sampled kit is optional, so
	// this path proves the offline synth renderer without a network fetch.
	await page.locator(SCORE).click({ position: { x: 80, y: 60 } });
	await page.keyboard.press("c");
	await page.keyboard.press("d");
	await page.keyboard.press("e");

	await page.getByRole("button", { name: "Run a command" }).click();
	const search = page.getByRole("combobox", { name: "Search commands" });
	await search.fill("Export a WAV file");
	await page
		.getByRole("option", { name: /Export a WAV file/ })
		.first()
		.click();

	await expect(page.getByRole("dialog")).toBeVisible();
	await expect(
		page.getByRole("heading", { name: "Export a WAV file" }),
	).toBeVisible();

	const downloadPromise = page.waitForEvent("download", { timeout: 30_000 });
	await page
		.getByRole("dialog")
		.getByRole("button", { name: "Export WAV" })
		.click();
	const download = await downloadPromise;
	expect(download.suggestedFilename()).toMatch(/\.wav$/);
	const path = await download.path();
	expect(path).not.toBeNull();
	const bytes = await readFile(path as string);
	expect(bytes.length).toBeGreaterThan(44);
	expect(bytes.subarray(0, 4).toString()).toBe("RIFF");
	expect(bytes.subarray(8, 12).toString()).toBe("WAVE");
});
