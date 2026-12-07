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

async function openLibrary(page: Page) {
	await page.getByRole("button", { name: "Run a command" }).click();
	const search = page.getByRole("combobox", { name: "Search commands" });
	await search.fill("Open a saved score");
	await page
		.getByRole("option", { name: /Open a saved score/ })
		.first()
		.click();
	const dialog = page.getByRole("dialog");
	await expect(
		dialog.getByRole("heading", { name: "Your saved scores" }),
	).toBeVisible();
	return dialog;
}

test("back up the local library and restore it", async ({ page }) => {
	await page.goto("/");
	await expect(page.locator(SCORE)).toBeVisible();
	await dismissStartupUi(page);

	// One autosaved score is enough to prove the bundle and the restore.
	await page.locator(SCORE).click({ position: { x: 80, y: 60 } });
	await page.keyboard.press("c");
	await page.keyboard.press("d");
	await page.keyboard.press("e");
	await expect(page.getByText("Saved", { exact: true })).toBeVisible();

	const dialog = await openLibrary(page);
	await expect(dialog.getByRole("button", { name: /^Open / })).toBeVisible();

	const downloadPromise = page.waitForEvent("download");
	await dialog.getByRole("button", { name: "Backups" }).click();
	await dialog.getByRole("button", { name: "Back up every score" }).click();
	const download = await downloadPromise;
	expect(download.suggestedFilename()).toMatch(/^webscore-library-.*\.json$/);
	const path = await download.path();
	expect(path).not.toBeNull();

	const bundle = JSON.parse(await readFile(path as string, "utf8"));
	expect(bundle).toMatchObject({
		app: "webscore",
		kind: "library-backup",
	});
	expect(bundle.scores).toHaveLength(1);
	expect(bundle.scores[0].score.parts[0].staves[0].events).toHaveLength(3);

	// Remove the only score; the library is the thing being restored.
	await dialog.getByRole("button", { name: "Scores" }).click();
	page.on("dialog", (confirmation) => confirmation.accept());
	await dialog
		.getByRole("button", { name: /^Delete .* from this device$/ })
		.click();
	await expect(
		dialog.getByText("Nothing saved on this device yet."),
	).toBeVisible();

	await dialog.getByRole("button", { name: "Backups" }).click();
	const chooserPromise = page.waitForEvent("filechooser");
	await dialog.getByRole("button", { name: "Restore a backup" }).click();
	const chooser = await chooserPromise;
	await chooser.setFiles(path as string);

	await expect(dialog.getByRole("button", { name: /^Open / })).toBeVisible();
	await expect(
		dialog.getByText("Nothing saved on this device yet."),
	).toHaveCount(0);
});
