// File-level actions on the score: new, import, export, print, examples.
//
// These used to live inside the toolbar component. They are here so the
// command palette, the rail and the keyboard layer can all reach the same
// implementation instead of three copies drifting apart.
import { toast } from "vue-sonner";

import { EXAMPLES } from "@/core/examples";
import { exportMusicXml, importMusicXml } from "@/core/musicxml";
import { useAuthStore } from "@/stores/auth";
import { useScoreStore } from "@/stores/score";
import { useUiStore } from "@/stores/ui";

function download(filename: string, content: string, type: string) {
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

	function newScore() {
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
		const name = `${store.score.title.replace(/[^\w\- ]+/g, "") || "score"}.musicxml`;
		download(name, xml, "application/vnd.recordare.musicxml+xml");
		toast.success("MusicXML exported");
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
				store.loadScore(importMusicXml(await file.text()));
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

	function openLibrary() {
		if (!auth.user) {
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
		print,
		openLibrary,
		removePart,
	};
}
