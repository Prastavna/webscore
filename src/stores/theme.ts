// The palette this browser draws, and how it was chosen.
//
// "System" is the default: a person who has already told their operating
// system that they work in the dark should not have to say it again here.
// The choice belongs to the person, so it is kept in this browser and never
// travels with a score. `core/theme.ts` decides what a preference means; this
// store only remembers it and paints it.

import { defineStore } from "pinia";

import {
	type ResolvedTheme,
	type ThemePreference,
	THEME_STORAGE_KEY,
	nextThemePreference,
	normalizeThemePreference,
	resolveTheme,
	themeLabel,
} from "@/core/theme";

import { useUiStore } from "./ui";

const DARK_THEME_COLOR = "#12151a";
const LIGHT_THEME_COLOR = "#1b1f26";

function readPreference(): ThemePreference {
	try {
		return normalizeThemePreference(localStorage.getItem(THEME_STORAGE_KEY));
	} catch {
		// Private mode or a policy that refuses storage: the system default still
		// works for this session.
		return "system";
	}
}

function systemPrefersDark(): boolean {
	return (
		typeof window !== "undefined" &&
		typeof window.matchMedia === "function" &&
		window.matchMedia("(prefers-color-scheme: dark)").matches
	);
}

/**
 * Put the palette on the document.
 *
 * The `dark` class is the switch Tailwind and `global.css` both read; the
 * `color-scheme` declaration makes native controls — scrollbars, form widgets,
 * the caret — follow instead of staying bright. The theme-color meta keeps the
 * phone's browser chrome in step.
 */
export function applyTheme(resolved: ResolvedTheme): void {
	if (typeof document === "undefined") return;
	const root = document.documentElement;
	root.classList.toggle("dark", resolved === "dark");
	root.style.colorScheme = resolved;
	document
		.querySelector('meta[name="theme-color"]')
		?.setAttribute(
			"content",
			resolved === "dark" ? DARK_THEME_COLOR : LIGHT_THEME_COLOR,
		);
}

interface ThemeState {
	preference: ThemePreference;
	/** The operating system's current answer, watched while the app is open. */
	systemDark: boolean;
}

/** One media-query listener, however many times the app mounts. */
let watchingSystem = false;

export const useThemeStore = defineStore("theme", {
	state: (): ThemeState => ({
		preference: readPreference(),
		systemDark: systemPrefersDark(),
	}),

	getters: {
		resolved: (state): ResolvedTheme =>
			resolveTheme(state.preference, state.systemDark),
	},

	actions: {
		setPreference(preference: ThemePreference) {
			this.preference = normalizeThemePreference(preference);
			try {
				localStorage.setItem(THEME_STORAGE_KEY, this.preference);
			} catch {
				// The choice still applies to this session.
			}
			applyTheme(this.resolved);
			useUiStore().announce(`Theme: ${themeLabel(this.preference)}.`);
		},

		/** The command-palette entry: System → Light → Dark → System. */
		cyclePreference() {
			const next = nextThemePreference(this.preference);
			const detail =
				next === "system"
					? `Theme: System — following this device (${this.resolved}).`
					: `Theme: ${themeLabel(next)}.`;
			this.preference = next;
			try {
				localStorage.setItem(THEME_STORAGE_KEY, this.preference);
			} catch {
				// The choice still applies to this session.
			}
			applyTheme(this.resolved);
			useUiStore().announce(detail);
		},

		/**
		 * Start following the system, and paint the current answer.
		 *
		 * Called once from the shell. The listener stays for the life of the
		 * page: a laptop that switches to dark at sunset should switch with it
		 * when the preference is System.
		 */
		initTheme() {
			if (!watchingSystem && typeof window.matchMedia === "function") {
				watchingSystem = true;
				window
					.matchMedia("(prefers-color-scheme: dark)")
					.addEventListener("change", (event) => {
						this.setSystemDark(event.matches);
					});
			}
			applyTheme(this.resolved);
		},

		setSystemDark(value: boolean) {
			this.systemDark = value;
			applyTheme(this.resolved);
		},
	},
});
