import { expect, test } from "@playwright/test";

import { dismissStartupUi, importLongScore } from "./long-score";

const SCORE = "#score";
const CANVAS = "#score > div";

test.use({ viewport: { width: 1440, height: 900 } });

test("the view controls zoom the score and spread two pages on a wide screen", async ({
	page,
}) => {
	await page.goto("/");
	await expect(page.locator(SCORE)).toBeVisible();
	await dismissStartupUi(page);
	await importLongScore(page, 24, "View Test");

	const canvas = page.locator(CANVAS);
	await expect(canvas).toHaveAttribute("data-paged", "0");

	// The split control belongs to wide windows and shows a real page spread.
	const twoPages = page.getByRole("button", { name: "Show two pages" });
	await expect(twoPages).toBeVisible();
	await twoPages.click();
	await expect(canvas).toHaveAttribute("data-paged", "1");
	await expect
		.poll(async () => Number(await canvas.getAttribute("data-pages")))
		.toBeGreaterThan(1);
	const overflow = await page.evaluate(() => {
		const main = document.querySelector("main");
		return main ? main.scrollWidth - main.clientWidth : -1;
	});
	expect(overflow).toBeLessThanOrEqual(1);

	// The scale is the reader's, not the print layout's.
	const percent = page.locator("output");
	await expect(percent).toHaveText("100%");
	await page.getByRole("button", { name: "Zoom in" }).click();
	await expect(percent).toHaveText("110%");
	await page.keyboard.press("Control+0");
	await expect(percent).toHaveText("100%");

	// Printing still uses the continuous score underneath, then the spread
	// returns for the reader.
	await page.evaluate(() => {
		window.print = () => {};
	});
	await page.getByRole("button", { name: "Run a command" }).click();
	await page
		.getByRole("combobox", { name: "Search commands" })
		.fill("Print or save as PDF");
	await page
		.getByRole("option", { name: /Print or save as PDF/ })
		.first()
		.click();
	await expect
		.poll(() => page.locator("#print-pages .print-page").count())
		.toBeGreaterThan(0);
	await expect(canvas).toHaveAttribute("data-paged", "1");

	// The setting survives a narrow window, where the spread falls back to one
	// continuous score and the control goes away.
	await page.setViewportSize({ width: 1200, height: 900 });
	await expect(canvas).toHaveAttribute("data-paged", "0");
	await expect(twoPages).toBeHidden();

	await page.setViewportSize({ width: 1440, height: 900 });
	await expect(canvas).toHaveAttribute("data-paged", "1");
	await expect(
		page.getByRole("button", { name: "Show one page" }),
	).toBeVisible();

	await page.getByRole("button", { name: "Show one page" }).click();
	await expect(canvas).toHaveAttribute("data-paged", "0");
});
