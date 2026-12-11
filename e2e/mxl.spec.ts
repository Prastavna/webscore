/// <reference types="node" />

// A compressed MusicXML file, `.mxl`, is a ZIP archive. The archive is built
// from the existing fixture here instead of being checked in as a binary, so
// the test also shows what the format actually is.

import { readFile } from "node:fs/promises";
import { deflateRawSync } from "node:zlib";

import { type Page, expect, test } from "@playwright/test";

const SCORE = "#score";

function crc32(bytes: Buffer): number {
	let crc = 0xffffffff;
	for (const byte of bytes) {
		crc ^= byte;
		for (let bit = 0; bit < 8; bit++) {
			crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
		}
	}
	return (crc ^ 0xffffffff) >>> 0;
}

function u16(value: number): Buffer {
	const buffer = Buffer.alloc(2);
	buffer.writeUInt16LE(value);
	return buffer;
}

function u32(value: number): Buffer {
	const buffer = Buffer.alloc(4);
	buffer.writeUInt32LE(value);
	return buffer;
}

interface ZipEntry {
	name: string;
	data: Buffer;
}

/** A deflated ZIP archive, the shape a notation program writes for `.mxl`. */
function zip(entries: ZipEntry[]): Buffer {
	const local: Buffer[] = [];
	const central: Buffer[] = [];
	let offset = 0;

	for (const entry of entries) {
		const name = Buffer.from(entry.name, "utf8");
		const body = deflateRawSync(entry.data);
		const crc = crc32(entry.data);
		const header = Buffer.concat([
			u32(0x04034b50),
			u16(20),
			u16(0),
			u16(8),
			u16(0),
			u16(0),
			u32(crc),
			u32(body.length),
			u32(entry.data.length),
			u16(name.length),
			u16(0),
		]);
		local.push(header, name, body);
		central.push(
			Buffer.concat([
				u32(0x02014b50),
				u16(20),
				u16(20),
				u16(0),
				u16(8),
				u16(0),
				u16(0),
				u32(crc),
				u32(body.length),
				u32(entry.data.length),
				u16(name.length),
				u16(0),
				u16(0),
				u16(0),
				u16(0),
				u32(0),
				u32(offset),
				name,
			]),
		);
		offset += header.length + name.length + body.length;
	}

	const directory = Buffer.concat(central);
	return Buffer.concat([
		...local,
		directory,
		u32(0x06054b50),
		u16(0),
		u16(0),
		u16(entries.length),
		u16(entries.length),
		u32(directory.length),
		u32(offset),
		u16(0),
	]);
}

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

test("import a compressed MusicXML file", async ({ page }) => {
	// The editor already holds a score on load, so replacing it asks to
	// confirm; this path means to replace it.
	page.on("dialog", (dialog) => void dialog.accept());

	const xml = await readFile("e2e/fixtures/simple.musicxml");
	const archive = zip([
		{
			name: "META-INF/container.xml",
			data: Buffer.from(
				`<?xml version="1.0" encoding="UTF-8"?>
<container><rootfiles><rootfile full-path="scores/smoke.musicxml" media-type="application/vnd.recordare.musicxml+xml"/></rootfiles></container>`,
				"utf8",
			),
		},
		{ name: "scores/smoke.musicxml", data: xml },
	]);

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
		name: "smoke.mxl",
		mimeType: "application/vnd.recordare.musicxml",
		buffer: archive,
	});

	await expect(page.getByLabel("Score title")).toHaveValue("Smoke Import");
	await expect(
		page.locator("[data-sonner-toast]").filter({ hasText: "Imported" }),
	).toBeVisible();
	// The same four quarter notes the plain fixture imports.
	await expect
		.poll(() => page.locator(`${SCORE} svg .vf-stem`).count())
		.toBe(4);
});
