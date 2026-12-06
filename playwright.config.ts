/// <reference types="node" />

import { defineConfig, devices } from "@playwright/test";

// One smoke path through the editor, not a second unit-test pyramid. It runs
// against the real dev server so it exercises the same build a person uses.
export default defineConfig({
	testDir: "./e2e",
	// A single short path: parallel workers buy nothing and make failures noisier.
	fullyParallel: false,
	workers: 1,
	retries: process.env.CI ? 2 : 0,
	reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
	use: {
		baseURL: "http://127.0.0.1:4173",
		trace: "on-first-retry",
		screenshot: "only-on-failure",
	},
	projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
	webServer: {
		command: "vp dev --port 4173 --strictPort --host 127.0.0.1",
		url: "http://127.0.0.1:4173",
		reuseExistingServer: !process.env.CI,
		timeout: 120_000,
		env: {
			BASE_PATH: "/",
			// The smoke path is local-first: no backend, no account, no network.
			// Empty values win over a developer's .env and select the app's
			// no-cloud branch, so nothing here depends on real credentials.
			VITE_SUPABASE_URL: "",
			VITE_SUPABASE_ANON_KEY: "",
		},
	},
});
