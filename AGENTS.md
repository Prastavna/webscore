<!--VITE PLUS START-->

# Using Vite+, the Unified Toolchain for the Web

This project is using Vite+, a unified toolchain built on top of Vite, Rolldown, Vitest, tsdown, Oxlint, Oxfmt, and Vite Task. Vite+ wraps runtime management, package management, and frontend tooling in a single global CLI called `vp`. Vite+ is distinct from Vite, and it invokes Vite through `vp dev` and `vp build`. Run `vp help` to print a list of commands and `vp <command> --help` for information about a specific command.

Docs are local at `node_modules/vite-plus/docs` or online at https://viteplus.dev/guide/.

## Built-in Commands vs Scripts

`vp <name>` runs a built-in command. `vp run <name>` runs a `package.json` script or a `vite.config.ts` task. Scripts cannot overwrite built-ins, so `vp dev` and `vp run dev` may do different things. Check `package.json` and `vite.config.ts` first, and run `vp run <name>` when the project defines a script or task with that name.

## Review Checklist

- [ ] Run `vp install` after pulling remote changes and before getting started.
- [ ] Run `vp check` and `vp test` to format, lint, type check and test changes.
- [ ] Check if there are `vite.config.ts` tasks or `package.json` scripts necessary for validation, run via `vp run <script>`.
- [ ] If setup, runtime, or package-manager behavior looks wrong, run `vp env doctor` and include its output when asking for help.

<!--VITE PLUS END-->

# WebScore

WebScore is a local-first browser notation editor: a Vue 3 + Vite+ SPA with no
router and no backend requirement. Keep it usable with no account and no
network, and keep the notation math deterministic.

Start with `CONTRIBUTING.md` for setup, checks, code style and the invariants
that are easy to break. `docs/architecture.md` explains how the modules fit
together; `docs/` also holds the user guide, accessibility and privacy notes.

## Toolchain and conventions

- Bun is the package manager (`devEngines` pins the version).
- Use the project's `vp` (from the `vite-plus` dependency), not a global one:
  `vp dev`, `vp check`, `vp test run`, `vp run build`, `vp run test:e2e`.
- Formatting and lint config in `vite.config.ts` is the source of truth: tabs,
  double quotes, 80 columns, sorted imports (Markdown is exempt). Do not add a
  second linter or formatter.
- Vue SFCs use `<script setup lang="ts">`; shared state lives in Pinia stores;
  styling is Tailwind with reka-ui/shadcn-style components.

## Before finishing

- Run `vp check` (format, lint, types) and `vp test run` (unit tests colocated
  in `src/**/*.test.ts`).
- For UI changes, run `vp run test:e2e` (Playwright starts its own server on
  `127.0.0.1:4173`) and drive the changed surface yourself.

## UI verification notes

- There is no toolbar: actions are reachable through the command palette
  (`Ctrl/Cmd+K`), the keyboard map (`?`) and direct shortcuts. Keep them in
  agreement with `src/composables/useCommands.ts`.
- Keyboard shortcuts are ignored while focus is in a form field, except
  `Ctrl/Cmd+S`.
- Cloud save needs a signed-in Google session; signed-out checks should expect
  the gating toast instead.
- Web MIDI is Chromium-only and needs hardware or a stubbed
  `navigator.requestMIDIAccess`. Call out in the pull request anything you could
  not verify.
