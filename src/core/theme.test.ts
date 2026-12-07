import { describe, expect, it } from "vite-plus/test";

import {
	nextThemePreference,
	normalizeThemePreference,
	resolveTheme,
	themeLabel,
} from "./theme";

describe("theme preference", () => {
	it("treats every value it does not know as System", () => {
		expect(normalizeThemePreference("dark")).toBe("dark");
		expect(normalizeThemePreference("light")).toBe("light");
		expect(normalizeThemePreference("system")).toBe("system");
		expect(normalizeThemePreference("sepia")).toBe("system");
		expect(normalizeThemePreference(null)).toBe("system");
	});

	it("follows the system only when the preference asks it to", () => {
		expect(resolveTheme("system", true)).toBe("dark");
		expect(resolveTheme("system", false)).toBe("light");
		expect(resolveTheme("dark", false)).toBe("dark");
		expect(resolveTheme("light", true)).toBe("light");
	});

	it("cycles System to Light to Dark and back", () => {
		expect(nextThemePreference("system")).toBe("light");
		expect(nextThemePreference("light")).toBe("dark");
		expect(nextThemePreference("dark")).toBe("system");
	});

	it("names each preference the way the interface shows it", () => {
		expect(themeLabel("system")).toBe("System");
		expect(themeLabel("light")).toBe("Light");
		expect(themeLabel("dark")).toBe("Dark");
	});
});
