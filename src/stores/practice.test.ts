// Practice preferences persist per browser and never touch the score.

import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { usePracticeStore } from "./practice";

beforeEach(() => {
	const values = new Map<string, string>();
	vi.stubGlobal("localStorage", {
		getItem: (key: string) => values.get(key) ?? null,
		setItem: (key: string, value: string) => values.set(key, value),
		removeItem: (key: string) => values.delete(key),
		clear: () => values.clear(),
		key: () => null,
		get length() {
			return values.size;
		},
	});
	setActivePinia(createPinia());
});

describe("practice preferences", () => {
	it("clamps speed and steps it", () => {
		const practice = usePracticeStore();
		practice.setSpeed(0.8);
		expect(practice.speed).toBe(0.8);
		practice.nudgeSpeed(1);
		expect(practice.speed).toBe(0.85);
		practice.setSpeed(9);
		expect(practice.speed).toBe(1.2);
	});

	it("toggles a one-bar loop and extends it to the current bar", () => {
		const practice = usePracticeStore();
		practice.toggleLoopAtMeasure(3);
		expect(practice.loop).toEqual({ startMeasure: 3, endMeasure: 3 });
		practice.setLoopEnd(5);
		expect(practice.loop).toEqual({ startMeasure: 3, endMeasure: 5 });
		practice.setLoopStart(4);
		expect(practice.loop).toEqual({ startMeasure: 4, endMeasure: 5 });
		practice.clearLoop();
		expect(practice.loop).toBeNull();
	});

	it("toggles the loop off when the current bar is already inside it", () => {
		const practice = usePracticeStore();
		practice.setLoop({ startMeasure: 2, endMeasure: 4 });
		practice.toggleLoopAtMeasure(3);
		expect(practice.loop).toBeNull();
		practice.toggleLoopAtMeasure(6);
		expect(practice.loop).toEqual({ startMeasure: 6, endMeasure: 6 });
	});

	it("remembers speed, click, count-in and loop", () => {
		const practice = usePracticeStore();
		practice.setSpeed(0.75);
		practice.setMetronome(true);
		practice.setCountIn(true);
		practice.setLoop({ startMeasure: 1, endMeasure: 2 });

		setActivePinia(createPinia());
		const reloaded = usePracticeStore();
		expect(reloaded.speed).toBe(0.75);
		expect(reloaded.metronome).toBe(true);
		expect(reloaded.countIn).toBe(true);
		expect(reloaded.loop).toEqual({ startMeasure: 1, endMeasure: 2 });
	});
});
