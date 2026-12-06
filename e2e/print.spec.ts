import { type Page, expect, test } from "@playwright/test";

const SCORE = "#score";
const PRINT_PAGE = "#print-pages .print-page";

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

/** The same split `planPrintPages` makes, so the expected count is checkable. */
function expectedPages(
	systems: number,
	systemsPerPage: number,
	titleBlock: boolean,
): number {
	if (systems <= 0) return 1;
	let first = 0;
	let index = 0;
	while (first < systems) {
		const room =
			index === 0 && titleBlock
				? Math.max(1, systemsPerPage - 1)
				: systemsPerPage;
		first += room;
		index++;
	}
	return index;
}

test("print lays the score onto real pages", async ({ page }) => {
	// The dialog is the browser's; stand in for it so the test can look at the
	// sheet the app built instead of blocking on a modal nobody can click.
	await page.addInitScript(() => {
		(window as Window & { __printed?: boolean }).__printed = false;
		window.print = () => {
			(window as Window & { __printed?: boolean }).__printed = true;
		};
	});

	// A narrower editor fits fewer measures on a system, so a short passage
	// still spans several systems and the page planner has work to do.
	await page.setViewportSize({ width: 720, height: 900 });
	await page.goto("/");
	await expect(page.locator(SCORE)).toBeVisible();
	await dismissStartupUi(page);

	// Eight bars of quarters: enough pages that systems-per-page changes the
	// count rather than merely the number stored in the rail.
	await page.locator(SCORE).focus();
	for (let i = 0; i < 32; i++) {
		await page.keyboard.press("cdefgab"[i % 7]);
	}
	await expect
		.poll(() => page.locator(`${SCORE} svg .vf-stem`).count())
		.toBe(32);

	const systems = Number(
		await page
			.locator(`${SCORE} [data-system-count]`)
			.getAttribute("data-system-count"),
	);
	expect(systems).toBeGreaterThanOrEqual(3);

	// ----- Default page setup: A4, two systems a page, title, numbers -----
	await runCommand(page, "Print or save as PDF", /Print or save as PDF/);
	await expect
		.poll(() =>
			page.evaluate(
				() => (window as Window & { __printed?: boolean }).__printed,
			),
		)
		.toBe(true);

	const pages = page.locator(PRINT_PAGE);
	const firstRun = expectedPages(systems, 2, true);
	await expect(pages).toHaveCount(firstRun);
	// The title belongs to the first sheet only.
	await expect(pages.first().locator("h1")).toHaveText("Untitled Score");
	await expect(pages.nth(1).locator("h1")).toHaveCount(0);
	// Page numbers are on by default, and the total matches what was built.
	await expect(pages.first().locator("footer")).toHaveText(`1 / ${firstRun}`);
	// A4 is 794 CSS pixels wide at 96 dpi.
	await expect(pages.first()).toHaveAttribute("style", /width: 794px/);

	// ----- One system a page: the title no longer costs a system -----
	await page.getByLabel("Systems per page").fill("1");
	await page.getByLabel("Systems per page").press("Tab");
	await expect(page.getByLabel("Systems per page")).toHaveValue("1");

	await runCommand(page, "Print or save as PDF", /Print or save as PDF/);
	const oneSystemRun = expectedPages(systems, 1, true);
	expect(oneSystemRun).toBeGreaterThan(firstRun);
	await expect(pages).toHaveCount(oneSystemRun);
	await expect(pages.first().locator("footer")).toHaveText(
		`1 / ${oneSystemRun}`,
	);

	// ----- Letter paper changes the page box in the sheet -----
	await page.getByLabel("Page size").selectOption("letter");
	await runCommand(page, "Print or save as PDF", /Print or save as PDF/);
	await expect(pages.first()).toHaveAttribute("style", /width: 816px/);
});
