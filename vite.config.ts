import tailwindcss from "@tailwindcss/vite";
import vue from "@vitejs/plugin-vue";
import vueDevTools from "vite-plugin-vue-devtools";
import { defineConfig, lazyPlugins } from "vite-plus";

// https://vite.dev/config/
export default defineConfig({
	// GitHub Pages serves a project site under /<repo>/; CI passes that in.
	base: process.env.BASE_PATH || "/",
	fmt: {
		// Match the style Biome enforced: tabs, double quotes, 80 cols.
		useTabs: true,
		printWidth: 80,
		sortImports: true,
		ignorePatterns: [
			"dist/**",
			"supabase/**",
			// Vendored model weights - reformatting explodes the minified JSON.
			"public/**",
			// Hand-written prose; leave the wrapping alone.
			"**/*.md",
		],
	},
	lint: {
		// supabase/functions is Deno, not part of the browser tsconfig.
		ignorePatterns: ["dist/**", "supabase/**"],
		jsPlugins: [{ name: "vite-plus", specifier: "vite-plus/oxlint-plugin" }],
		rules: { "vite-plus/prefer-vite-plus-imports": "error" },
		options: { typeAware: true, typeCheck: true },
	},
	test: {
		// Playwright owns e2e/; Vitest runs the unit tests colocated in src.
		include: ["src/**/*.test.ts"],
	},
	plugins: lazyPlugins(() => [vue(), vueDevTools(), tailwindcss()]),
	build: {
		// The offline shell reads this to precache every chunk, including the
		// lazily imported editor and crash screen.
		manifest: "asset-manifest.json",
	},
	resolve: {
		alias: [
			{
				find: "@",
				replacement: "/src",
			},
		],
	},
});
