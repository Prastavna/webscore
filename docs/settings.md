# Settings

The preferences that describe the person rather than the piece.

**Ctrl/Cmd+, — or the gear in the masthead, or `Ctrl+K → "Open settings"`.**

The dividing line is what travels. A score's key, tempo and parts belong to the
music, so they stay on the rail and go into the file. What is left describes the
person rather than the piece, lives in `localStorage`, and is never written into
a score: `src/stores/settings.ts`. (The AI key is the exception that is sent on
AI requests, directly to the endpoint; see [AI, with your own key](ai.md).)

| Setting | What it changes |
| --- | --- |
| Theme | System, Light or Dark (`src/stores/theme.ts`) |
| Touch entry | The on-screen keybed, fretboard or drum pads; off by default on a mouse, on by default with a finger |
| Narrow-screen rail | Whether the rail starts folded away on a phone or tablet |
| Default instrument | The part a new score starts with, and what the rail's **Add** picker opens on |
| Side rail width | The rail, on screens wide enough for it to be a column |
| Account, scores and backups | The saved-score library, optional sign-in, cloud copies and whole-library backups live in **Scores** in the masthead; account actions are repeated here |
| AI key and base URL | The same panel the AI dialogs use — see [AI](ai.md) |

Changing the default instrument leaves open scores alone; it is the starting
point for the next one, not a conversion.

## Where saved work lives

**Scores** in the masthead opens the library: the records on this device, the
cloud copy when a backend is configured, whole-library backups, and account
actions. It is a full screen rather than a dialog, because browsing saved work
is not a preference. `Ctrl/Cmd+K` lists the five most recent scores above the
commands, so the palette also works as a score switcher.

Settings keeps what describes the person: instrument, rail, appearance, touch,
the AI key and diagnostics. The account panel stays here as a shortcut for the
account half.

## Theme

**Ctrl/Cmd+K → "Switch theme"** cycles System → Light → Dark, and the same
choice is a row of buttons under **Settings → Appearance**. System is the
default: the app follows the operating system and changes with it while it is
open. The choice is remembered in this browser.

The score sheet deliberately stays white in both themes. Notation is printed
ink, and an exported or printed score must not change with the room; the shell,
rail, dialogs and charts follow the theme. Dark tokens live in
`:root.dark` in `styles/global.css` and are held to the same AA contrast bar by
`core/contrast.test.ts`. There is no interface language setting: the app is
English-only, and the dead placeholder that used to suggest otherwise is gone.

## Dragging the rail

The seam between the rail and the score is a splitter (`RailHandle.vue`). Drag
it, or focus it and use the arrow keys — `Home` and `End` for the extremes,
`Enter` to reset, and double-click does the same. The width is carried as a CSS
variable so it applies only above the `lg` breakpoint; below it the rail is a
strip across the top and takes the full width, and the splitter is not there to
be found. On a narrow screen, **Hide editing panels** folds the strip away; the
choice is remembered, and a finger-sized screen starts folded.

The floor and ceiling in `settings.ts` are measured rather than chosen: the floor
is the narrowest the rail goes, with every section open, before a control is
pushed off the edge. Between the floor and the default, the rows that cannot fit
wrap instead of clipping.
