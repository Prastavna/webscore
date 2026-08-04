// MuseScore-style keyboard entry, active whenever focus is not in a form field.
import { onBeforeUnmount, onMounted } from "vue";

import { getInstrument } from "@/core/instruments";
import type { Duration } from "@/core/model";
import { useScoreStore } from "@/stores/score";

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

	function onKeyDown(e: KeyboardEvent) {
		// Save works everywhere, including while editing the title field.
		if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
			e.preventDefault();
			void store.saveToCloud();
			return;
		}

		if (inFormField(e.target)) return;

		// Undo / redo
		if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
			e.preventDefault();
			if (e.shiftKey) store.redo();
			else store.undo();
			return;
		}
		if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
			e.preventDefault();
			store.redo();
			return;
		}

		switch (e.key) {
			case " ":
				e.preventDefault();
				store.togglePlay();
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
				if (e.ctrlKey || e.metaKey) store.changeString(-1);
				else store.transposeSelection(1);
				return;
			case "ArrowDown":
				e.preventDefault();
				if (e.ctrlKey || e.metaKey) store.changeString(1);
				else store.transposeSelection(-1);
				return;
			case "Delete":
			case "Backspace":
				e.preventDefault();
				store.deleteAtCursor();
				return;
			case ".":
				e.preventDefault();
				store.toggleDot();
				return;
		}

		if (e.ctrlKey || e.metaKey || e.altKey) return;

		const key = e.key.toLowerCase();
		const part = store.currentPart;
		const instr = part ? getInstrument(part.instrumentId) : null;

		// Digits: frets on fretted instruments, durations elsewhere.
		// Shift+digit always sets duration (so tab users can reach durations).
		if (/^Digit\d$/.test(e.code)) {
			const digit = e.code.slice(5);
			if (instr?.strings && !e.shiftKey) {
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

	onMounted(() => window.addEventListener("keydown", onKeyDown));
	onBeforeUnmount(() => window.removeEventListener("keydown", onKeyDown));
}
