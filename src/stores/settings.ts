// Preferences that outlive a score.
//
// Everything here is a fact about the person rather than about the music —
// which instrument they reach for, how wide they like the rail — so it is kept
// in this browser and never travels with a saved score. Anything that belongs
// to the piece stays in `useScoreStore`, where it can be exported and undone.

import { defineStore } from "pinia";

import { INSTRUMENTS, getInstrument } from "@/core/instruments";
import { BUILTIN_KIT_ID, kitFits } from "@/core/kits";
import { defaultTouchEntry } from "@/core/touch";
import { LAST_SCORE_KEY } from "@/lib/local-store";

import { useUiStore } from "./ui";

const INSTRUMENT_STORAGE = "webscore.defaultInstrument";
const INSTRUMENT_CHOSEN_STORAGE = "webscore.instrumentChosen";
const RAIL_STORAGE = "webscore.railWidth";
const RAIL_COLLAPSED_STORAGE = "webscore.railCollapsed";
const KITS_STORAGE = "webscore.kitByInstrument";
const CONCERT_PITCH_STORAGE = "webscore.concertPitch";
const TOUCH_ENTRY_STORAGE = "webscore.touchEntry";
const TOUR_STORAGE = "webscore.tourSeen";
const TIPS_STORAGE = "webscore.dismissedTips";
const SCORE_ZOOM_STORAGE = "webscore.scoreZoom";
const SCORE_PAGES_STORAGE = "webscore.scorePages";

/** The score's on-screen scale, kept per browser rather than per score. */
export const SCORE_ZOOM_MIN = 0.5;
export const SCORE_ZOOM_MAX = 2;
export const SCORE_ZOOM_STEP = 0.05;
/** A two-page spread needs room for two A4 pages and the gap between them. */
export const SCORE_PAGES_MIN_VIEWPORT = 1280;

function clampScoreZoom(value: number): number {
	return (
		Math.round(
			Math.min(SCORE_ZOOM_MAX, Math.max(SCORE_ZOOM_MIN, value)) * 100,
		) / 100
	);
}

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

/**
 * Whether this browser has already answered the first-run instrument question.
 *
 * The flag is the answer to that question; Skip counts, which is what stops the
 * picker returning on the next visit. A saved default instrument also counts:
 * someone who set one before this flag existed has already chosen, and asking
 * them again would be a first run repeating itself. So does having worked on a
 * score in this browser — that person is returning, even if they never opened
 * Settings, and the fallback is a better greeting than an onboarding question.
 */
function readHasChosenInstrument(): boolean {
	if (localStorage.getItem(INSTRUMENT_CHOSEN_STORAGE) === "1") return true;
	const saved = localStorage.getItem(INSTRUMENT_STORAGE) ?? "";
	if (INSTRUMENTS.some((i) => i.id === saved)) return true;
	return localStorage.getItem(LAST_SCORE_KEY) !== null;
}

/**
 * The kit last chosen for each instrument.
 *
 * A preference rather than a fact about any one piece: whoever reaches for a
 * bass and always wants it upright should get an upright the next time they
 * add one, without that choice reaching back into scores already written.
 * Entries that no longer fit their instrument — a kit dropped between versions
 * — are discarded on read rather than handed to a part that cannot play them.
 */
function readKitByInstrument(): Record<string, string> {
	let saved: unknown;
	try {
		saved = JSON.parse(localStorage.getItem(KITS_STORAGE) ?? "{}");
	} catch {
		return {};
	}
	if (!saved || typeof saved !== "object") return {};
	const kept: Record<string, string> = {};
	for (const [instrumentId, kitId] of Object.entries(
		saved as Record<string, unknown>,
	)) {
		if (typeof kitId === "string" && kitFits(kitId, instrumentId)) {
			kept[instrumentId] = kitId;
		}
	}
	return kept;
}

/**
 * The saved kit for an instrument, read straight from storage.
 *
 * The plain-function twin of `readDefaultInstrumentId`, and for the same
 * reason: the first score is built before any store exists to ask.
 */
export function readKitFor(instrumentId: string): string {
	return readKitByInstrument()[instrumentId] ?? BUILTIN_KIT_ID;
}

function readRailWidth(): number {
	const saved = Number(localStorage.getItem(RAIL_STORAGE));
	return Number.isFinite(saved) && saved > 0 ? clampRail(saved) : RAIL_DEFAULT;
}

/** Whether this browser is driven by a finger rather than a mouse. */
function readCoarsePointer(): boolean {
	return (
		typeof window !== "undefined" &&
		typeof window.matchMedia === "function" &&
		window.matchMedia("(pointer: coarse)").matches
	);
}

