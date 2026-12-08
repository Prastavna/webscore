# Accessibility notes

This is the M5 accessibility audit, written down so the next change has a
baseline. It is a practical pass over the paths WebScore offers, not a
third-party WCAG certification.

## What is in place

| Area | Implementation |
| --- | --- |
| Keyboard paths | Every editor action is in the command registry and the keyboard layer; `?` shows the live map. |
| Skip link | The first link skips to `#score`; the score is focusable and takes the keyboard. |
| Focus order | Dialogs use `DialogShell`: focus starts inside, Tab is trapped, Escape closes, and focus returns to the opener. |
| Focus visibility | One high-contrast focus ring; the shell gets a lighter ring. Reduced-motion queries are honoured. |
| Score navigation | The score region has a live label naming the part, bar and range; `StatusBar` announces the part, bar, beat, note and selection through a polite live region. |
| Text alternative | **Read the score as text** lists every part, bar, duration, pitch, chord, dynamic and lyric in reading order. The SVG itself is hidden from the accessibility tree so a reader is not walked through decoration. |
| Names and state | Icon-only buttons have `aria-label`; toggles use `aria-pressed`; tabs use `role="tab"`/`aria-selected`; the palette is a combobox/listbox. |
| Contrast | `core/contrast.test.ts` checks muted ink on paper, plate and plate-2, shell ink on shell, and both status accents on paper against the AA 4.5:1 bar. |
| Touch targets | Coarse pointers get 44 px buttons and fields; fine pointers keep the compact laptop layout. |
| Motion | `prefers-reduced-motion` collapses animations and transitions. |
| Offline/error states | The crash screen is a plain `role="alert"` page with large actions and no dependency on the editor. |

## Verified automatically

- A Playwright path tabs to the skip link, lands on the score, writes notes, and
  opens the text score view with focus on the text.
- Unit tests cover the contrast pairs and the text transcript.
- The command palette, dialogs and rail are exercised by the other Playwright
  paths through accessible roles and names.

## Not verified

- A real screen reader (NVDA, JAWS, VoiceOver, Orca) has not been used on the
  score, rail or candidate dialogs. The text view and live region are designed
  for that use, but reading order and verbosity need a human pass.
- Zoom to 200%/400%, Windows High Contrast and forced-colors mode have not been
  separately checked.
- Touch entry passed on a real Android phone (Brave/Chromium, 360×712 CSS px):
  scrolling, double-tap timing, long-press selection, the keybed and the
  toggles work. iOS Safari, a tablet and audible audition still need a device
  pass.
- The SVG notation is intentionally not exposed as a navigable graphic. A
  reader uses the text view rather than exploring the engraving.

## Where to look

- `src/components/editor/ScoreCanvas.vue` — score label and event tagging.
- `src/components/editor/StatusBar.vue` — live cursor sentence.
- `src/core/score-text.ts` and `src/components/editor/ScoreTextDialog.vue` —
  text alternative.
- `src/components/ui/DialogShell.vue` — focus trap and return.
- `src/core/contrast.ts` and `src/core/contrast.test.ts` — palette maths.
- `src/styles/global.css` — focus ring, reduced motion and coarse-pointer sizes.
- `e2e/m5.spec.ts` — the keyboard/text path.
