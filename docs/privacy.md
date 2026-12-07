# Privacy

WebScore is local-first. The short version: your score is stored in your
browser, audio transcription happens in your browser, AI uses your own key, and
usage events are opt-in and local. There is no analytics service and no default
telemetry endpoint. This page lists the exceptions plainly.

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
  tour seen flag, dismissed contextual tips, the last-score pointer, the
  clean-close flag, diagnostics consent and the bounded local event/error logs,
  and your AI key/base URL (unless you choose session-only).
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

- **AI, when you use it.** The request goes from the page directly to the
  provider you selected (or the base URL you entered) with your key. It contains
  your prompt for composition, or the detector's description/notes and the file
  name for transcription and arrangement. It never contains the audio
  recording: WebScore sends the detector's text output, not the file. The key is
  sent on that request; it does not pass through a WebScore server because there
  is none.
- **Optional cloud, when you use it.** If Supabase is configured and you are
  signed in, **Save to your account** or the Settings per-score control uploads
  the current score to Supabase, where it is stored as a row in your account.
  Google handles the sign-in. The `scores` table and its `score_versions`
  archive are protected by row-level security so a user can read and change only
  their own rows. A version conflict is resolved in the page; the server does
  not receive both copies unless you choose to keep both. **Export every cloud
  score** downloads a JSON archive; **Delete account** calls a scoped SQL
  function that removes the account, its scores and its versions. Local
  autosave, the local library and file exports do not upload anything. Cloud is
  not required, an unconfigured build never contacts Supabase, and the commands
  are disabled in that case.
- **Usage events, only if you opt in.** Action names such as `first_note` or
  `score_exported`, with counts, booleans and short enum values. No score, title,
  note, key, email, URL fragment or account. They are stored locally and sent
  only when the build names an endpoint (`VITE_DIAGNOSTICS_ENDPOINT`) and you
  use **Send now** or leave with sharing enabled. There is no default endpoint.
- **Error details, kept locally.** A crash records the message, stack, context,
  page URL and user agent in this browser. Emails, API-key-like strings and
  bearer tokens are redacted before storage. They leave only through your own
  **Export** or **Send now** action.
- **MIDI hardware check, only when you start it.** The check reads the MIDI
  ports and messages that the browser exposes while it runs. It keeps port
  names, device names, raw MIDI bytes and timestamps, and it writes them only
  to the report that you download. The check stops when you stop it or close
  the dialog, and it does not upload the report.
- **Third-party assets.** The app loads sampled instrument kits from the
  soundfont/drum-machine hosts named in `docs/sound.md`. Those hosts see a
  normal asset request. The typefaces (Bodoni Moda, IBM Plex Mono, IBM Plex
  Sans, Bravura and Bravura Text) are served with the app from its own origin,
  not from a font CDN. The service worker caches the app shell, its chunks and
  its fonts; sample kits keep their own cache. The Basic Pitch model is served
  with the app, not fetched from a third party.
- **Your own file downloads and print** are created in the browser; they are
  not uploaded. That includes `.webscore`, MusicXML (with its lyrics, tunings,
  voices, transposition, expression, chord symbols and form), MIDI, WAV, SVG,
  PNG and the print sheet the browser turns into a PDF. A starter template is
  built locally too; it is not fetched from a server. WAV rendering happens in
  an `OfflineAudioContext` and never leaves the page.

There are no advertising pixels or crash-reporting services. Usage events are
off until you enable them, and error details are local. The crash screen says
“Nothing has been sent anywhere” because it is true: **Export draft** and
**Copy error details** are local actions you choose. **Settings → Privacy and
diagnostics → Open the local log** shows exactly what is stored and lets you
export, copy or clear it.

## Accounts and control

- No account is needed for writing, playback, local saving, the local library,
  images, print, MIDI or audio transcription's on-device analysis.
- AI is optional and always uses your key. Use a key you are willing to revoke;
  browser storage is readable by any script running on the origin. **Forget
  key** removes it, and the session-only option limits its life to the tab.
- In the local library you can rename, duplicate and delete local scores. In the
  Cloud section you can delete cloud scores and open their version history.
- Signing out ends the cloud session. **Scores → Account → Delete account**
  removes the account, its cloud scores and its version history through a
  `security definer` function scoped to `auth.uid()`. Export first if you want a
  copy; the device scores are separate and are not touched by account deletion.
- **Settings → Privacy and diagnostics** is the consent switch for usage events
  and the local error log. Turning it off stops new events; clearing removes the
  stored bundle.

## Limits worth knowing

- A crash can prevent a pending autosave from reaching IndexedDB. The recovery
  banner and the crash screen's **Export draft** exist for that case.
- A hosted AI key and a server-side proxy are deliberately absent, so a
  compromised key is yours to revoke rather than a project secret to rotate.
- A production build installs a service worker and caches the app shell, chunks
  and self-hosted fonts, so a reload with no network can open the editor. Sample
  kits are cached as they are used; AI, cloud and uncached samples still need the
  network. Offline install/caching has been validated in Chromium; Firefox and
  Safari behaviour is not guaranteed.
- Local data lives in one browser profile on one device. It does not sync
  unless you explicitly use the optional cloud path or move a `.webscore` file.
  There are no share links, embeds or collaboration, so a score reaches another
  person only as a file you export yourself. Library tags and folders stay on
  the device and are not written into `.webscore`.

Questions about this page should be answered by the code it describes:
`src/lib/local-store.ts`, `src/stores/ai-key.ts`, `src/lib/supabase.ts`,
`src/core/audio.ts`, `src/lib/ai-score.ts`, `src/lib/fatal.ts`,
`src/lib/diagnostics.ts` and `src/lib/scores.ts`.
