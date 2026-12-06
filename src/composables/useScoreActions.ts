// File-level actions on the score: new, import, export, print, examples.
//
// These used to live inside the toolbar component. They are here so the
// command palette, the rail and the keyboard layer can all reach the same
// implementation instead of three copies drifting apart.
import { toast } from "vue-sonner";

import { saveStoreToLocal } from "@/composables/useAutosave";
import { EXAMPLES } from "@/core/examples";
import { exportMusicXml, importMusicXml } from "@/core/musicxml";
import { exportMidi, importMidi } from "@/core/smf";
import { isCloudConfigured } from "@/lib/supabase";
import { useAuthStore } from "@/stores/auth";
import { useScoreStore } from "@/stores/score";
import { useUiStore } from "@/stores/ui";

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
	const auth = useAuthStore();
	const ui = useUiStore();

	function hasContent(): boolean {
		return store.score.parts.some((p) => p.events.length > 0);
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

	function newScore() {
		if (!confirmReplace("a new score")) return;
		if (
			hasContent() &&
			!confirm(
				"Start a new score? The current one will be replaced. (Undo restores it.)",
			)
		) {
			return;
		}
		store.newScore();
		ui.announce("Started a new score.");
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
	}

	/** A safe stem for a downloaded file, from whatever the score is called. */
	function fileStem(): string {
		return store.score.title.replace(/[^\w\- ]+/g, "") || "score";
	}

	function exportMidiFile() {
		try {
			download(`${fileStem()}.mid`, exportMidi(store.score), "audio/midi");
			toast.success("MIDI file exported");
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
				const bytes = new Uint8Array(await file.arrayBuffer());
				const score = importMidi(bytes);
				if (!confirmReplace("the imported MIDI file")) return;
				store.loadScore(score);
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
		input.accept = ".musicxml,.xml";
		input.addEventListener("change", async () => {
			const file = input.files?.[0];
			if (!file) return;
			try {
				const score = importMusicXml(await file.text());
				if (!confirmReplace("the imported MusicXML file")) return;
				store.loadScore(score);
				toast.success(`Imported "${store.score.title}"`);
			} catch (err) {
				toast.error(err instanceof Error ? err.message : "Import failed");
			}
		});
		input.click();
	}

	function print() {
		window.print();
	}

	/**
	 * Write now, along the exact path autosave uses.
	 *
	 * Ctrl+S is a reassurance, not a second storage mechanism: sharing the
	 * write means it cannot fork into a duplicate record or race the timer.
	 */
	async function saveNow() {
		await saveStoreToLocal(store);
	}

	function openLibrary() {
		// The library is cloud-only today. With no backend there is no account
		// to sign in to, so open the dialog and let it explain the situation
		// instead of blocking with a sign-in error.
		if (isCloudConfigured && !auth.user) {
			toast.error("Sign in with Google to open your saved scores");
			return;
		}
		ui.openOverlay("library");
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
		loadExample,
		exportXml,
		importXml,
		exportMidiFile,
		importMidiFile,
		print,
		saveNow,
		openLibrary,
		removePart,
	};
}
