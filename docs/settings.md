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
| Default instrument | The part a new score starts with, and what the rail's **Add** picker opens on |
| Side rail width | The rail, on screens wide enough for it to be a column |
| Cloud account | Optional Google sign-in, the **Save to your account** command, and the cloud score list; local scores are unaffected |
| AI key and base URL | The same panel the AI dialogs use — see [AI](ai.md) |

Changing the default instrument leaves open scores alone; it is the starting
point for the next one, not a conversion.

## Dragging the rail

The seam between the rail and the score is a splitter (`RailHandle.vue`). Drag
it, or focus it and use the arrow keys — `Home` and `End` for the extremes,
`Enter` to reset, and double-click does the same. The width is carried as a CSS
variable so it applies only above the `lg` breakpoint; below it the rail is a
strip across the top and takes the full width, and the splitter is not there to
be found.

The floor and ceiling in `settings.ts` are measured rather than chosen: the floor
is the narrowest the rail goes, with every section open, before a control is
pushed off the edge. Between the floor and the default, the rows that cannot fit
wrap instead of clipping.
