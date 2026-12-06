import { createPinia, type Pinia } from "pinia";
import { createApp, nextTick } from "vue";

import "@/styles/global.css";
import { reportFatal } from "@/lib/fatal";

type RootApp = ReturnType<typeof createApp>;

let recoveryStarted = false;

/**
 * The root component's own render can fail without `mount()` throwing — Vue
 * hands the error to `errorHandler` and leaves an empty tree behind. Give the
 * app a tick to swap in the crash screen, and take over if it did not.
 */
function scheduleRecovery(pinia: Pinia, app: RootApp): void {
	void nextTick(() => {
		if (document.querySelector("[data-crash-screen]")) return;
		try {
			app.unmount();
		} catch {
			// It is already broken; replacing it is the point.
		}
		void mountRecovery(pinia);
	}).catch(() => plainFallback(document.getElementById("app")));
}

/**
 * A minimal recovery surface for the case the recovery screen itself cannot
 * mount. Inline styles because the stylesheet may be part of the failure.
 */
function plainFallback(host: HTMLElement | null): void {
	const root = host ?? document.getElementById("app");
	if (!root) return;
	try {
		root.replaceChildren();
		const main = document.createElement("main");
		main.setAttribute("role", "alert");
		main.style.cssText =
			"min-height:100vh;box-sizing:border-box;padding:3rem 1.5rem;" +
			"font-family:system-ui,-apple-system,sans-serif;color:#16181d;" +
			"background:#f4f5f6;";

		const title = document.createElement("h1");
		title.textContent = "Something went wrong";
		title.style.cssText = "margin:0 0 0.5rem;font-size:1.5rem;";

		const body = document.createElement("p");
		body.textContent =
			"The editor could not start. Reload the page to try again.";
		body.style.cssText = "margin:0 0 1rem;color:#474d57;";

		const button = document.createElement("button");
		button.type = "button";
		button.textContent = "Reload";
		button.style.cssText =
			"padding:0.45rem 0.8rem;border:1px solid #16181d;border-radius:3px;" +
			"background:#16181d;color:#ffffff;font:inherit;cursor:pointer;";
		button.addEventListener("click", () => window.location.reload());

		main.append(title, body, button);
		root.append(main);
	} catch {
		// There is nothing further this page can do.
	}
}

/** Mount the recovery screen as its own app, sharing the store instance. */
async function mountRecovery(pinia: Pinia): Promise<void> {
	if (recoveryStarted) return;
	recoveryStarted = true;

	const host = document.getElementById("app");
	try {
		const { default: CrashScreen } =
			await import("@/components/CrashScreen.vue");
		if (!host) throw new Error("The app root is missing.");
		// The failed app may have left a half-rendered tree behind.
		host.replaceChildren();

		const fallback = createApp(CrashScreen);
		fallback.use(pinia);
		fallback.config.errorHandler = (error, _instance, info) => {
			reportFatal(error, info);
		};
		fallback.mount(host);

		// Vue reports render errors to the handler rather than throwing. If the
		// host is still empty, this screen did not make it either.
		if (!host.firstElementChild) {
			throw new Error("The recovery screen did not render.");
		}
	} catch (error) {
		reportFatal(error, "recovery screen");
		plainFallback(host);
	}
}

/**
 * Install the offline shell in production only.
 *
 * A service worker is a cache in front of every request; running it under the
 * dev server would hide edits behind a stale shell and make hot reload lie.
 * The scope is the app's base path, so a GitHub Pages project site works.
 */
function registerOfflineShell(): void {
	if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
	const base = import.meta.env.BASE_URL;
	const register = () => {
		void navigator.serviceWorker
			.register(`${base}sw.js`, { scope: base })
			.catch(() => {
				// An insecure origin or a browser that refuses workers does not
				// break the app; it only loses the offline shell.
			});
	};
	// A module script can finish after the load event, especially in a fast
	// preview; waiting for a load that already happened would never register.
	if (document.readyState === "complete") register();
	else window.addEventListener("load", register, { once: true });
}

/**
 * Start the editor, keeping a route back from every failure.
 *
 * `App.vue` is imported dynamically so a module that throws while evaluating —
 * not just a component that throws while rendering — can still reach the
 * recovery screen. The crash screen is imported the same way for the same
 * reason, with plain DOM as the final fallback.
 */
async function boot(): Promise<void> {
	// Installed before the first component exists, so even a module-evaluation
	// failure during the dynamic import below is visible.
	window.addEventListener("error", (event) => {
		// Resource load failures (a missing image, say) are not app crashes.
		if (!(event instanceof ErrorEvent)) return;
		if (!event.error && !event.message) return;
		const where = event.filename
			? `${event.filename}:${event.lineno}:${event.colno}`
			: "window error";
		reportFatal(event.error ?? event.message, where);
	});
	window.addEventListener("unhandledrejection", (event) => {
		reportFatal(event.reason, "unhandled promise rejection");
	});

	const pinia = createPinia();
	let app: RootApp | null = null;

	try {
		const { default: App } = await import("@/App.vue");
		const root = createApp(App);
		app = root;
		root.use(pinia);
		root.config.errorHandler = (error, _instance, info) => {
			reportFatal(error, info);
			scheduleRecovery(pinia, root);
		};
		root.mount("#app");
		registerOfflineShell();
	} catch (error) {
		reportFatal(error, "app start");
		try {
			app?.unmount();
		} catch {
			// A half-mounted app is still better replaced than left blank.
		}
		await mountRecovery(pinia);
	}
}

void boot().catch((error: unknown) => {
	reportFatal(error, "app start");
	plainFallback(document.getElementById("app"));
});
