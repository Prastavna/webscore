import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { clearFatal, fatalError, reportFatal } from "./fatal";

afterEach(() => {
	clearFatal();
	vi.restoreAllMocks();
});

describe("fatal errors", () => {
	it("normalises an Error and keeps the first useful report", () => {
		vi.spyOn(console, "error").mockImplementation(() => {});

		reportFatal(new Error("render blew up"), "render function");
		const first = fatalError.value;
		expect(first?.message).toBe("render blew up");
		expect(first?.detail).toContain("Context: render function");
		expect(first?.detail).toContain("Error: render blew up");

		reportFatal(new TypeError("a consequence"), "later");
		expect(fatalError.value?.message).toBe("render blew up");
		expect(fatalError.value?.at).toBe(first?.at);
	});

	it("accepts strings and non-Error values", () => {
		vi.spyOn(console, "error").mockImplementation(() => {});

		reportFatal("plain text", "test");
		expect(fatalError.value?.message).toBe("plain text");

		clearFatal();
		reportFatal({ message: "shaped like an error" });
		expect(fatalError.value?.message).toBe("shaped like an error");
	});

	it("fills in a stack the first report did not have", () => {
		vi.spyOn(console, "error").mockImplementation(() => {});

		reportFatal("first");
		reportFatal(new Error("second"), "later");

		expect(fatalError.value?.message).toBe("first");
		expect(fatalError.value?.detail).toContain("second");
		expect(fatalError.value?.detail).toContain("Context: later");
	});

	it("clears the recovery state", () => {
		vi.spyOn(console, "error").mockImplementation(() => {});

		reportFatal("boom");
		clearFatal();
		expect(fatalError.value).toBeNull();
	});
});
