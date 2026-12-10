/// <reference types="node" />

import { type Page, expect } from "@playwright/test";

/** The first-run instrument picker is not what these score-view paths test. */
export async function dismissStartupUi(page: Page) {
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

/** A score long enough to fill several systems and pages. */
export function longScore(bars: number, title = "View Test"): string {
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
	<work><work-title>${title}</work-title></work>
	<part-list>
		<score-part id="P1"><part-name>Piano</part-name></score-part>
	</part-list>
	<part id="P1">${measures}</part>
</score-partwise>`;
}

/** Import a generated score through the same command a person uses. */
export async function importLongScore(
	page: Page,
	bars: number,
	title = "View Test",
) {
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
		name: "long.musicxml",
		mimeType: "application/xml",
		buffer: Buffer.from(longScore(bars, title)),
	});
	await expect(page.getByLabel("Score title")).toHaveValue(title);
}
