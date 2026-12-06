# Privacy

WebScore is local-first. The short version: your score is stored in your
browser, audio transcription happens in your browser, AI uses your own key, and
there is no analytics or telemetry. This page lists the exceptions plainly.

## Stored in your browser

- **Scores** — IndexedDB database `webscore`, object store `scores`. A record
  holds the score, its title, creation/update/opened timestamps, library tags and
  folder, and derived metadata (instruments, tempo, key, bar count). Voices,
  ties, slurs, dynamics, articulations, chord symbols, lyrics, alternate tunings,
  capo, drum voices, the mixer levels, the pickup, form marks and print/page
  layout are fields of that score, so they stay on this device exactly like
  pitches and rhythms, travel in a `.webscore` file, and are uploaded only if you
  explicitly save the score to an optional cloud account. They add no network
  path of their own.
- **Preferences** — `localStorage`: default instrument, first-run answered
  flag, rail width, last kit per instrument, practice speed/click/count-in/loop,
  the last-score pointer, the clean-close flag, and your AI key/base URL (unless
  you choose session-only).
- **Session-only AI key** — `sessionStorage`, cleared when the tab closes, when
  you tick “Keep the key only for this tab”.
- **The transcription recording** — kept in memory for play-along during the
  session. It is not written to the score, IndexedDB, the cloud or a file.

Clearing this site's data in your browser erases the local scores and
preferences. Export a `.webscore` file first if you want a backup. Private or
restricted browsing can block storage; the app then works in memory and warns
that it could not autosave.

## What leaves the browser

Nothing about your score or audio leaves by default. These are the paths that
do:

- **AI, when you use it.** The request goes from the page directly to Anthropic
  (or the base URL you entered) with your key. It contains your prompt for
  composition, or the detector's description/notes and the file name for
  transcription and arrangement. It never contains the audio recording: the
  Messages API has no audio input, and WebScore does not upload the file. The
  key is sent on that request; it does not pass through a WebScore server
  because there is none.
- **Optional cloud, when you use it.** If Supabase is configured and you are
  signed in, `Ctrl/Cmd+K → Save to your account` uploads the current score to
  Supabase, where it is stored as a row in your account. Google handles the
  sign-in. The `scores` table is protected by row-level security so a user can
  read and change only their own rows. Local autosave, the local library and
  file exports do not upload anything. Cloud is not required, an unconfigured
  build never contacts Supabase, and the command is disabled in that case.
- **Third-party assets.** The app loads Google Fonts, sampled instrument kits
  (from the soundfont/drum-machine hosts named in `README.md`), and the Bravura
  fonts used when making a PNG. Those hosts see a normal asset request. The
  service worker caches the app shell, its chunks and the fonts it can fetch;
  sample kits keep their own cache. The Basic Pitch model is served with the
  app, not fetched from a third party.
- **Your own file downloads and print** are created in the browser; they are
  not uploaded. That includes `.webscore`, MusicXML (with its lyrics, tunings,
  voices, transposition, expression, chord symbols and form), MIDI, WAV, SVG,
  PNG and the print sheet the browser turns into a PDF. A starter template is
  built locally too; it is not fetched from a server. WAV rendering happens in
  an `OfflineAudioContext` and never leaves the page.

There are no analytics, advertising pixels, crash-reporting services or
telemetry. The crash screen says “Nothing has been sent anywhere” because it is
true: **Export draft** and **Copy error details** are local actions you choose.

## Accounts and control

- No account is needed for writing, playback, local saving, the local library,
  images, print, MIDI or audio transcription's on-device analysis.
- AI is optional and always uses your key. Use a key you are willing to revoke;
  browser storage is readable by any script running on the origin. **Forget
  key** removes it, and the session-only option limits its life to the tab.
- In the local library you can rename, duplicate and delete local scores. In the
  Cloud tab you can delete cloud scores.
- Signing out ends the cloud session. Deleting the account itself is not exposed
  in the app yet; use the Supabase project's normal account controls if you need
  that.

## Limits worth knowing

- A crash can prevent a pending autosave from reaching IndexedDB. The recovery
  banner and the crash screen's **Export draft** exist for that case.
- A hosted AI key and a server-side proxy are deliberately absent, so a
  compromised key is yours to revoke rather than a project secret to rotate.
- A production build installs a service worker and caches the app shell, chunks
  and fonts, so a reload with no network can open the editor. Sample kits are
  cached as they are used; AI, cloud and uncached samples still need the
  network. Offline install/caching has been validated in Chromium; Firefox and
  Safari behaviour is not guaranteed.
- Local data lives in one browser profile on one device. It does not sync
  unless you explicitly use the optional cloud path or move a `.webscore` file.
  There are no share links, embeds or collaboration, so a score reaches another
  person only as a file you export yourself. Library tags and folders stay on
  the device and are not written into `.webscore`.

Questions about this page should be answered by the code it describes:
`src/lib/local-store.ts`, `src/stores/ai-key.ts`, `src/lib/supabase.ts`,
`src/core/audio.ts`, `src/lib/ai-score.ts` and `src/lib/fatal.ts`.
