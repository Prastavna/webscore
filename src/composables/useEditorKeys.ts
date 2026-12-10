// The global keyboard layer. MuseScore-style note entry, plus navigation and
// command shortcuts, active whenever focus is not in a form field.
//
// Two rules keep it predictable:
//
//   1. While a dialog is open the dialog owns the keyboard. Nothing here fires,
//      so Space cannot start playback while you are reading a preview.
//   2. Anything that also appears in the command palette is executed by running
//      the registry entry, not by re-implementing it — the palette and the key
//      can never drift apart.
import { onBeforeUnmount, onMounted } from "vue";

import { getInstrument, tuningFor } from "@/core/instruments";
import type { Duration } from "@/core/model";
import { useScoreStore } from "@/stores/score";
import { useUiStore } from "@/stores/ui";

import { useCommands } from "./useCommands";

const DIGIT_DURATION: Record<string, Duration> = {
	"7": "w",
	"6": "h",
	"5": "q",
	"4": "8",
	"3": "16",
	"2": "32",
};

function inFormField(target: EventTarget | null): boolean {
	if (!(target instanceof HTMLElement)) return false;
	return (
		target instanceof HTMLInputElement ||
		target instanceof HTMLTextAreaElement ||
		target instanceof HTMLSelectElement ||
		target.isContentEditable
	);
}

