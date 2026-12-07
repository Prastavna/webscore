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

async function openSettings(page: Page) {
	await page.keyboard.press("Control+,");
	await expect(
		page.getByRole("dialog").getByRole("heading", { name: "Settings" }),
	).toBeVisible();
}

async function isDark(page: Page): Promise<boolean> {
	return page.evaluate(() =>
		document.documentElement.classList.contains("dark"),
	);
}

test("choose Dark, reload and keep it, then return to Light", async ({
	page,
}) => {
	await page.goto("/");
	await expect(page.locator(SCORE)).toBeVisible();
	await dismissStartupUi(page);

	await openSettings(page);
	const settings = page.getByRole("dialog");

	await settings.getByRole("button", { name: "Dark", exact: true }).click();
	expect(await isDark(page)).toBe(true);

	// The score sheet is paper, not interface: it stays white in the dark.
	const sheet = await page.locator(".sheet").evaluate((element) => {
		return getComputedStyle(element).backgroundColor;
	});
	expect(sheet).toBe("rgb(255, 255, 255)");

	// The dark palette actually reaches the body, not only the class.
	const body = await page.evaluate(() => {
		return getComputedStyle(document.body).backgroundColor;
	});
	expect(body).not.toBe("rgb(244, 245, 246)");

	// The shell is still a dark bar, so its wordmark must stay light.
	const wordmark = await page
		.locator(".wordmark")
		.evaluate((element) => getComputedStyle(element).color);
	expect(wordmark).toBe("rgb(255, 255, 255)");

	// The choice belongs to this browser and survives a reload.
	await page.reload();
	await expect(page.locator(SCORE)).toBeVisible();
	await dismissStartupUi(page);
	expect(await isDark(page)).toBe(true);

	await openSettings(page);
	await settings.getByRole("button", { name: "Light", exact: true }).click();
	expect(await isDark(page)).toBe(false);
});

test("the command palette cycles System, Light and Dark", async ({ page }) => {
	await page.goto("/");
	await expect(page.locator(SCORE)).toBeVisible();
	await dismissStartupUi(page);

	// Start from a known place regardless of the host's colour-scheme.
	await openSettings(page);
	const settings = page.getByRole("dialog");
	await settings.getByRole("button", { name: "System", exact: true }).click();
	await page.keyboard.press("Escape");

	await page.getByRole("button", { name: "Run a command" }).click();
	await page.getByRole("combobox", { name: "Search commands" }).fill("theme");
	await page.keyboard.press("Enter");

	// System → Light on the first press.
	expect(await isDark(page)).toBe(false);

	// Light → Dark on the second.
	await page.getByRole("button", { name: "Run a command" }).click();
	await page.getByRole("combobox", { name: "Search commands" }).fill("theme");
	await page.keyboard.press("Enter");
	expect(await isDark(page)).toBe(true);

	// Dark → System on the third, which follows the host's current answer.
	const systemDark = await page.evaluate(
		() => window.matchMedia("(prefers-color-scheme: dark)").matches,
	);
	await page.getByRole("button", { name: "Run a command" }).click();
	await page.getByRole("combobox", { name: "Search commands" }).fill("theme");
	await page.keyboard.press("Enter");
	expect(await isDark(page)).toBe(systemDark);
});
