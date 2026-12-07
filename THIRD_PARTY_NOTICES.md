# Third-party notices

WebScore is licensed under the GNU Affero General Public License, version 3
only. See [LICENSE](LICENSE). This file records the licenses of material that is
vendored, self-hosted or otherwise distributed with the app.

## Vendored model

- **Basic Pitch** (`public/models/basic-pitch/`) — Spotify's audio-to-MIDI
  model, licensed under the Apache License 2.0.
  <https://github.com/spotify/basic-pitch>

## Self-hosted typefaces

All files are served from `public/fonts/` rather than a third-party font host.

- **Bodoni Moda** — Copyright 2019 The Bodoni Moda Project Authors, licensed
  under the SIL Open Font License 1.1.
- **IBM Plex Mono** and **IBM Plex Sans** — Copyright 2017 IBM Corp., licensed
  under the SIL Open Font License 1.1.
- **Bravura** and **Bravura Text** — Copyright 2015 Steinberg Media Technologies
  GmbH, licensed under the SIL Open Font License 1.1. The segno mark in the
  masthead is drawn from Bravura's outline.

The full SIL Open Font License text travels with the fonts in
`public/fonts/OFL.txt`.

## Runtime packages

The JavaScript dependencies and their licenses are listed in `package.json` and
each package's own license file. Notable ones include VexFlow (MIT), Vue (MIT),
Pinia (MIT), smplr (MIT), Supabase JS (MIT) and the Anthropic SDK (MIT).

Sample kits are streamed from the soundfont hosts documented in
`docs/sound.md`; their samples keep the license of the kit they come from.
