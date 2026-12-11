// Compressed MusicXML, `.mxl`.
//
// `.mxl` is a ZIP archive holding a `META-INF/container.xml` that names the
// real score, plus that score as a plain `.musicxml` entry. MuseScore, Finale,
// Sibelius and Dorico all offer it, and it is what a person usually has when a
// site hands them "the MusicXML file". Handing its bytes to the XML parser
// cannot work: the file starts with `PK` and the parser only ever sees binary.
//
// Reading it needs no library. The ZIP format is a central directory at the end
// of the file with an offset for each entry, and a browser can inflate a raw
// deflate stream through `DecompressionStream`. That keeps the offline bundle
// free of a dependency for one format.
//
// The sizes in the central directory are the guardian here: the archive is
// small, but an inflated entry need not be, so the limit is checked before the
// decompressor runs rather than after it has allocated.

/** A real score is far smaller; the cap keeps a hostile archive bounded. */
const MAX_XML_BYTES = 32 * 1024 * 1024;

/** An archive with more entries than this is not a score; do not walk it. */
const MAX_ENTRIES = 4096;

const LOCAL_HEADER = 0x04034b50;
const CENTRAL_HEADER = 0x02014b50;
const END_OF_CENTRAL_DIRECTORY = 0x06054b50;
const ZIP64_END_OF_CENTRAL_DIRECTORY_LOCATOR = 0x07064b50;
const ZIP64_END_OF_CENTRAL_DIRECTORY = 0x06064b50;

/** True when the bytes start the way any ZIP archive starts. */
export function isZipArchive(bytes: Uint8Array): boolean {
	return (
		bytes.length >= 4 &&
		bytes[0] === 0x50 &&
		bytes[1] === 0x4b &&
		((bytes[2] === 0x03 && bytes[3] === 0x04) ||
			(bytes[2] === 0x05 && bytes[3] === 0x06) ||
			(bytes[2] === 0x07 && bytes[3] === 0x08))
	);
}

interface Entry {
	name: string;
	method: number;
	flags: number;
	compressedSize: number;
	uncompressedSize: number;
	offset: number;
}

function u16(bytes: Uint8Array, at: number): number {
	return bytes[at] | (bytes[at + 1] << 8);
}

function u32(bytes: Uint8Array, at: number): number {
	return (
		(bytes[at] |
			(bytes[at + 1] << 8) |
			(bytes[at + 2] << 16) |
			(bytes[at + 3] << 24)) >>>
		0
	);
}

function u64(bytes: Uint8Array, at: number): number {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const value = view.getBigUint64(at, true);
	if (value > BigInt(Number.MAX_SAFE_INTEGER)) {
		throw new Error("That .mxl file is too large to read.");
	}
	return Number(value);
}

/** The decoder tolerates a missing BOM and a UTF-8 declaration alike. */
function decodeText(bytes: Uint8Array): string {
	return new TextDecoder("utf-8").decode(bytes);
}

/** Walk backwards over the archive comment to find the central directory. */
function findEndOfCentralDirectory(bytes: Uint8Array): number {
	// The record is 22 bytes plus a comment of at most 65535.
	const stop = Math.max(0, bytes.length - 22 - 0xffff);
	for (let at = bytes.length - 22; at >= stop; at--) {
		if (u32(bytes, at) === END_OF_CENTRAL_DIRECTORY) return at;
	}
	return -1;
}

