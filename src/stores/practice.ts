// Practice preferences: speed, click, count-in and the bar loop.
//
// These outlive a score. They are how this person likes to practise rather
// than facts about the piece, so they live in localStorage and never travel in
// a `.webscore` file. The loop does not either: it names written bars, which
// mean something different in another piece.

import { defineStore } from "pinia";

import {
	type LoopRange,
	SPEED_DEFAULT,
	SPEED_STEP,
	clampSpeed,
	loopAtMeasure,
} from "@/core/practice";
import { useUiStore } from "@/stores/ui";

const PRACTICE_STORAGE = "webscore.practice";

interface StoredPractice {
	speed?: unknown;
	metronome?: unknown;
	countIn?: unknown;
	loop?: unknown;
}

interface PracticeState {
	/** Playback speed, 0.5..1.2. Notation is never changed. */
	speed: number;
	/** Click during playback. */
	metronome: boolean;
	/** One bar of click before playback starts. */
	countIn: boolean;
	/** Written bars to loop, or null for a straight read. */
	loop: LoopRange | null;
}

function readLoop(value: unknown): LoopRange | null {
	if (!value || typeof value !== "object") return null;
	const candidate = value as { startMeasure?: unknown; endMeasure?: unknown };
	if (
		typeof candidate.startMeasure !== "number" ||
		typeof candidate.endMeasure !== "number" ||
		!Number.isInteger(candidate.startMeasure) ||
		!Number.isInteger(candidate.endMeasure)
	) {
		return null;
	}
	const start = Math.max(0, candidate.startMeasure);
	const end = Math.max(0, candidate.endMeasure);
	return {
		startMeasure: Math.min(start, end),
		endMeasure: Math.max(start, end),
	};
}

function readPractice(): PracticeState {
	const fallback: PracticeState = {
		speed: SPEED_DEFAULT,
		metronome: false,
		countIn: false,
		loop: null,
	};
	if (typeof localStorage === "undefined") return fallback;
	let raw: StoredPractice;
	try {
		raw = JSON.parse(localStorage.getItem(PRACTICE_STORAGE) ?? "{}");
	} catch {
		return fallback;
	}
	return {
		speed:
			typeof raw.speed === "number" ? clampSpeed(raw.speed) : SPEED_DEFAULT,
		metronome: raw.metronome === true,
		countIn: raw.countIn === true,
		loop: readLoop(raw.loop),
	};
}

function writePractice(state: PracticeState): void {
	if (typeof localStorage === "undefined") return;
	try {
		localStorage.setItem(
			PRACTICE_STORAGE,
			JSON.stringify({
				speed: state.speed,
				metronome: state.metronome,
				countIn: state.countIn,
				loop: state.loop,
			}),
		);
	} catch {
		// A private-mode refusal only costs the next session's settings.
	}
}

export const usePracticeStore = defineStore("practice", {
	state: (): PracticeState => readPractice(),

	getters: {
		speedLabel: (state) => `${Math.round(state.speed * 100)}%`,
		loopIsOn: (state) => state.loop !== null,
	},

	actions: {
		setSpeed(speed: number) {
			const next = clampSpeed(speed);
			if (next === this.speed) return;
			this.speed = next;
			writePractice(this);
		},

		nudgeSpeed(direction: 1 | -1) {
			this.setSpeed(this.speed + direction * SPEED_STEP);
		},

		resetSpeed() {
			this.setSpeed(SPEED_DEFAULT);
		},

		setMetronome(on: boolean) {
			if (this.metronome === on) return;
			this.metronome = on;
			writePractice(this);
			useUiStore().announce(
				on ? "Metronome on during playback." : "Metronome off.",
			);
		},

		toggleMetronome() {
			this.setMetronome(!this.metronome);
		},

		setCountIn(on: boolean) {
			if (this.countIn === on) return;
			this.countIn = on;
			writePractice(this);
			useUiStore().announce(
				on ? "One bar of count-in before playback." : "Count-in off.",
			);
		},

		toggleCountIn() {
			this.setCountIn(!this.countIn);
		},

		setLoop(loop: LoopRange | null) {
			const normalized = loop
				? {
						startMeasure: Math.min(loop.startMeasure, loop.endMeasure),
						endMeasure: Math.max(loop.startMeasure, loop.endMeasure),
					}
				: null;
			if (
				JSON.stringify(normalized) === JSON.stringify(this.loop) ||
				(!normalized && !this.loop)
			) {
				return;
			}
			this.loop = normalized;
			writePractice(this);
			useUiStore().announce(
				normalized
					? `Looping bars ${normalized.startMeasure + 1}–${normalized.endMeasure + 1}.`
					: "Loop off.",
			);
		},

		toggleLoopAtMeasure(measure: number) {
			const loop = this.loop;
			if (loop && measure >= loop.startMeasure && measure <= loop.endMeasure) {
				this.setLoop(null);
				return;
			}
			this.setLoop(loopAtMeasure(measure));
		},

		setLoopStart(measure: number) {
			const start = Math.max(0, Math.round(measure));
			const end = this.loop ? Math.max(start, this.loop.endMeasure) : start;
			this.setLoop({ startMeasure: start, endMeasure: end });
		},

		setLoopEnd(measure: number) {
			const end = Math.max(0, Math.round(measure));
			const start = this.loop
				? Math.min(this.loop.startMeasure, end)
				: Math.min(0, end);
			this.setLoop({ startMeasure: start, endMeasure: end });
		},

		clearLoop() {
			this.setLoop(null);
		},
	},
});
