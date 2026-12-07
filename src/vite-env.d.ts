/// <reference types="vite/client" />

// The Vue SFC shim lives in this tracked file. Keeping it in a separate
// `*.d.ts` meant an ignore rule could leave CI without it and turn every
// `.vue` import into TS2307.
declare module "*.vue" {
	import type { DefineComponent } from "vue";

	const component: DefineComponent<
		Record<string, never>,
		Record<string, never>,
		unknown
	>;
	export default component;
}

interface ImportMetaEnv {
	readonly VITE_SUPABASE_URL?: string;
	readonly VITE_SUPABASE_ANON_KEY?: string;
	readonly VITE_DIAGNOSTICS_ENDPOINT?: string;
}

interface ImportMeta {
	readonly env: ImportMetaEnv;
}
