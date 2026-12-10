import { type Page, expect, test } from "@playwright/test";

import { dismissStartupUi, importLongScore } from "./long-score";

const SCORE = "#score";

function scrollTop(page: Page): Promise<number> {
	return page.evaluate(() => document.querySelector("main")?.scrollTop ?? -1);
}

test("playback follows the playhead until the reader scrolls, and resumes on request", async ({
	page,
}) => {
	await page.goto("/");
	await expect(page.locator(SCORE)).toBeVisible();
	await dismissStartupUi(page);
	await importLongScore(page, 32, "Follow Test");
	await expect(page.locator("[data-playhead]")).toHaveCount(0);

	// Space is a real key press, so it also unlocks the audio context.
	await page.keyboard.press("Space");
	await expect(page.getByRole("button", { name: /^Stop/ })).toBeVisible();
	await expect(page.locator("[data-playhead]")).toBeVisible();

	// A deliberate scroll wins over following and stays where it was put.
	await page.evaluate(() => {
		const main = document.querySelector("main");
		if (main) main.scrollTop = 1200;
	});
	const follow = page.getByRole("button", { name: "Follow playhead" });
	await expect(follow).toBeVisible();
	await page.waitForTimeout(600);
	expect(await scrollTop(page)).toBeGreaterThan(1000);

	// The visible control brings the view back and starts following again.
	await follow.click();
	await expect(follow).toBeHidden();
	await expect.poll(() => scrollTop(page)).toBeLessThan(600);

	await page.getByRole("button", { name: /^Stop/ }).click();
	await expect(page.locator("[data-playhead]")).toHaveCount(0);
});
