import { describe, expect, it } from "vite-plus/test";

import { SUPABASE_AUTH_OPTIONS } from "./supabase";

describe("supabase auth", () => {
	it("uses the PKCE grant so a URL fragment cannot deliver a session", () => {
		expect(SUPABASE_AUTH_OPTIONS.flowType).toBe("pkce");
		expect(SUPABASE_AUTH_OPTIONS.detectSessionInUrl).toBe(true);
		expect(SUPABASE_AUTH_OPTIONS.persistSession).toBe(true);
	});
});
