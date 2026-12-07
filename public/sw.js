// WebScore's offline shell.
//
// The score, library and samples already live in IndexedDB and CacheStorage;
// this worker only makes the application itself open without a network. It is
// network-first for a page load (so a new deploy is picked up) and cache-first
// for the hashed assets and fonts that make that page work.
//
// Deliberately not cached: Supabase, Anthropic and anything else outside the
// app origin. Those are requests the person made on purpose, and a stale score
// row or API reply is worse than an offline failure.

// Stamped with the build id by scripts/stamp-sw.mjs; a stale shell must never
// outlive the deploy that replaced its hashed chunks.
const SHELL_CACHE = "webscore-shell-__BUILD_ID__";

const BASE = new URL("./", self.location).pathname;
const FONT_CSS = `${BASE}fonts/fonts.css`;
const SHELL = [
	BASE,
	`${BASE}index.html`,
	`${BASE}manifest.webmanifest`,
	`${BASE}logo.svg`,
	`${BASE}icon-192.png`,
	`${BASE}icon-512.png`,
	`${BASE}fonts/fonts.css`,
	`${BASE}fonts/bravura.woff2`,
	`${BASE}fonts/bravuratext.woff2`,
];

self.addEventListener("install", (event) => {
	event.waitUntil(
		(async () => {
			const cache = await caches.open(SHELL_CACHE);
			await cache.addAll(SHELL).catch(() => undefined);
			// The first visit is not controlled by this worker, so its fetch
			// handler never saw the hashed bundle. Read the build manifest and put
			// every chunk it names in the cache now, or the first offline reload
			// would open the shell without the editor and its lazy chunks.
			try {
				const response = await fetch(`${BASE}asset-manifest.json`, {
					cache: "no-cache",
				});
				if (response.ok) {
					const manifest = await response.json();
					const urls = new Set();
					const add = (value) => {
						if (
							typeof value === "string" &&
							value &&
							!value.startsWith("data:")
						) {
							urls.add(`${BASE}${value}`);
						}
					};
					const visit = (key) => {
						const entry = manifest[key];
						if (!entry || entry.__visited) return;
						entry.__visited = true;
						add(entry.file);
						for (const css of entry.css ?? []) add(css);
						for (const asset of entry.assets ?? []) add(asset);
						for (const imported of entry.imports ?? []) visit(imported);
						for (const imported of entry.dynamicImports ?? []) visit(imported);
					};
					for (const key of Object.keys(manifest)) visit(key);
					urls.add(`${BASE}asset-manifest.json`);
					await Promise.all(
						[...urls].map((url) => cache.add(url).catch(() => undefined)),
					);
				} else {
					// A host that drops the manifest still gets the entry assets,
					// though lazy chunks may need one online visit to arrive.
					const index = await fetch(`${BASE}index.html`, {
						cache: "no-cache",
					});
					if (index.ok) {
						const html = await index.text();
						const urls = new Set();
						for (const match of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
							const value = match[1];
							if (!value.startsWith(BASE) || value.startsWith("data:"))
								continue;
							urls.add(value);
						}
						await Promise.all(
							[...urls].map((url) => cache.add(url).catch(() => undefined)),
						);
					}
				}
			} catch {
				// The shell is still cached; a later online visit fills the rest.
			}
			// The typefaces are part of the app now. Cache the CSS and every font
			// file it names so the first offline reload keeps its typography.
			try {
				const css = await fetch(FONT_CSS, { cache: "no-cache" });
				if (css.ok) {
					const text = await css.text();
					const fontUrls = [...text.matchAll(/url\(([^)]+)\)/g)]
						.map((match) => match[1].replace(/["']/g, ""))
						.filter((url) => !url.startsWith("data:"))
						.map((url) => new URL(url, self.location.origin + FONT_CSS).href);
					await Promise.all(
						fontUrls.map((url) => cache.add(url).catch(() => undefined)),
					);
				}
			} catch {
				// Fonts are an enhancement; the app remains usable without them.
			}
			await self.skipWaiting();
		})(),
	);
});

self.addEventListener("activate", (event) => {
	event.waitUntil(
		caches
			.keys()
			.then((keys) =>
				Promise.all(
					keys
						.filter((key) => key.startsWith("webscore-shell-"))
						.filter((key) => key !== SHELL_CACHE)
						.map((key) => caches.delete(key)),
				),
			)
			.then(() => self.clients.claim()),
	);
});

self.addEventListener("fetch", (event) => {
	const request = event.request;
	if (request.method !== "GET") return;
	const url = new URL(request.url);
	if (url.origin !== self.location.origin) return;

	// A page load asks the network first: a deploy that changed the hashed
	// assets must reach the person, not be pinned to an old shell forever.
	if (request.mode === "navigate") {
		event.respondWith(
			fetch(request)
				.then((response) => {
					const copy = response.clone();
					void caches.open(SHELL_CACHE).then((cache) => cache.put(BASE, copy));
					return response;
				})
				.catch(async () => {
					const cache = await caches.open(SHELL_CACHE);
					return (
						(await cache.match(`${BASE}index.html`, { ignoreVary: true })) ??
						Response.error()
					);
				}),
		);
		return;
	}

	event.respondWith(
		caches.match(request, { ignoreVary: true }).then((cached) => {
			if (cached) return cached;
			return fetch(request)
				.then((response) => {
					if (response.ok || response.type === "opaque") {
						const copy = response.clone();
						void caches
							.open(SHELL_CACHE)
							.then((cache) => cache.put(request, copy));
					}
					return response;
				})
				.catch(() => Response.error());
		}),
	);
});
