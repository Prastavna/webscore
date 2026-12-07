/// <reference types="node" />

import { readFile } from "node:fs/promises";

import { type Locator, type Page, expect, test } from "@playwright/test";

const SCORE = "#score";

interface MidiCheckHarness {
	send(bytes: number[]): void;
	unplug(): void;
	plug(): void;
}

async function dismissStartupUi(page: Page) {
	const dialog = page.getByRole("dialog");
	if ((await dialog.count()) === 0) return;
	const dismiss = dialog
		.getByRole("button", { name: /not now|skip|dismiss|later|close/i })
		.first();
	if (await dismiss.isVisible().catch(() => false)) {
		await dismiss.click();
	} else {
		await page.keyboard.press("Escape");
	}
}

async function openDiagnostics(page: Page) {
	await page.goto("/");
	await expect(page.locator(SCORE)).toBeVisible();
	await dismissStartupUi(page);

	await page.keyboard.press("Control+k");
	const search = page.getByRole("combobox", { name: "Search commands" });
	await search.fill("privacy and diagnostics");
	await page
		.getByRole("option", { name: /Open privacy and diagnostics/ })
		.click();

	const dialog = page.getByRole("dialog");
	await expect(
		dialog.getByRole("heading", { name: "Privacy and diagnostics" }),
	).toBeVisible();
	return dialog;
}

function checklistItem(dialog: Locator) {
	return (label: string) =>
		dialog.locator("li").filter({ hasText: label }).first();
}

test("records a simulated keyboard, hot-plug and report", async ({ page }) => {
	// A deterministic stand-in for a keyboard and a module. The point is the
	// harness's evidence and report, not a claim that hardware was present.
	await page.addInitScript(() => {
		class FakePort extends EventTarget {
			id: string;
			name: string;
			manufacturer: string;
			type: string;
			state = "connected";
			connection = "open";
			onmidimessage: ((event: Event) => void) | null = null;

			constructor(
				id: string,
				name: string,
				manufacturer: string,
				type: string,
			) {
				super();
				this.id = id;
				this.name = name;
				this.manufacturer = manufacturer;
				this.type = type;
			}
		}

		const input = new FakePort(
			"fake-in-1",
			"Fake Keys 49",
			"Test Bench",
			"input",
		);
		const output = new FakePort(
			"fake-out-1",
			"Fake Module",
			"Test Bench",
			"output",
		);
		const access = new EventTarget() as EventTarget & {
			inputs: Map<string, FakePort>;
			outputs: Map<string, FakePort>;
			sysexEnabled: boolean;
			onstatechange: ((event: Event) => void) | null;
		};
		access.inputs = new Map([[input.id, input]]);
		access.outputs = new Map([[output.id, output]]);
		access.sysexEnabled = false;
		access.onstatechange = null;

		Object.defineProperty(navigator, "requestMIDIAccess", {
			configurable: true,
			value: () => Promise.resolve(access),
		});

		const send = (bytes: number[]) => {
			const event = new Event("midimessage");
			Object.defineProperty(event, "data", {
				value: new Uint8Array(bytes),
			});
			input.dispatchEvent(event);
		};
		const setState = (state: "connected" | "disconnected") => {
			input.state = state;
			input.connection = state === "connected" ? "open" : "closed";
			const event = new Event("statechange");
			Object.defineProperty(event, "port", { value: input });
			access.dispatchEvent(event);
		};

		const harness: MidiCheckHarness = {
			send,
			unplug: () => setState("disconnected"),
			plug: () => setState("connected"),
		};
		(window as unknown as { __midiCheck: MidiCheckHarness }).__midiCheck =
			harness;
	});

	const dialog = await openDiagnostics(page);
	const item = checklistItem(dialog);

	await dialog.getByRole("button", { name: "Start check" }).click();
	await expect(dialog.getByRole("status")).toContainText("Check started");
	await expect(item("Input port seen").getByText("Pass")).toBeVisible();

	await page.evaluate(() =>
		(window as unknown as { __midiCheck: MidiCheckHarness }).__midiCheck.send([
			0x90, 60, 100,
		]),
	);
	await expect(
		dialog.getByText("C4 on, velocity 100, channel 1"),
	).toBeVisible();
	await expect(item("Note-on captured").getByText("Pass")).toBeVisible();

	await page.evaluate(() =>
		(window as unknown as { __midiCheck: MidiCheckHarness }).__midiCheck.send([
			0x80, 60, 0,
		]),
	);
	await page.evaluate(() =>
		(window as unknown as { __midiCheck: MidiCheckHarness }).__midiCheck.send([
			0xb0, 64, 127,
		]),
	);
	await page.evaluate(() =>
		(window as unknown as { __midiCheck: MidiCheckHarness }).__midiCheck.send([
			0xe0, 0x7f, 0x7f,
		]),
	);

	await expect(item("Note-off captured").getByText("Pass")).toBeVisible();
	await expect(item("Sustain pedal captured").getByText("Pass")).toBeVisible();
	await expect(item("Pitch bend captured").getByText("Pass")).toBeVisible();

	await page.evaluate(() =>
		(
			window as unknown as { __midiCheck: MidiCheckHarness }
		).__midiCheck.unplug(),
	);
	await expect(dialog.getByRole("status")).toContainText("disconnected");
	await page.evaluate(() =>
		(window as unknown as { __midiCheck: MidiCheckHarness }).__midiCheck.plug(),
	);
	await expect(dialog.getByRole("status")).toContainText("connected");
	await expect(
		item("Hot-plug add and remove observed").getByText("Pass"),
	).toBeVisible();

	const downloadPromise = page.waitForEvent("download");
	await dialog.getByRole("button", { name: "Download report" }).click();
	const download = await downloadPromise;
	expect(download.suggestedFilename()).toMatch(
		/^webscore-midi-\d{4}-\d{2}-\d{2}\.md$/,
	);
	const downloadPath = await download.path();
	expect(downloadPath).not.toBeNull();
	const report = await readFile(downloadPath as string, "utf8");
	expect(report).toContain("Fake Keys 49");
	expect(report).toContain("Fake Module");
	expect(report).toContain("| Note-on captured | Required | PASS |");
	expect(report).toContain(
		"| Hot-plug add and remove observed | Optional | PASS |",
	);
	expect(report).toContain("no score, file or account data");

	await dialog.getByRole("button", { name: "Stop" }).click();
	await expect(dialog.getByRole("status")).toContainText("Check stopped");
});

test("explains a browser without Web MIDI instead of throwing", async ({
	page,
}) => {
	await page.addInitScript(() => {
		Object.defineProperty(navigator, "requestMIDIAccess", {
			configurable: true,
			value: undefined,
		});
	});

	const dialog = await openDiagnostics(page);
	await dialog.getByRole("button", { name: "Start check" }).click();
	await expect(dialog.getByRole("alert")).toContainText(
		"This browser has no Web MIDI",
	);
	await expect(
		dialog.getByRole("button", { name: "Download report" }),
	).toBeEnabled();
	await expect(
		checklistItem(dialog)("Web MIDI available").getByText("Fail"),
	).toBeVisible();
});
