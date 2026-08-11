---
name: verify
description: Build, launch, and drive WebScore headlessly to verify changes at the UI surface.
---

# Verifying WebScore

Vue 3 + Vite SPA, no router. Unit tests exist for the quantizer (`src/core/arrange.test.ts`, run with `vp test`); everything else is verified at the browser surface.

## Launch

```bash
bun run dev   # note the port it prints — 5173 is often taken, it falls back to 5174+
```

## Drive (headless, no playwright package installed)

Use the playwright-cached headless shell directly via CDP with node 24's native WebSocket:

- Binary: `~/.cache/ms-playwright/chromium_headless_shell-1228/chrome-headless-shell-linux64/chrome-headless-shell`
- Launch with `--remote-debugging-port=<port> --no-sandbox about:blank`, poll `http://127.0.0.1:<port>/json` for the page target, connect to `webSocketDebuggerUrl`.
- Useful CDP calls: `Runtime.enable`, `Page.navigate`, `Runtime.evaluate` (`awaitPromise`, `returnByValue`), `Page.captureScreenshot`.
- Wait ~2.5s after navigate for VexFlow to render.

## Flows worth driving

- Note entry: dispatch `keydown` for letters a–g on `window`; check `svg .vf-notehead` count grows.
- Commands: press `Ctrl+K` for the palette, type a few letters, `Enter`. Options are
  `[role=option]`; the search field is `[aria-label="Search commands"]`. This reaches
  every action — there is no toolbar of buttons any more.
- Rail controls: parts are `aside button[aria-current]`, note lengths are `[role=radio]`.
- Keyboard map: `?` toggles `[aria-label="Keyboard map"]`; it relabels per instrument.
- Toasts: `[data-sonner-toast]` elements, read `textContent`.
- Confirm dialogs: override `window.confirm = () => true` before clicking New / examples / remove-part.
- MIDI, without hardware: before navigating, `Page.addScriptToEvaluateOnNewDocument` a stub that
  replaces `navigator.requestMIDIAccess` with a resolved fake `{inputs: Map, outputs: Map,
  onstatechange}` and stashes the fake input port on `window.__fakePort` (must run pre-load — the
  midi store bakes `supported` into its status at creation). Click "Connect a MIDI keyboard", then
  inject notes with `window.__fakePort.onmidimessage({data: new Uint8Array([0x90, note, vel]),
  timeStamp: performance.now()})` — the store trusts `event.timeStamp`, so timing-sensitive flows
  (recording, latency calibration) can be driven with fabricated timestamps. Timing math survives a
  suspended AudioContext.

## Gotchas

- Cloud save (Supabase `scores` table) needs a signed-in Google session — not drivable headlessly; verify the signed-out gating toasts instead and say so.
- Keyboard shortcuts are ignored when focus is in a form field (except Ctrl+S).