function readEntries(bytes: Uint8Array): Entry[] {
	const eocd = findEndOfCentralDirectory(bytes);
	if (eocd < 0) throw new Error("That file is not a valid .mxl archive.");

	let total = u16(bytes, eocd + 10);
	let directoryOffset = u32(bytes, eocd + 16);

	// ZIP64 moves both values into a second record; its locator sits just
	// before the end record and points at it.
	if (total === 0xffff || directoryOffset === 0xffffffff) {
		if (
			eocd < 20 ||
			u32(bytes, eocd - 20) !== ZIP64_END_OF_CENTRAL_DIRECTORY_LOCATOR
		) {
			throw new Error("That .mxl archive is damaged.");
		}
		const zip64 = u64(bytes, eocd - 20 + 8);
		if (u32(bytes, zip64) !== ZIP64_END_OF_CENTRAL_DIRECTORY) {
			throw new Error("That .mxl archive is damaged.");
		}
		total = u64(bytes, zip64 + 32);
		directoryOffset = u64(bytes, zip64 + 48);
	}

	if (total > MAX_ENTRIES) {
		throw new Error("That .mxl archive holds too many files to be a score.");
	}
	if (directoryOffset >= bytes.length) {
		throw new Error("That .mxl archive is damaged.");
	}

	const entries: Entry[] = [];
	let at = directoryOffset;
	for (let i = 0; i < total; i++) {
		if (at + 46 > bytes.length || u32(bytes, at) !== CENTRAL_HEADER) {
			throw new Error("That .mxl archive is damaged.");
		}
		const nameLength = u16(bytes, at + 28);
		const extraLength = u16(bytes, at + 30);
		const commentLength = u16(bytes, at + 32);
		if (at + 46 + nameLength > bytes.length) {
			throw new Error("That .mxl archive is damaged.");
		}
		const name = decodeText(bytes.subarray(at + 46, at + 46 + nameLength));
		entries.push({
			name,
			method: u16(bytes, at + 10),
			flags: u16(bytes, at + 8),
			compressedSize: u32(bytes, at + 20),
			uncompressedSize: u32(bytes, at + 24),
			offset: u32(bytes, at + 42),
		});
		at += 46 + nameLength + extraLength + commentLength;
	}
	return entries;
}

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
	// The bytes are already in memory; a Blob is the shortest path from a
	// byte array to a deflate stream. The copy is small: the archive is.
	const stream = new Blob([new Uint8Array(data)])
		.stream()
		.pipeThrough(new DecompressionStream("deflate-raw"));
	return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function readEntry(bytes: Uint8Array, entry: Entry): Promise<string> {
	if (entry.flags & 0x1) {
		throw new Error("That .mxl file is encrypted.");
	}
	if (entry.uncompressedSize > MAX_XML_BYTES) {
		throw new Error(
			`That .mxl file expands to more than ${MAX_XML_BYTES / 1024 / 1024} MB.`,
		);
	}
	if (
		entry.offset + 30 > bytes.length ||
		u32(bytes, entry.offset) !== LOCAL_HEADER
	) {
		throw new Error("That .mxl archive is damaged.");
	}
	// The local header repeats the name and extra fields; the central
	// directory's sizes are the ones to trust, so only the start matters.
	const start =
		entry.offset +
		30 +
		u16(bytes, entry.offset + 26) +
		u16(bytes, entry.offset + 28);
	const end = start + entry.compressedSize;
	if (end > bytes.length) throw new Error("That .mxl archive is damaged.");
	const raw = bytes.subarray(start, end);

	if (entry.method === 0) return decodeText(raw);
	if (entry.method !== 8) {
		throw new Error(
			"That .mxl file uses a compression method this app cannot read.",
		);
	}
	const inflated = await inflateRaw(raw);
	if (inflated.length > MAX_XML_BYTES) {
		throw new Error(
			`That .mxl file expands to more than ${MAX_XML_BYTES / 1024 / 1024} MB.`,
		);
	}
	return decodeText(inflated);
}

/**
 * The path `container.xml` names as the score, if the archive carries it.
 *
 * The element is a single self-closing tag in every real file, so a scan is
 * enough here and keeps this module free of a DOM parser it would otherwise
 * need in tests and in the browser alike.
 */
function rootfilePath(container: string): string | null {
	const match = container.match(
		/<rootfile\b[^>]*\bfull-path\s*=\s*["']([^"']+)["']/,
	);
	return match ? match[1].replace(/\\/g, "/") : null;
}

function isScoreName(name: string): boolean {
	const lower = name.toLowerCase();
	return lower.endsWith(".musicxml") || lower.endsWith(".xml");
}

/**
 * The entry for a path from `container.xml`.
 *
 * OPC part names are URI-escaped, so a score called "my score.musicxml" is
 * named `my%20score.musicxml` there while the archive stores the literal name.
 * Both spellings are tried rather than guessing which convention the writer
 * used.
 */
function lookup(byName: Map<string, Entry>, path: string): Entry | undefined {
	const direct = byName.get(path.toLowerCase());
	if (direct) return direct;
	try {
		return byName.get(decodeURIComponent(path).toLowerCase());
	} catch {
		// A malformed escape is not a path this archive can hold.
		return undefined;
	}
}

/**
 * The MusicXML text inside a `.mxl`, or the bytes as text when they are plain
 * XML already.
 */
export async function readMusicXmlBytes(bytes: Uint8Array): Promise<string> {
	if (!isZipArchive(bytes)) return decodeText(bytes);

	const entries = readEntries(bytes);
	const byName = new Map<string, Entry>();
	for (const entry of entries) {
		if (!entry.name.endsWith("/")) byName.set(entry.name.toLowerCase(), entry);
	}

	const container = byName.get("meta-inf/container.xml");
	if (container) {
		const wanted = rootfilePath(await readEntry(bytes, container));
		if (wanted) {
			const entry = lookup(byName, wanted);
			if (!entry) {
				throw new Error(
					`That .mxl file names "${wanted}", but the archive does not hold it.`,
				);
			}
			return readEntry(bytes, entry);
		}
	}

	// No container, or one that names nothing: take the first real score in
	// the archive. A container is advisory, and some writers skip it.
	const score = entries.find(
		(entry) =>
			!entry.name.endsWith("/") &&
			!entry.name.toLowerCase().startsWith("meta-inf/") &&
			isScoreName(entry.name),
	);
	if (!score) {
		throw new Error("That .mxl file holds no MusicXML score.");
	}
	return readEntry(bytes, score);
}
