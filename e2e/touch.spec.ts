/// <reference types="node" />

import { type Page, expect, test } from "@playwright/test";

const SCORE = "#score";

/** The first-run instrument picker is not what this path is about. */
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

/** Open the palette through the visible button: Ctrl/Cmd+K is desktop-only. */
async function runCommand(page: Page, query: string, name: RegExp) {
	await page.getByRole("button", { name: "Run a command" }).click();
	await page.getByRole("combobox", { name: "Search commands" }).fill(query);
	await page.getByRole("option", { name }).first().click();
}

test.use({
	viewport: { width: 390, height: 844 },
	hasTouch: true,
	isMobile: true,
});

test("write with the on-screen keybed and keep the phone layout in bounds", async ({
	page,
}) => {
	await page.goto("/");
	await expect(page.locator(SCORE)).toBeVisible();
	await dismissStartupUi(page);

	// A fretted default score would show a fretboard; add a piano so the keybed
	// is the surface under test.
	await runCommand(page, "Piano", /Add Piano/);

	const entry = page.getByRole("group", { name: "Touch note entry" });
	await expect(entry).toBeVisible();

	const keybed = entry.getByRole("group", { name: "Piano keybed" });
	await expect(keybed).toBeVisible();
	const middleC = keybed.getByRole("button", {
		name: "Play C4",
		exact: true,
	});
	await expect(middleC).toBeVisible();

	// Three taps are three written notes, each with a stem. An empty measure
	// draws a whole-bar rest, which has no stem and must not be counted.
	for (let i = 0; i < 3; i++) await middleC.tap();
	await expect
		.poll(() => page.locator(`${SCORE} svg .vf-stem`).count())
		.toBe(3);

	// The duration and rest controls are part of the same surface.
	const half = entry.getByRole("button", { name: "Half note", exact: true });
	await half.tap();
	await expect(half).toHaveAttribute("aria-pressed", "true");
	await entry.getByRole("button", { name: "Write a rest", exact: true }).tap();

	// A phone should never have to scroll sideways to reach the page.
	const overflow = await page.evaluate(
		() => document.documentElement.scrollWidth - window.innerWidth,
	);
	expect(overflow).toBeLessThanOrEqual(1);

	// Re-engraving briefly empties the canvas. The scroll position must survive
	// it, or a long score on a phone jumps back to the top on every scroll.
	const scrolled = await page.evaluate(() => {
		const main = document.querySelector("main");
		if (!main) return 0;
		main.scrollTop = 120;
		return main.scrollTop;
	});
	expect(scrolled).toBeGreaterThan(0);
	await page.waitForTimeout(300);
	const keptScroll = await page.evaluate(
		() => document.querySelector("main")?.scrollTop ?? 0,
	);
	expect(keptScroll).toBe(scrolled);
	await page.evaluate(() => {
		const main = document.querySelector("main");
		if (main) main.scrollTop = 0;
	});

	// The rail starts folded on a coarse pointer; opening it must not push the
	// page sideways, and closing it again gives the score back.
	const showRail = page.getByRole("button", {
		name: "Show editing panels",
	});
	await expect(showRail).toBeVisible();
	await showRail.tap();
	await expect(page.locator("#rail-panels")).toBeVisible();
	const expandedOverflow = await page.evaluate(
		() => document.documentElement.scrollWidth - window.innerWidth,
	);
	expect(expandedOverflow).toBeLessThanOrEqual(1);
	await page.getByRole("button", { name: "Hide editing panels" }).tap();
	await expect(page.locator("#rail-panels")).toBeHidden();

	// The masthead toggle is the visible way in without a keyboard.
	const toggle = page.getByRole("button", {
		name: "Touch entry",
		exact: true,
	});
	await expect(toggle).toHaveAttribute("aria-pressed", "true");
	await toggle.tap();
	await expect(entry).toBeHidden();
	await toggle.tap();
	await expect(entry).toBeVisible();

	// The command palette can hide and show it too.
	await runCommand(page, "touch entry", /Hide the touch entry/);
	await expect(entry).toBeHidden();
	await runCommand(page, "touch entry", /Show the touch entry/);
	await expect(entry).toBeVisible();
});

test("double-tap places a pitch and a long press selects the note", async ({
	page,
}) => {
	await page.goto("/");
	await expect(page.locator(SCORE)).toBeVisible();
	await dismissStartupUi(page);
	await expect(page.locator(`${SCORE} .vf-stave`).first()).toBeVisible();
	// The first engraving is one animation frame behind the shell; let the
	// resize pass settle before reading geometry.
	await page.waitForTimeout(200);

	const staff = await page.evaluate(() => {
		const el = document.querySelector("#score .vf-stave");
		if (!el) return null;
		const rect = el.getBoundingClientRect();
		return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
	});
	expect(staff).not.toBeNull();
	if (!staff) return;

	// The middle line of a treble staff is written B4. On a guitar that sounds
	// B3 — the open second string — so the tab position is checkable too.
	const x = staff.x + 120;
	const y = staff.y + staff.height / 2;
	await page.touchscreen.tap(x, y);
	await page.waitForTimeout(50);
	await page.touchscreen.tap(x, y);
	await expect
		.poll(() => page.locator(`${SCORE} svg .vf-stem`).count())
		.toBe(1);

	await page.waitForTimeout(600);
	const note = await page.locator(`${SCORE} .vf-note`).first().boundingBox();
	expect(note).not.toBeNull();
	if (!note) return;

	// Playwright has no long-press helper; dispatch the pointer sequence the
	// browser would send, then let the app's own timer fire.
	async function touch(type: string, clientX: number, clientY: number) {
		await page.evaluate(
			({ type, clientX, clientY }) => {
				document.querySelector("#score")?.dispatchEvent(
					new PointerEvent(type, {
						bubbles: true,
						cancelable: true,
						pointerId: 7,
						pointerType: "touch",
						isPrimary: true,
						button: type === "pointermove" ? -1 : 0,
						buttons: 1,
						clientX,
						clientY,
					}),
				);
			},
			{ type, clientX, clientY },
		);
	}

	const noteX = note.x + note.width / 2;
	await touch("pointerdown", noteX, y);
	await page.waitForTimeout(650);
	await expect(
		page.locator(`${SCORE} .vf-note.is-selected`).first(),
	).toBeVisible();
	const readout = await page.locator("footer").innerText();
	expect(readout).toContain("B4");
	expect(readout).toContain("string 2");
	await touch("pointerup", noteX, y);
	await expect(
		page.locator(`${SCORE} .vf-note.is-selected`).first(),
	).toBeVisible();
});
