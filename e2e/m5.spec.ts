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
	await expect(
		page.locator(`${SCORE} svg .vf-note.is-selected`).first(),
	).toBeVisible();
	await expect(
		page.locator(`${SCORE} svg .selection-band`).first(),
	).toBeVisible();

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

test("a long score draws a window and moves the caret without re-engraving", async ({
	page,
}) => {
	// 96 bars by six parts, including tab staves, is the budget score from the
	// roadmap. Build it in the test so the repository does not carry a large
	// fixture that only this path uses.
	const clefs: Record<string, string[]> = {
		piano: ["treble", "bass"],
		guitar: ["treble"],
		bass: ["bass"],
		drums: ["percussion"],
		flute: ["treble"],
		violin: ["treble"],
	};
	let serial = 0;
	const parts = Object.entries(clefs).map(([instrumentId, staffClefs]) => ({
		id: `p-${instrumentId}`,
		instrumentId,
		name: instrumentId,
		staves: staffClefs.map((clef) => ({
			id: `s-${instrumentId}-${clef}`,
			clef,
			events: Array.from({ length: 96 * 4 }, (_, i) => ({
				id: `e-${serial++}`,
				duration: "q",
				dotted: false,
				rest: false,
				notes:
					instrumentId === "drums"
						? [
								{
									midi: 36 + (i % 4),
									drum: ["kick", "snare", "hihat", "tom1"][i % 4],
								},
							]
						: [{ midi: (instrumentId === "bass" ? 36 : 60) + (i % 12) }],
			})),
		})),
	}));

	page.on("dialog", (dialog) => void dialog.accept());
	await page.goto("/");
	await expect(page.locator(SCORE)).toBeVisible();
	await dismissStartupUi(page);

	await page.getByRole("button", { name: "Run a command" }).click();
	await page
		.getByRole("combobox", { name: "Search commands" })
		.fill("Import .webscore");
	const chooserPromise = page.waitForEvent("filechooser");
	await page.getByRole("option", { name: /Import \.webscore/ }).first().click();
	const chooser = await chooserPromise;
	await chooser.setFiles({
		name: "long-score.webscore",
		mimeType: "application/json",
		buffer: Buffer.from(
			JSON.stringify({
				schemaVersion: 4,
				app: "webscore",
				savedAt: new Date().toISOString(),
				score: {
					title: "Long Score",
					composer: "",
					tempo: 120,
					timeSig: { beats: 4, beatValue: 4 },
					keyFifths: 0,
					parts,
				},
			}),
		),
	});
	await expect(page.getByLabel("Score title")).toHaveValue("Long Score");

	// Only the systems near the viewport exist in the DOM; the page still has
	// the full height so scrolling works.
	const windowStats = await page.evaluate(() => {
		const host = document.querySelector<HTMLElement>(
			"#score [data-system-count]",
		);
		return {
			rendered: Number(host?.dataset.renderedSystems ?? 0),
			total: Number(host?.dataset.systemCount ?? 0),
			staves: document.querySelectorAll("#score svg .vf-stave").length,
		};
	});
	expect(windowStats.total).toBeGreaterThan(10);
	expect(windowStats.rendered).toBeLessThan(windowStats.total);
	expect(windowStats.staves).toBeGreaterThan(0);

	// A cursor move is a class toggle, not another engraving pass. The budget
	// is generous enough for CI but far below the old full redraw.
	const cursorMs = await page.evaluate(
		() =>
			new Promise<number>((resolve) => {
				const start = performance.now();
				window.dispatchEvent(
					new KeyboardEvent("keydown", {
						key: "ArrowRight",
						bubbles: true,
					}),
				);
				requestAnimationFrame(() =>
					requestAnimationFrame(() => resolve(performance.now() - start)),
				);
			}),
	);
	expect(cursorMs).toBeLessThan(100);
});
