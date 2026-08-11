// Preferences that outlive a score.
//
// Everything here is a fact about the person rather than about the music —
// which instrument they reach for, how wide they like the rail — so it is kept
// in this browser and never travels with a saved score. Anything that belongs
// to the piece stays in `useScoreStore`, where it can be exported and undone.

import { defineStore } from "pinia";

import { INSTRUMENTS, getInstrument } from "@/core/instruments";

import { useUiStore } from "./ui";

const INSTRUMENT_STORAGE = "webscore.defaultInstrument";
const RAIL_STORAGE = "webscore.railWidth";

/** What a new score is written for before anyone has said otherwise. */
export const FALLBACK_INSTRUMENT_ID = "guitar";

/**
 * How narrow and how wide the rail may be dragged, in pixels.
 *
 * The floor is measured rather than chosen: it is the narrowest the rail goes
 * with every section open — MIDI connected, routing showing — before a control
 * is pushed off the edge. The ceiling is where the rail starts competing with
 * the score for the middle of the screen.
 */
export const RAIL_MIN = 200;
export const RAIL_MAX = 520;
/**
 * The width to start at, and the one a reset returns to.
 *
 * Measured too: the narrowest width at which every row in the rail still sits
 * on one line with a scrollbar taking its share. Below it the rows wrap rather
 * than clip, which is what makes narrowing worth offering at all.
 */
export const RAIL_DEFAULT = 256;

function clampRail(px: number): number {
	return Math.min(RAIL_MAX, Math.max(RAIL_MIN, Math.round(px)));
}

/**
 * The saved default instrument, read straight from storage.
 *
 * A plain function rather than a store getter because the score store reads it
 * while building its own initial state, and an unknown id — a setting saved by
 * an older version — falls back rather than producing a part with no voice.
 */
export function readDefaultInstrumentId(): string {
	const saved = localStorage.getItem(INSTRUMENT_STORAGE) ?? "";
	return INSTRUMENTS.some((i) => i.id === saved)
		? saved
		: FALLBACK_INSTRUMENT_ID;
}

function readRailWidth(): number {
	const saved = Number(localStorage.getItem(RAIL_STORAGE));
	return Number.isFinite(saved) && saved > 0 ? clampRail(saved) : RAIL_DEFAULT;
}

interface SettingsState {
	/** The instrument a new score, and the rail's Add picker, start on. */
	defaultInstrumentId: string;
	/** Rail width in pixels, on screens wide enough for the rail to be a column. */
	railWidth: number;
}

export const useSettingsStore = defineStore("settings", {
	state: (): SettingsState => ({
		defaultInstrumentId: readDefaultInstrumentId(),
		railWidth: readRailWidth(),
	}),

	getters: {
		defaultInstrument: (state) => getInstrument(state.defaultInstrumentId),
	},

	actions: {
		setDefaultInstrument(id: string) {
			if (!INSTRUMENTS.some((i) => i.id === id)) return;
			this.defaultInstrumentId = id;
			localStorage.setItem(INSTRUMENT_STORAGE, id);
			useUiStore().announce(
				`New scores start as ${getInstrument(id).name}. Scores already open are unchanged.`,
			);
		},

		/**
		 * Set the width mid-drag. Storage is deliberately left alone: this runs
		 * once per pointer move, and the number is only worth keeping once it has
		 * stopped moving.
		 */
		setRailWidth(px: number) {
			this.railWidth = clampRail(px);
		},

		/** Keep the width the drag arrived at. */
		saveRailWidth() {
			localStorage.setItem(RAIL_STORAGE, String(this.railWidth));
		},

		resetRailWidth() {
			this.railWidth = RAIL_DEFAULT;
			this.saveRailWidth();
		},
	},
});