export function useEditorKeys() {
	const store = useScoreStore();
	const ui = useUiStore();
	const commands = useCommands();

	function run(id: string) {
		const command = commands.value.find((c) => c.id === id);
		if (command && !command.disabled) command.run();
	}

	function onKeyDown(e: KeyboardEvent) {
		const mod = e.ctrlKey || e.metaKey;

		// A dialog on screen owns the keyboard; it handles its own Escape.
		if (ui.overlayOpen) return;

		if (mod && e.key.toLowerCase() === "k") {
			e.preventDefault();
			ui.openOverlay("palette");
			return;
		}

		// The comma every other application uses for its preferences.
		if (mod && e.key === ",") {
			e.preventDefault();
			run("settings");
			return;
		}

		// Save works everywhere, including while editing the title field.
		if (mod && e.key.toLowerCase() === "s") {
			e.preventDefault();
			run("save");
			return;
		}

		// The score's scale is a view command, so it keeps working while a form
		// field or the zoom slider has focus.
		if (mod && (e.key === "+" || e.key === "=")) {
			e.preventDefault();
			run("zoom-in");
			return;
		}
		if (mod && e.key === "-") {
			e.preventDefault();
			run("zoom-out");
			return;
		}
		if (mod && e.key === "0") {
			e.preventDefault();
			run("zoom-reset");
			return;
		}

		if (inFormField(e.target)) {
			// Escape leaves a text field and hands the keyboard back to the score.
			if (e.key === "Escape") {
				(e.target as HTMLElement).blur();
				ui.focusScore();
			}
			return;
		}

		ui.keyDown(e.key);

		if (e.key === "Escape") {
			e.preventDefault();
			if (store.hasSelection) {
				store.clearSelection();
				ui.announce("Selection cleared.");
			}
			ui.focusScore();
			return;
		}

		// Between the hands of a grand staff. Plain Alt+Arrow stays free so it
		// is never mistaken for moving a part in the list.
		if (
			e.altKey &&
			e.shiftKey &&
			(e.key === "ArrowUp" || e.key === "ArrowDown")
		) {
			e.preventDefault();
			run(e.key === "ArrowUp" ? "staff-upper" : "staff-lower");
			return;
		}

		// Alt+1..4 switches the independent voice being written. Shift is left
		// out so Alt+Shift+Arrow keeps its staff meaning above.
		if (e.altKey && !e.shiftKey && /^Digit[1-4]$/.test(e.code)) {
			e.preventDefault();
			run(`voice-${e.code.slice(5)}`);
			return;
		}

		if (mod) {
			switch (e.key.toLowerCase()) {
				case "a":
					e.preventDefault();
					if (e.shiftKey) run("assist");
					else store.selectAll();
					return;
				case "c":
					e.preventDefault();
					store.copySelection();
					return;
				case "x":
					e.preventDefault();
					store.cutSelection();
					return;
				case "v":
					e.preventDefault();
					store.pasteClipboard();
					return;
				case "d":
					e.preventDefault();
					store.duplicateSelection();
					return;
				case "z":
					e.preventDefault();
					run(e.shiftKey ? "redo" : "undo");
					return;
				case "y":
					e.preventDefault();
					run("redo");
					return;
				case "p":
					e.preventDefault();
					run("print");
					return;
			}
		}

		// Shift plus a movement key grows the range from where it began.
		if (e.shiftKey && !e.altKey) {
			switch (e.key) {
				case "ArrowLeft":
					e.preventDefault();
					store.extendSelectionBy(-1);
					return;
				case "ArrowRight":
					e.preventDefault();
					store.extendSelectionBy(1);
					return;
				case "Home":
					e.preventDefault();
					store.extendSelectionToEdge("start");
					return;
				case "End":
					e.preventDefault();
					store.extendSelectionToEdge("end");
					return;
				case "PageUp":
					e.preventDefault();
					store.extendSelectionByBar(-1);
					return;
				case "PageDown":
					e.preventDefault();
					store.extendSelectionByBar(1);
					return;
			}
		}

		switch (e.key) {
			case " ":
				e.preventDefault();
				run(e.shiftKey ? "play-from-cursor" : "play");
				return;
			case "l":
				e.preventDefault();
				run(e.shiftKey ? "loop-selection" : "loop-bar");
				return;
			case "m":
				e.preventDefault();
				run("metronome");
				return;
			case "?":
				e.preventDefault();
				run("keymap");
				return;
			case "F1":
				e.preventDefault();
				run("help");
				return;
			case "[":
				e.preventDefault();
				run("part-prev");
				return;
			case "]":
				e.preventDefault();
				run("part-next");
				return;
			case "Home":
				e.preventDefault();
				run("go-start");
				return;
			case "End":
				e.preventDefault();
				run("go-end");
				return;
			case "PageUp":
				e.preventDefault();
				run("bar-back");
				return;
			case "PageDown":
				e.preventDefault();
				run("bar-forward");
				return;
			case "ArrowLeft":
				e.preventDefault();
				store.moveCursor(-1);
				return;
			case "ArrowRight":
				e.preventDefault();
				store.moveCursor(1);
				return;
			case "ArrowUp":
				e.preventDefault();
				if (mod) store.changeString(-1);
				else store.transposeSelection(1);
				return;
			case "ArrowDown":
				e.preventDefault();
				if (mod) store.changeString(1);
				else store.transposeSelection(-1);
				return;
			case "Delete":
			case "Backspace":
				e.preventDefault();
				if (store.hasSelection) store.deleteSelection();
				else store.deleteAtCursor();
				return;
			case ".":
				e.preventDefault();
				store.toggleDot();
				return;
		}

		if (mod || e.altKey) return;

		const key = e.key.toLowerCase();
		const part = store.currentPart;
		const instr = part ? getInstrument(part.instrumentId) : null;

		// Digits: frets on fretted instruments, durations elsewhere.
		// Shift+digit always sets duration (so tab users can reach durations).
		if (/^Digit\d$/.test(e.code)) {
			const digit = e.code.slice(5);
			// A part tuning override still makes digits frets, not note lengths.
			if (part && tuningFor(part) && !e.shiftKey) {
				e.preventDefault();
				store.inputFretDigit(digit);
			} else if (DIGIT_DURATION[digit]) {
				e.preventDefault();
				store.setDuration(DIGIT_DURATION[digit]);
			}
			return;
		}

		if (key === "r") {
			e.preventDefault();
			store.insertRest();
			return;
		}

		if (/^[a-z]$/.test(key)) {
			// Pitched instruments only accept a-g; drums use their own map.
			if (instr && instr.playback !== "drums" && !/^[a-g]$/.test(key)) return;
			e.preventDefault();
			store.inputLetter(key, e.shiftKey);
		}
	}

	function onKeyUp(e: KeyboardEvent) {
		ui.keyUp(e.key);
	}

	// A key held while the tab loses focus never sends its keyup.
	function onBlur() {
		ui.clearKeys();
	}

	onMounted(() => {
		window.addEventListener("keydown", onKeyDown);
		window.addEventListener("keyup", onKeyUp);
		window.addEventListener("blur", onBlur);
	});
	onBeforeUnmount(() => {
		window.removeEventListener("keydown", onKeyDown);
		window.removeEventListener("keyup", onKeyUp);
		window.removeEventListener("blur", onBlur);
	});
}