/** Whether the narrow-screen rail is folded down to its heading. */
function readRailCollapsed(): boolean {
	const saved = localStorage.getItem(RAIL_COLLAPSED_STORAGE);
	if (saved === "1") return true;
	if (saved === "0") return false;
	// A phone opens with the score first; the panels are one tap away. On a
	// desktop-width window there is no reason to hide a column that fits.
	return readCoarsePointer();
}

/**
 * Whether to open with the on-screen entry surface showing.
 *
 * A saved answer wins. Before one exists, a coarse pointer — a finger rather
 * than a mouse — is the only evidence that the keybed is wanted at all.
 */
function readTouchEntry(): boolean {
	const saved = localStorage.getItem(TOUCH_ENTRY_STORAGE);
	if (saved === "1") return true;
	if (saved === "0") return false;
	return defaultTouchEntry(readCoarsePointer());
}

/**
 * Whether the person asked to read every part at concert pitch.
 *
 * Written pitch is the default because that is the page a player is handed: a
 * clarinettist reads a written C and hears a B flat. Concert view is for the
 * conductor and the arranger, and it is remembered per browser rather than
 * saved into the score, since it changes nothing about the music.
 */
function readConcertPitch(): boolean {
	return localStorage.getItem(CONCERT_PITCH_STORAGE) === "1";
}

function readTourSeen(): boolean {
	return localStorage.getItem(TOUR_STORAGE) === "1";
}

function readDismissedTips(): string[] {
	try {
		const value = JSON.parse(localStorage.getItem(TIPS_STORAGE) ?? "[]");
		return Array.isArray(value)
			? value.filter((item): item is string => typeof item === "string")
			: [];
	} catch {
		return [];
	}
}

function readScoreZoom(): number {
	const saved = Number(localStorage.getItem(SCORE_ZOOM_STORAGE));
	return Number.isFinite(saved) && saved > 0 ? clampScoreZoom(saved) : 1;
}

function readScorePages(): boolean {
	return localStorage.getItem(SCORE_PAGES_STORAGE) === "1";
}

interface SettingsState {
	/** The instrument a new score, and the rail's Add picker, start on. */
	defaultInstrumentId: string;
	/** Whether the first-run picker has been answered in this browser. */
	hasChosenInstrument: boolean;
	/** Rail width in pixels, on screens wide enough for the rail to be a column. */
	railWidth: number;
	/** Whether the narrow-screen rail is folded away to give the score room. */
	railCollapsed: boolean;
	/** The kit a newly added part of each instrument starts on. */
	kitByInstrument: Record<string, string>;
	/** Draw sounding pitch everywhere instead of each part's written pitch. */
	concertPitch: boolean;
	/** Whether the on-screen touch entry surface is showing. */
	touchEntry: boolean;
	/** Score view scale, 0.5 to 2. */
	scoreZoom: number;
	/** Whether wide screens show the score as a two-page spread. */
	scorePages: boolean;
	/** Whether the 60-second tour has been completed or skipped. */
	hasSeenTour: boolean;
	/** Contextual tips this person has closed for good. */
	dismissedTips: string[];
}

