// Which palette to draw, before any store or DOM exists.
//
// A preference of "system" is not a third palette: it is permission to follow
// the operating system, resolved at the moment it is read. Keeping the
// resolution here — pure and browser-free — is what lets the same rule be
// applied before the first paint and tested without a DOM.

export type ThemePreference = "system" | "light" | "dark";
export type ResolvedTheme = "light" | "dark";

export const THEME_PREFERENCES: ThemePreference[] = ["system", "light", "dark"];

/** Storage key shared by the boot script and the store. */
export const THEME_STORAGE_KEY = "webscore.theme";

/** An unknown value — a setting from an older version — follows the system. */
export function normalizeThemePreference(value: unknown): ThemePreference {
	return value === "light" || value === "dark" ? value : "system";
}

/** The palette actually drawn for a preference. */
export function resolveTheme(
	preference: ThemePreference,
	systemPrefersDark: boolean,
): ResolvedTheme {
	if (preference === "light" || preference === "dark") return preference;
	return systemPrefersDark ? "dark" : "light";
}

/** The next preference in the System → Light → Dark cycle. */
export function nextThemePreference(
	preference: ThemePreference,
): ThemePreference {
	const index = THEME_PREFERENCES.indexOf(preference);
	return THEME_PREFERENCES[(index + 1) % THEME_PREFERENCES.length] ?? "system";
}

/** How a preference is named in the interface. */
export function themeLabel(preference: ThemePreference): string {
	if (preference === "light") return "Light";
	if (preference === "dark") return "Dark";
	return "System";
}
