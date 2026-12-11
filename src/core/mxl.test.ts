// Compressed MusicXML tests.
//
// The archive is built here rather than checked in as a binary: a `.mxl` is a
// ZIP, and writing one in the test keeps every case — stored, deflated, a
// container that lies, an archive with no score — in the same file as the
// assertion about it.
import { describe, expect, it } from "vite-plus/test";

import { isZipArchive, readMusicXmlBytes } from "./mxl";

const SCORE = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Café</part-name></score-part></part-list></score-partwise>`;

const CONTAINER = `<?xml version="1.0" encoding="UTF-8"?>
<container><rootfiles><rootfile full-path="scores/main.musicxml" media-type="application/vnd.recordare.musicxml+xml"/></rootfiles></container>`;

interface TestEntry {
	name: string;
	data: string;
	stored?: boolean;
	encrypted?: boolean;
}

function crc32(bytes: Uint8Array): number {
	let crc = 0xffffffff;
	for (const byte of bytes) {
		crc ^= byte;
		for (let bit = 0; bit < 8; bit++) {
			crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
		}
	}
	return (crc ^ 0xffffffff) >>> 0;
}

async function deflateRaw(bytes: Uint8Array): Promise<Uint8Array> {
	const stream = new Blob([new Uint8Array(bytes)])
		.stream()
		.pipeThrough(new CompressionStream("deflate-raw"));
	return new Uint8Array(await new Response(stream).arrayBuffer());
}

function u16(value: number): number[] {
	return [value & 0xff, (value >>> 8) & 0xff];
}

function u32(value: number): number[] {
	return [
		value & 0xff,
		(value >>> 8) & 0xff,
		(value >>> 16) & 0xff,
		(value >>> 24) & 0xff,
	];
}

/** A ZIP archive in the shape a notation program writes. */
async function zip(entries: TestEntry[], comment = ""): Promise<Uint8Array> {
	const encoder = new TextEncoder();
	const local: number[] = [];
	const central: number[] = [];

	for (const entry of entries) {
		const name = encoder.encode(entry.name);
		const source = encoder.encode(entry.data);
		const body = entry.stored ? source : await deflateRaw(source);
		const method = entry.stored ? 0 : 8;
		const flags = entry.encrypted ? 0x1 : 0;
		const offset = local.length;
		const crc = crc32(source);

		local.push(
			...u32(0x04034b50),
			...u16(20),
			...u16(flags),
			...u16(method),
			...u16(0),
			...u16(0),
			...u32(crc),
			...u32(body.length),
			...u32(source.length),
			...u16(name.length),
			...u16(0),
			...name,
			...body,
		);

		central.push(
			...u32(0x02014b50),
			...u16(20),
			...u16(20),
			...u16(flags),
			...u16(method),
			...u16(0),
			...u16(0),
			...u32(crc),
			...u32(body.length),
			...u32(source.length),
			...u16(name.length),
			...u16(0),
			...u16(0),
			...u16(0),
			...u16(0),
			...u32(0),
			...u32(offset),
			...name,
		);
	}

	const directoryOffset = local.length;
	const trailer = [
		...u32(0x06054b50),
		...u16(0),
		...u16(0),
		...u16(entries.length),
		...u16(entries.length),
		...u32(central.length),
		...u32(directoryOffset),
		...u16(encoder.encode(comment).length),
		...encoder.encode(comment),
	];
	return new Uint8Array([...local, ...central, ...trailer]);
}

describe("compressed MusicXML archives", () => {
	it("reads the score the container names", async () => {
		const archive = await zip([
			{ name: "META-INF/container.xml", data: CONTAINER },
			{ name: "aaa.musicxml", data: SCORE.replace("Café", "Wrong") },
			{ name: "scores/main.musicxml", data: SCORE },
		]);
		expect(await readMusicXmlBytes(archive)).toBe(SCORE);
	});

	it("reads a stored entry as well as a deflated one", async () => {
		const archive = await zip([
			{ name: "META-INF/container.xml", data: CONTAINER, stored: true },
			{ name: "scores/main.musicxml", data: SCORE, stored: true },
		]);
		expect(await readMusicXmlBytes(archive)).toBe(SCORE);
	});

	it("reads a container path that is URI-escaped", async () => {
		const archive = await zip([
			{
				name: "META-INF/container.xml",
				data: CONTAINER.replace(
					"scores/main.musicxml",
					"scores/main%20one.musicxml",
				),
			},
			{ name: "scores/main one.musicxml", data: SCORE },
		]);
		expect(await readMusicXmlBytes(archive)).toBe(SCORE);
	});

	it("falls back to the first score when the container is missing", async () => {
		const archive = await zip([
			{ name: "notes.txt", data: "not a score" },
			{ name: "score.musicxml", data: SCORE },
		]);
		expect(await readMusicXmlBytes(archive)).toBe(SCORE);
	});

	it("ignores the archive comment when finding the directory", async () => {
		const archive = await zip(
			[{ name: "score.musicxml", data: SCORE }],
			"PK a comment that looks like a signature",
		);
		expect(await readMusicXmlBytes(archive)).toBe(SCORE);
	});

	it("passes plain MusicXML through untouched", async () => {
		expect(await readMusicXmlBytes(new TextEncoder().encode(SCORE))).toBe(
			SCORE,
		);
		expect(isZipArchive(new TextEncoder().encode(SCORE))).toBe(false);
	});

	it("names the file the container promised but the archive lacks", async () => {
		const archive = await zip([
			{ name: "META-INF/container.xml", data: CONTAINER },
			{ name: "score.musicxml", data: SCORE },
		]);
		await expect(readMusicXmlBytes(archive)).rejects.toThrow(
			/"scores\/main\.musicxml"/,
		);
	});

	it("says so when there is no score in the archive", async () => {
		const archive = await zip([{ name: "readme.txt", data: "hello" }]);
		await expect(readMusicXmlBytes(archive)).rejects.toThrow(/no MusicXML/);
	});

	it("refuses an encrypted entry", async () => {
		const archive = await zip([
			{ name: "score.musicxml", data: SCORE, encrypted: true },
		]);
		await expect(readMusicXmlBytes(archive)).rejects.toThrow(/encrypted/);
	});

	it("refuses a truncated archive", async () => {
		const archive = await zip([{ name: "score.musicxml", data: SCORE }]);
		await expect(
			readMusicXmlBytes(archive.subarray(0, archive.length - 30)),
		).rejects.toThrow(/not a valid \.mxl archive/);
	});
});
