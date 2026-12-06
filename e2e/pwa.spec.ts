/// <reference types="node" />

import { expect, test } from "@playwright/test";

test("advertises an installable app shell", async ({ page, request }) => {
	await page.goto("/");

	const manifestLink = page.locator('link[rel="manifest"]');
	await expect(manifestLink).toHaveAttribute("href", /manifest\.webmanifest$/);

	const manifest = await request.get("/manifest.webmanifest");
	expect(manifest.ok()).toBe(true);
	const json = (await manifest.json()) as {
		name: string;
		start_url: string;
		display: string;
		icons: { src: string; sizes: string }[];
	};
	expect(json.name).toContain("WebScore");
	expect(json.start_url).toBe(".");
	expect(json.display).toBe("standalone");
	expect(json.icons.map((icon) => icon.sizes)).toEqual(
		expect.arrayContaining(["192x192", "512x512"]),
	);

	const icon = await request.get("/icon-192.png");
	expect(icon.ok()).toBe(true);
	expect(icon.headers()["content-type"]).toContain("image/png");
});
