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

/** A long score makes the playhead leave the viewport while it plays. */
function longScore(bars: number): string {
	let measures = "";
	for (let bar = 1; bar <= bars; bar++) {
		const attributes =
			bar === 1
				? `<attributes>
					<divisions>480</divisions>
					<key><fifths>0</fifths></key>
					<time><beats>4</beats><beat-type>4</beat-type></time>
					<clef><sign>G</sign><line>2</line></clef>
				</attributes>`
				: "";
		measures += `<measure number="${bar}">
			${attributes}
			<note><pitch><step>C</step><octave>5</octave></pitch><duration>480</duration><type>quarter</type></note>
			<note><pitch><step>D</step><octave>5</octave></pitch><duration>480</duration><type>quarter</type></note>
			<note><pitch><step>E</step><octave>5</octave></pitch><duration>480</duration><type>quarter</type></note>
			<note><pitch><step>F</step><octave>5</octave></pitch><duration>480</duration><type>quarter</type></note>
		</measure>`;
	}
	return `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
	<work><work-title>Follow Test</work-title></work>
	<part-list>
		<score-part id="P1"><part-name>Piano</part-name></score-part>
	</part-list>
	<part id="P1">${measures}</part>
</score-partwise>`;
}

function scrollTop(page: Page): Promise<number> {
	return page.evaluate(() => document.querySelector("main")?.scrollTop ?? -1);
}

test("playback follows the playhead until the reader scrolls, and resumes on request", async ({
	page,
}) => {
	await page.goto("/");
	await expect(page.locator(SCORE)).toBeVisible();
	await dismissStartupUi(page);

	await page.getByRole("button", { name: "Run a command" }).click();
	await page
		.getByRole("combobox", { name: "Search commands" })
		.fill("Import MusicXML");
	const chooserPromise = page.waitForEvent("filechooser");
	await page
		.getByRole("option", { name: /Import MusicXML/ })
		.first()
		.click();
	const chooser = await chooserPromise;
	await chooser.setFiles({
		name: "follow.musicxml",
		mimeType: "application/xml",
		buffer: Buffer.from(longScore(32)),
	});
	await expect(page.getByLabel("Score title")).toHaveValue("Follow Test");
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