export const useSettingsStore = defineStore("settings", {
	state: (): SettingsState => ({
		defaultInstrumentId: readDefaultInstrumentId(),
		hasChosenInstrument: readHasChosenInstrument(),
		railWidth: readRailWidth(),
		railCollapsed: readRailCollapsed(),
		kitByInstrument: readKitByInstrument(),
		concertPitch: readConcertPitch(),
		touchEntry: readTouchEntry(),
		scoreZoom: readScoreZoom(),
		scorePages: readScorePages(),
		hasSeenTour: readTourSeen(),
		dismissedTips: readDismissedTips(),
	}),

	getters: {
		defaultInstrument: (state) => getInstrument(state.defaultInstrumentId),
		/**
		 * True only until this browser has answered — a saved default from an
		 * older version counts as an answer, and a skipped picker counts too.
		 */
		needsInstrumentPick: (state) => !state.hasChosenInstrument,
		/** The kit a new part of this instrument should start on. */
		kitFor: (state) => (instrumentId: string) =>
			state.kitByInstrument[instrumentId] ?? BUILTIN_KIT_ID,
		/** Whether the touch entry surface is showing. */
		showTouchEntry: (state) => state.touchEntry,
	},

	actions: {
		setDefaultInstrument(id: string) {
			if (!INSTRUMENTS.some((i) => i.id === id)) return;
			this.defaultInstrumentId = id;
			localStorage.setItem(INSTRUMENT_STORAGE, id);
			this.markInstrumentChosen();
			useUiStore().announce(
				`New scores start as ${getInstrument(id).name}. Scores already open are unchanged.`,
			);
		},

		/**
		 * Settle the first-run question without changing the instrument.
		 *
		 * Choosing in Settings answers it too, so this is also called from
		 * `setDefaultInstrument`; Skip is the other way to answer.
		 */
		markInstrumentChosen() {
			this.hasChosenInstrument = true;
			localStorage.setItem(INSTRUMENT_CHOSEN_STORAGE, "1");
		},

		/**
		 * Remember a kit as this instrument's starting point.
		 *
		 * Called when a part's kit is changed rather than from a settings screen:
		 * the choice you just made is the best evidence of the one you want next,
		 * and asking for it twice would be asking twice.
		 */
		rememberKit(instrumentId: string, kitId: string) {
			if (!kitFits(kitId, instrumentId)) return;
			this.kitByInstrument = { ...this.kitByInstrument, [instrumentId]: kitId };
			localStorage.setItem(KITS_STORAGE, JSON.stringify(this.kitByInstrument));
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

		/**
		 * Fold the narrow-screen rail away, or unfold it.
		 *
		 * The desktop column ignores this: a rail beside a score is already out
		 * of the way, and hiding it there would change a layout that works.
		 */
		setRailCollapsed(value: boolean) {
			if (this.railCollapsed === value) return;
			this.railCollapsed = value;
			localStorage.setItem(RAIL_COLLAPSED_STORAGE, value ? "1" : "0");
		},

		toggleRailCollapsed() {
			this.setRailCollapsed(!this.railCollapsed);
		},

		/**
		 * Show or hide the on-screen keybed.
		 *
		 * The choice belongs to this browser: a phone keeps it, and a laptop
		 * that borrowed the same account does not have to.
		 */
		setTouchEntry(value: boolean) {
			if (this.touchEntry === value) return;
			this.touchEntry = value;
			localStorage.setItem(TOUCH_ENTRY_STORAGE, value ? "1" : "0");
			useUiStore().announce(
				value ? "Touch entry shown." : "Touch entry hidden.",
			);
		},

		toggleTouchEntry() {
			this.setTouchEntry(!this.touchEntry);
		},

		/** Scale the score view without changing the score. */
		setScoreZoom(value: number) {
			const next = clampScoreZoom(value);
			if (this.scoreZoom === next) return;
			this.scoreZoom = next;
			localStorage.setItem(SCORE_ZOOM_STORAGE, String(next));
		},

		nudgeScoreZoom(delta: number) {
			this.setScoreZoom(this.scoreZoom + delta);
		},

		resetScoreZoom() {
			this.setScoreZoom(1);
		},

		/**
		 * Show two pages side by side where the window is wide enough. The
		 * setting is kept so the choice survives a reload; a narrow window
		 * falls back to the continuous view without losing it.
		 */
		setScorePages(value: boolean) {
			if (this.scorePages === value) return;
			this.scorePages = value;
			localStorage.setItem(SCORE_PAGES_STORAGE, value ? "1" : "0");
			useUiStore().announce(
				value ? "Two-page view on wide screens." : "Single continuous score.",
			);
		},

		toggleScorePages() {
			this.setScorePages(!this.scorePages);
		},

		/**
		 * Switch between the page the player reads and the pitches that sound.
		 *
		 * The preference outlives the score: it is how this person likes to
		 * look at music, not a fact about any one piece.
		 */
		setConcertPitch(value: boolean) {
			if (this.concertPitch === value) return;
			this.concertPitch = value;
			localStorage.setItem(CONCERT_PITCH_STORAGE, value ? "1" : "0");
			useUiStore().announce(
				value
					? "Showing concert pitch — every part at sounding pitch."
					: "Showing written pitch — each part as its player reads it.",
			);
		},

		toggleConcertPitch() {
			this.setConcertPitch(!this.concertPitch);
		},

		/** The tour is offered, not forced; either finishing or skipping settles it. */
		markTourSeen() {
			if (this.hasSeenTour) return;
			this.hasSeenTour = true;
			localStorage.setItem(TOUR_STORAGE, "1");
		},

		resetTour() {
			this.hasSeenTour = false;
			localStorage.removeItem(TOUR_STORAGE);
		},

		dismissTip(id: string) {
			if (this.dismissedTips.includes(id)) return;
			this.dismissedTips = [...this.dismissedTips, id];
			localStorage.setItem(TIPS_STORAGE, JSON.stringify(this.dismissedTips));
		},

		resetTips() {
			this.dismissedTips = [];
			localStorage.removeItem(TIPS_STORAGE);
		},
	},
});
