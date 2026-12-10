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

test("the AI selection dialog names the passage and asks for a key", async ({
	page,
}) => {
	await startWithNotes(page);
	await page.keyboard.press("Home");
	await page.keyboard.press("Shift+ArrowRight");

	const rail = page.locator("aside.rail");
	await rail
		.getByRole("button", { name: "Edit the selection with AI" })
		.click();
	const dialog = page.getByRole("dialog");
	await expect(
		dialog.getByRole("heading", { name: "Edit the selection with AI" }),
	).toBeVisible();
	await expect(dialog).toContainText("2 events selected");
	await expect(dialog).toContainText("Add an AI provider");
	await expect(dialog.getByLabel("Provider")).toHaveValue("anthropic");
	await dialog.getByLabel("Provider").selectOption("openai");
	await expect(
		dialog.getByRole("textbox", { name: "Model", exact: true }),
	).toHaveAttribute("placeholder", "gpt-4o");
	await expect(dialog.getByLabel("API key")).toHaveValue("");
	await expect(dialog).toContainText("input tokens");
	await expect(
		dialog.getByRole("button", { name: "Edit the selection" }),
	).toBeDisabled();
	// The task list is the selection-scoped set, not the whole composer.
	await expect(
		dialog.getByRole("button", { name: "Simplify this rhythm" }),
	).toBeVisible();
	await expect(
		dialog.getByRole("button", { name: "Reharmonize" }),
	).toBeVisible();
	await page.keyboard.press("Escape");
});

test("help is searchable, the tour walks the page and the sample opens", async ({
	page,
}) => {
	page.on("dialog", (dialog) => void dialog.accept());
	await page.goto("/");
	await expect(page.locator(SCORE)).toBeVisible();
	await dismissStartupUi(page);

	// Search the short help, not the full user guide.
	await page.getByRole("button", { name: "Run a command" }).click();
	await page
		.getByRole("combobox", { name: "Search commands" })
		.fill("Open help");
	await page
		.getByRole("option", { name: /Open help/ })
		.first()
		.click();
	const help = page.getByRole("dialog");
	await expect(help.getByRole("heading", { name: "Help" })).toBeVisible();
	await help.getByLabel("Search help").fill("clipboard");
	await help
		.getByRole("option", { name: "Select, copy and paste a range" })
		.click();
	await expect(help).toContainText("Ctrl/Cmd+C copies");
	await page.keyboard.press("Escape");

	// The tour highlights live targets and settles after Skip.
	await page.getByRole("button", { name: "Run a command" }).click();
	await page
		.getByRole("combobox", { name: "Search commands" })
		.fill("Take the 60-second tour");
	await page.getByRole("option", { name: /Take the 60-second tour/ }).click();
	const tour = page.getByRole("dialog");
	await expect(
		tour.getByRole("heading", { name: "The page is the editor" }),
	).toBeVisible();
	await tour.getByRole("button", { name: "Next" }).click();
	await expect(
		tour.getByRole("heading", { name: "The rail holds the piece" }),
	).toBeVisible();
	await tour.getByRole("button", { name: "Skip", exact: true }).click();
	await expect(tour).toBeHidden();
	await expect
		.poll(() => page.evaluate(() => localStorage.getItem("webscore.tourSeen")))
		.toBe("1");

	// The sample project gives a new person a real band score to explore.
	await page.getByRole("button", { name: "Run a command" }).click();
	await page
		.getByRole("combobox", { name: "Search commands" })
		.fill("Open the sample project");
	await page.getByRole("option", { name: /Open the sample project/ }).click();
	await expect(page.getByLabel("Score title")).toHaveValue(
		"Beggin'-Style Jam (B minor)",
	);
});

test("keyboard focus reaches the score and the score reads as text", async ({
	page,
}) => {
	await page.goto("/");
	await expect(page.locator(SCORE)).toBeVisible();
	await dismissStartupUi(page);

	// The skip link is reachable from the keyboard and lands on the score
	// region. A browser that restores focus near the end of the page may need a
	// few Tabs to wrap around to it.
	const skip = page.getByRole("link", { name: "Skip to the score" });
	for (let i = 0; i < 12; i++) {
		if (await skip.evaluate((el) => el === document.activeElement)) break;
		await page.keyboard.press("Tab");
	}
	await expect(skip).toBeFocused();
	await page.keyboard.press("Enter");
	await expect(page.locator(SCORE)).toBeFocused();
	await expect(page.locator(SCORE)).toHaveAttribute(
		"aria-roledescription",
		"score editor",
	);

	await page.locator(SCORE).click({ position: { x: 80, y: 60 } });
	await page.keyboard.press("c");
	await page.keyboard.press("d");

	await page.getByRole("button", { name: "Run a command" }).click();
	await page
		.getByRole("combobox", { name: "Search commands" })
		.fill("Read the score as text");
	await page.getByRole("option", { name: /Read the score as text/ }).click();
	const dialog = page.getByRole("dialog");
	await expect(
		dialog.getByRole("heading", { name: "Read the score as text" }),
	).toBeVisible();
	await expect(dialog).toContainText("Bar 1");
	await expect(dialog).toContainText("quarter");
	await expect(dialog.getByLabel("Score text")).toBeFocused();
	await page.keyboard.press("Escape");
});

test("diagnostics are opt-in and show the local funnel", async ({ page }) => {
	await page.goto("/");
	await expect(page.locator(SCORE)).toBeVisible();
	await dismissStartupUi(page);

	const open = async () => {
		await page.getByRole("button", { name: "Run a command" }).click();
		await page
			.getByRole("combobox", { name: "Search commands" })
			.fill("Open privacy and diagnostics");
		await page
			.getByRole("option", { name: /Open privacy and diagnostics/ })
			.first()
			.click();
		return page.getByRole("dialog");
	};

	let dialog = await open();
	await expect(
		dialog.getByRole("heading", { name: "Privacy and diagnostics" }),
	).toBeVisible();
	const share = dialog.getByRole("checkbox", {
		name: /Share anonymous usage events/,
	});
	await expect(share).not.toBeChecked();
	await expect(dialog).toContainText("No remote endpoint is configured");
	await share.check();
	await page.keyboard.press("Escape");

	// A first note becomes one local funnel event, with no score content.
	await page.locator(SCORE).click({ position: { x: 80, y: 60 } });
	await page.keyboard.press("c");

	dialog = await open();
	await expect(dialog).toContainText("first_note");
	await expect(dialog).toContainText("Events");
	await expect(dialog.getByRole("button", { name: /Export/ })).toBeVisible();
	await expect(dialog.getByRole("button", { name: /Send now/ })).toHaveCount(0);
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
	await page
		.getByRole("option", { name: /Import \.webscore/ })
		.first()
		.click();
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
