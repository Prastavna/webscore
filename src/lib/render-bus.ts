// A small bridge from output code to the windowed score renderer.
//
// The editor draws only the systems near the viewport. Print, SVG and PNG must
// contain the whole score, so they ask the canvas for one full render just
// before cloning its SVG. Keeping the handshake in this module avoids importing
// a Vue component from a library helper.

type FullRenderer = () => void;

let fullRenderer: FullRenderer | null = null;

/** Register the canvas's full-render entry point. Returns an unregister. */
export function registerFullRenderer(renderer: FullRenderer): () => void {
	fullRenderer = renderer;
	return () => {
		if (fullRenderer === renderer) fullRenderer = null;
	};
}

/**
 * Draw every system once.
 *
 * Synchronous by design: callers clone the SVG immediately afterwards. With no
 * canvas mounted this is a no-op, and the caller's existing "no score drawn"
 * error remains the honest answer.
 */
export function renderFullScore(): void {
	fullRenderer?.();
}
