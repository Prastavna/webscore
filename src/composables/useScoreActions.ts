// File-level actions on the score: new, import, export, print, examples.
//
// These used to live inside the toolbar component. They are here so the
// command palette, the rail and the keyboard layer can all reach the same
// implementation instead of three copies drifting apart.
import { nextTick } from "vue";
import { toast } from "vue-sonner";

import {
	cancelPendingAutosave,
	saveStoreToLocal,
} from "@/composables/useAutosave";
import { EXAMPLES } from "@/core/examples";
import { partEvents } from "@/core/model";
import { exportMusicXml, importMusicXml } from "@/core/musicxml";
import { readMusicXmlBytes } from "@/core/mxl";
import { exportMidi, importMidi } from "@/core/smf";
import { exportWebscore, importWebscore } from "@/core/webscore";
import { downloadLibraryBackup, restoreLibraryBackup } from "@/lib/backup";
import { exportPng, exportSvg } from "@/lib/export-image";
import {
	type LocalScoreMeta,
	getLocalScore,
	markLastScore,
	touchLocalScore,
} from "@/lib/local-store";
import { clearPrintPages, preparePrintPages } from "@/lib/print-sheet";
import { useAuthStore } from "@/stores/auth";
import { useDiagnosticsStore } from "@/stores/diagnostics";
import { useScoreStore } from "@/stores/score";
import { useUiStore } from "@/stores/ui";

/** A real score is far smaller; the cap keeps the parser's work bounded. */
const MAX_MIDI_BYTES = 4 * 1024 * 1024;

/** A `.mxl` is read whole before it is unpacked, so it needs its own cap. */
const MAX_XML_FILE_BYTES = 64 * 1024 * 1024;

function download(filename: string, content: BlobPart, type: string) {
	const blob = new Blob([content], { type });
	const url = URL.createObjectURL(blob);
	const a = document.createElement("a");
	a.href = url;
	a.download = filename;
	a.click();
	URL.revokeObjectURL(url);
}

export function useScoreActions() {
	const store = useScoreStore();
	const ui = useUiStore();
	const diagnostics = useDiagnosticsStore();

	function hasContent(): boolean {
		return store.score.parts.some((p) => partEvents(p).length > 0);
	}

	/**
	 * Warn before a replacement could lose work that has not reached disk.
	 *
	 * `kind` names the incoming thing — "a new score", "\"Sonatina\"" — so the
	 * question reads as a sentence rather than as a generic guard. The caller
	 * still keeps whatever content confirmation it already had; this one is
	 * about the autosave state, not about whether notes exist.
	 */
	function confirmReplace(kind: string): boolean {
		if (!store.hasUnsavedChanges) return true;
		return confirm(
			`You have changes that are not saved yet. Replace this score with ${kind}?`,
		);
	}

	function newScore(): boolean {
		if (!confirmReplace("a new score")) return false;
		if (
			hasContent() &&
			!confirm(
				"Start a new score? The current one will be replaced. (Undo restores it.)",
			)
		) {
			return false;
		}
		store.newScore();
		ui.announce("Started a new score.");
		return true;
	}

	/**
	 * Open a record from this device as the editor's score.
	 *
	 * Shared by the library screen and the palette's recent list, so the
	 * bookkeeping around a switch — the last-score pointer, the write autosave
	 * queued for the old score, the cloud owner — has one implementation.
	 * Returns false when the person cancels or nothing was opened.
	 */
	async function openLocalScore(
		meta: Pick<LocalScoreMeta, "id" | "title">,
	): Promise<boolean> {
		let record;
		try {
			record = await getLocalScore(meta.id);
		} catch (err) {
			toast.error(
				err instanceof Error ? err.message : "Could not open that score",
			);
			return false;
		}
		if (!record) {
			toast.error("That score is no longer on this device");
			return false;
		}
		if (!confirmReplace(`"${record.title}"`)) return false;

		store.loadScore(record.score);
		store.setLocalId(record.id);
		store.cloudId = record.cloudId ?? null;
		store.cloudVersion = record.cloudVersion ?? null;
		store.cloudOwnerId = record.cloudOwnerId ?? null;
		store.cloudConflict = null;
		store.reconcileCloudOwner(useAuthStore().user?.id ?? null);
		// Replacing the score looks like an edit to autosave's watcher. It is
		// not: the record already holds exactly this score, so drop the write
		// it queued and leave the record's updated time alone.
		await nextTick();
		cancelPendingAutosave();
		store.markSaved();
		markLastScore(record.id);
		// Opening is not an edit; it only moves the record to the top of
		// "Recent" without pretending the notes changed.
		void touchLocalScore(record.id);
		ui.announce(`Opened ${record.title}.`);
		diagnostics.record("score_opened", { source: "device" });
		toast.success(`Opened "${record.title}"`);
		return true;
	}

	function loadExample(id: string) {
		const example = EXAMPLES.find((x) => x.id === id);
		if (!example) return;
		if (!confirmReplace(`"${example.name}"`)) return;
		if (
			hasContent() &&
			!confirm(
				`Replace the current score with "${example.name}"? (Undo restores it.)`,
			)
		) {
			return;
		}
		store.loadScore(example.build());
		diagnostics.record("sample_opened", { example: example.id });
		toast.success(`Loaded "${store.score.title}"`);
	}

	function exportXml() {
		const xml = exportMusicXml(store.score);
		download(
			`${fileStem()}.musicxml`,
			xml,
			"application/vnd.recordare.musicxml+xml",
		);
		toast.success("MusicXML exported");
		diagnostics.record("score_exported", { format: "musicxml" });
	}

	/** A safe stem for a downloaded file, from whatever the score is called. */
	function fileStem(): string {
		return store.score.title.replace(/[^\w\- ]+/g, "") || "score";
	}

	function exportWebscoreFile() {
		try {
			download(
				`${fileStem()}.webscore`,
				exportWebscore(store.score),
				"application/json",
			);
			toast.success("Score file exported");
			diagnostics.record("score_exported", { format: "webscore" });
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "Export failed");
		}
	}

	function importWebscoreFile() {
		const input = document.createElement("input");
		input.type = "file";
		input.accept = ".webscore,.json,application/json";
		input.addEventListener("change", async () => {
			const file = input.files?.[0];
			if (!file) return;
			try {
				// Parse before asking: a broken file should not make anyone decide
				// whether to throw away the score they already have open.
				const score = importWebscore(await file.text());
				if (!confirmReplace("the imported .webscore file")) return;
				store.loadScore(score);
				diagnostics.record("score_imported", { format: "webscore" });
				toast.success(`Imported "${store.score.title}"`);
			} catch (err) {
				toast.error(err instanceof Error ? err.message : "Import failed");
			}
		});
		input.click();
	}

	function exportSvgFile() {
		try {
			exportSvg(`${fileStem()}.svg`);
			toast.success("SVG image exported");
			diagnostics.record("score_exported", { format: "svg" });
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "Export failed");
		}
	}

	async function exportPngFile() {
		try {
			await exportPng(`${fileStem()}.png`);
			toast.success("PNG image exported");
			diagnostics.record("score_exported", { format: "png" });
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "Export failed");
		}
	}

	function exportMidiFile() {
		try {
			download(`${fileStem()}.mid`, exportMidi(store.score), "audio/midi");
			toast.success("MIDI file exported");
			diagnostics.record("score_exported", { format: "midi" });
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "Export failed");
		}
	}

	function importMidiFile() {
		const input = document.createElement("input");
		input.type = "file";
		input.accept = ".mid,.midi,audio/midi";
		input.addEventListener("change", async () => {
			const file = input.files?.[0];
			if (!file) return;
			try {
				if (file.size > MAX_MIDI_BYTES) {
					toast.error(
						`That MIDI file is ${(file.size / 1024 / 1024).toFixed(0)} MB — the limit is ${MAX_MIDI_BYTES / 1024 / 1024} MB.`,
					);
					return;
				}
				const bytes = new Uint8Array(await file.arrayBuffer());
				const score = importMidi(bytes);
				if (!confirmReplace("the imported MIDI file")) return;
				store.loadScore(score);
				diagnostics.record("score_imported", { format: "midi" });
				toast.success(`Imported "${store.score.title}"`);
			} catch (err) {
				toast.error(err instanceof Error ? err.message : "Import failed");
			}
		});
		input.click();
	}

	/** Opens the OS file picker without needing an <input> in the markup. */
	function importXml() {
		const input = document.createElement("input");
		input.type = "file";
		// `.mxl` is the compressed form the notation programs hand out; the
		// reader accepts it as well as plain XML, so the picker must not hide
		// it.
		input.accept = ".musicxml,.xml,.mxl,application/vnd.recordare.musicxml";
		input.addEventListener("change", async () => {
			const file = input.files?.[0];
			if (!file) return;
			try {
				if (file.size > MAX_XML_FILE_BYTES) {
					toast.error(
						`That MusicXML file is ${(file.size / 1024 / 1024).toFixed(0)} MB — the limit is ${MAX_XML_FILE_BYTES / 1024 / 1024} MB.`,
					);
					return;
				}
				// A `.mxl` is a ZIP, so its bytes are unpacked before the XML
				// parser sees them; a plain `.musicxml` passes through as text.
				const score = importMusicXml(
					await readMusicXmlBytes(new Uint8Array(await file.arrayBuffer())),
				);
				if (!confirmReplace("the imported MusicXML file")) return;
				store.loadScore(score);
				diagnostics.record("score_imported", { format: "musicxml" });
				toast.success(`Imported "${store.score.title}"`);
			} catch (err) {
				toast.error(err instanceof Error ? err.message : "Import failed");
			}
		});
		input.click();
	}

	/**
	 * Print is also the PDF export: every browser's dialog offers "Save as
	 * PDF", and that keeps pagination and fonts in the browser's hands rather
	 * than in a PDF library that would have to re-engrave the score.
	 *
	 * The score is already drawn on screen; the sheet clones it and crops one
	 * system-boundary page per sheet box, so the browser paginates real pages
	 * rather than slicing a staff in half. The sheet is hidden on screen and
	 * removed once the dialog closes (or on the next attempt, if a browser
	 * never fires `afterprint`).
	 */
	function downloadPdf() {
		if (!preparePrintPages(store.score)) {
			toast.error("The score is still being drawn — try again in a moment.");
			return;
		}
		const clear = () => {
			window.removeEventListener("afterprint", clear);
			clearPrintPages();
		};
		window.addEventListener("afterprint", clear, { once: true });
		diagnostics.record("score_printed", {
			pages: document.querySelectorAll("#print-pages .print-page").length,
		});
		toast.info("Choose 'Save as PDF' in the print dialog");
		// One tick so the page and the toast paint before the modal dialog
		// blocks the window.
		window.setTimeout(() => window.print(), 150);
	}

	function print() {
		downloadPdf();
	}

	/**
	 * Write now, along the exact path autosave uses.
	 *
	 * Ctrl+S is a reassurance, not a second storage mechanism: sharing the
	 * write means it cannot fork into a duplicate record or race the timer.
	 */
	async function saveNow() {
		await saveStoreToLocal(store);
		diagnostics.record("score_saved", { source: "local" });
	}

	function openLibrary() {
		// Every score autosaves on this device, so the library is useful before
		// anyone has an account. The dialog explains and offers the cloud copy
		// when a backend is configured; no sign-in gate belongs here.
		ui.openOverlay("library");
	}

	/** Download every local score as one file the library can restore. */
	async function backupLibrary() {
		try {
			const { count } = await downloadLibraryBackup();
			toast.success(
				count === 0
					? "The library is empty, but the backup file is ready"
					: `Backed up ${count} ${count === 1 ? "score" : "scores"}`,
			);
			ui.announce(
				count === 0
					? "Library backup downloaded. There were no scores in it."
					: `Library backup downloaded with ${count} ${count === 1 ? "score" : "scores"}.`,
			);
			diagnostics.record("library_backed_up", { scores: count });
		} catch (err) {
			toast.error(
				err instanceof Error ? err.message : "Could not back up the library",
			);
		}
	}

	/** Pick a backup file and add the scores it holds, without overwriting. */
	function restoreLibrary(
		after?: (result: {
			added: number;
			skipped: number;
			total: number;
		}) => void | Promise<void>,
	) {
		const input = document.createElement("input");
		input.type = "file";
		input.accept = ".json,application/json";
		input.addEventListener("change", async () => {
			const file = input.files?.[0];
			if (!file) return;
			try {
				const result = await restoreLibraryBackup(await file.text());
				const { added, skipped, total } = result;
				if (added === 0) {
					toast.info(
						total === 0
							? "That backup contains no scores"
							: "Every score in that backup is already on this device",
					);
				} else {
					toast.success(
						`Restored ${added} ${added === 1 ? "score" : "scores"}` +
							(skipped ? `, skipped ${skipped} already here` : ""),
					);
				}
				ui.announce(
					added === 0
						? "The backup did not add a score."
						: `Restored ${added} ${added === 1 ? "score" : "scores"}.`,
				);
				diagnostics.record("library_restored", { added, skipped, total });
				await after?.(result);
				if (added > 0) ui.openOverlay("library");
			} catch (err) {
				toast.error(
					err instanceof Error ? err.message : "Could not restore that backup",
				);
			}
		});
		input.click();
	}

	function removePart(index: number) {
		if (store.score.parts.length <= 1) {
			toast.error("A score needs at least one instrument");
			return;
		}
		if (confirm(`Remove "${store.score.parts[index].name}"?`)) {
			store.removePart(index);
		}
	}

	return {
		hasContent,
		newScore,
		openLocalScore,
		loadExample,
		exportXml,
		importXml,
		exportWebscoreFile,
		importWebscoreFile,
		exportMidiFile,
		importMidiFile,
		exportSvgFile,
		exportPngFile,
		print,
		downloadPdf,
		saveNow,
		openLibrary,
		backupLibrary,
		restoreLibrary,
		removePart,
	};
}
