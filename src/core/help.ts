// In-app help and the tour, kept as data so the dialog stays a view.
//
// The prose is deliberately short: one job per topic, the keys that do it, and
// the honest limit where there is one. The user guide remains the long form.

export interface HelpTopic {
	id: string;
	title: string;
	keywords: string;
	body: string;
}

export const HELP_TOPICS: HelpTopic[] = [
	{
		id: "first-note",
		title: "Write your first note",
		keywords: "start begin note letter keyboard entry empty",
		body: `Click the score, then press A–G. The letter names the pitch on the page; the note length is whatever the rail shows under Next note.

Press 7 for a whole note, 6 half, 5 quarter, 4 eighth, 3 sixteenth, 2 thirty-second. A dot adds half the length again. R writes a rest.

Shift+A–G adds the note to the previous event as a chord.`,
	},
	{
		id: "selection",
		title: "Select, copy and paste a range",
		keywords: "selection range copy cut paste duplicate clipboard shift click",
		body: `Click a note, then shift-click a later one. Shift+arrow extends one event at a time; Shift+Home/End reaches the edges; Shift+PageUp/Down grows by bars.

Ctrl/Cmd+C copies, X cuts, V pastes at the caret and D duplicates after the selection. Delete removes the range. Each is one undo step.

A range stays in one staff and voice. Copy it, change part, and paste: pitches stay at concert pitch, and tab or drums are adapted for the destination.`,
	},
	{
		id: "practice",
		title: "Practise a passage",
		keywords: "practice loop speed metronome click count in slow play cursor",
		body: `Shift+Space plays from the caret. L loops the bar under the caret; Shift+L loops the selected bars. M turns the click on, and the rail adds a count-in and 50–120% speed without changing notation.

A loop follows repeats and jumps in performance order, so a written bar that repeats is heard the way the score plays. Play-along with a transcription stays out of a loop. While it plays, the page follows the playhead; scroll the score yourself to stop that, then press **Follow playhead** at the top right to resume.`,
	},
	{
		id: "mixer",
		title: "Balance the parts",
		keywords: "mixer mute solo volume level master stems balance",
		body: `The Mixer section has mute, solo, a level per part and a master level. The mix is saved with the score, so a .webscore file carries its balance.

Notation, print and MusicXML ignore the mix. Live playback, MIDI export and WAV rendering all read the same rules: mute wins, solo silences every non-soloed part.`,
	},
	{
		id: "charts",
		title: "Chords and the chart view",
		keywords: "chord symbol chart lead sheet harmony transpose lyrics",
		body: `The Charts section writes a chord symbol on the note under the caret, or names one from two or more selected notes. Symbols are stored at concert pitch and drawn in the part's written key.

Chart view shows a lead sheet or a bar-by-bar chord chart with verse-1 lyrics. It is a screen view, not a separately printed chart.`,
	},
	{
		id: "ai",
		title: "AI with your own key",
		keywords:
			"ai provider byok key compose selection reharmonize simplify openai anthropic gemini ollama",
		body: `WebScore has no hosted AI. Choose a provider and model in Settings or the AI panel, then add your key. Settings are stored in this browser (or this tab only) and requests go straight to the provider or the base URL you name.

Ctrl/Cmd+Shift+A edits the selected passage: reharmonize, simplify the rhythm, continue a phrase, fix a transcription, vary a drum groove, suggest lyric stresses or a voicing. The dialog shows the passage, a preview and an approximate token count before you accept. Accepting is one undo step.

AI never receives the whole score unless you ask it to compose one.`,
	},
	{
		id: "files",
		title: "Save, back up and hand over",
		keywords:
			"save export import file webscore musicxml mxl compressed midi wav svg png print pdf",
		body: `Autosave keeps the working score in this browser. Save now (Ctrl/Cmd+S) writes it immediately. The library holds every device score, with search, tags, folders and duplicate.

Import takes a .musicxml, .xml or compressed .mxl file from another notation program. Export a .webscore file for an exact backup, MusicXML for another notation program, MIDI for a DAW, WAV for listening or stems, SVG/PNG for a picture, or use Print → Save as PDF. A .webscore file is the only format that keeps kits, mix, form and layout exactly.`,
	},
	{
		id: "offline",
		title: "Install and work offline",
		keywords: "offline pwa install service worker cache airplane",
		body: `A production build is installable and caches the shell, chunks and fonts. A reload with no network can open the editor. Sample kits are cached as they are used; AI, cloud and uncached samples still need a connection.

Offline install and caching are validated in Chromium. Firefox and Safari behaviour is not guaranteed.`,
	},
	{
		id: "cloud",
		title: "Optional cloud and versions",
		keywords:
			"cloud sync supabase account sign in conflict version restore delete export",
		body: `Cloud is optional. A build without Supabase keeps every local feature and says cloud sync is not configured. With a project connected, Save to your account writes an explicit copy.

Saving checks the version it last saw. If the cloud copy changed elsewhere, WebScore asks you to overwrite it, open the server copy, or save a new copy rather than losing either side. Earlier versions can be restored from the library. Settings can export every cloud score or delete the account.`,
	},
	{
		id: "keyboard",
		title: "Keyboard and accessibility",
		keywords: "keyboard shortcut keys screen reader accessibility aria focus",
		body: `Press ? for the keyboard map and Ctrl/Cmd+K for every command. Tab and Shift+Tab move through controls; dialogs trap focus and Escape closes them.

The status bar announces the part, bar, beat and selected note to a screen reader. Help → Read the score as text opens a plain list of parts and bars for non-visual review.`,
	},
	{
		id: "touch",
		title: "Write on a touch screen",
		keywords:
			"touch mobile phone tablet on-screen keybed piano fretboard drums tap double tap long press",
		body: `The on-screen instrument shows a piano keybed for pitched parts, a fretboard for guitar and bass, and drum pads for a kit. Tap a key to write it at the cursor and hear it. The piano button in the masthead, or Ctrl/Cmd+K → Show the touch entry, hides or shows it.

Tap a staff to move the cursor. Double-tap a staff position to write the pitch at that height. Long-press a note and drag to select a range; a short drag scrolls instead. On a narrow screen, Hide editing panels folds the rail away.`,
	},
	{
		id: "theme",
		title: "Change the theme",
		keywords: "theme dark light appearance system night contrast colour",
		body: `Ctrl/Cmd+K → Switch theme moves through System, Light and Dark. The same choice is under Settings → Appearance. System follows the device and changes with it while the app is open.

The score sheet stays white in every theme, because notation and print are black on paper. The rail, dialogs and charts follow the theme.`,
	},
	{
		id: "view",
		title: "Zoom and page spread",
		keywords: "zoom page pages spread two book wide screen scale view controls",
		body: `The controls at the top right of the score set the scale from 50% to 200%. Ctrl/Cmd++ and Ctrl/Cmd+- change it; Ctrl/Cmd+0 returns to 100%.

On a window 1280 px or wider, the split button switches between one continuous score and two pages side by side. A manual scroll during playback stops the playhead following; Follow playhead below the zoom slider resumes it.`,
	},
	{
		id: "privacy",
		title: "What leaves this device",
		keywords: "privacy telemetry analytics errors diagnostics network",
		body: `Nothing leaves the device unless you sign in to cloud, use an AI feature, or load an uncached sample. AI requests go straight to the endpoint you configured with your key.

Diagnostics are off by default. The optional usage summary is stored in this browser and only sent if you enable sharing and the build names an endpoint. Error details stay local until you copy or export them.`,
	},
];

export interface TourStep {
	title: string;
	body: string;
	/** A CSS selector for the thing to highlight, or null for a centred card. */
	target: string | null;
}

export const TOUR_STEPS: TourStep[] = [
	{
		title: "The page is the editor",
		body: "Click the score and press A–G to write. Digits choose the note length; R writes a rest.",
		target: "#score",
	},
	{
		title: "The rail holds the piece",
		body: "Parts, key, tempo, form and the next note live here. The same controls are in the command palette.",
		target: "aside.rail",
	},
	{
		title: "Hear it, then slow it down",
		body: "Space plays, Shift+Space starts at the caret, L loops the bar and M turns on the click.",
		target: "footer",
	},
	{
		title: "Select before you edit",
		body: "Click, then shift-click to select a range. Copy, paste, duplicate and AI editing all work on it.",
		target: "#score",
	},
	{
		title: "Everything is a command",
		body: "Ctrl/Cmd+K searches every action. The command palette is the fastest way to find a feature you have not used.",
		target: 'button[aria-label="Run a command"]',
	},
	{
		title: "Keep it and hand it over",
		body: "Autosave keeps the score on this device. Export .webscore to back it up, or MusicXML/MIDI/WAV/print for a bandmate.",
		target: "#score",
	},
];

/** Case-insensitive search over title, keywords and body. */
export function searchHelp(query: string): HelpTopic[] {
	const text = query.trim().toLocaleLowerCase();
	if (!text) return HELP_TOPICS;
	return HELP_TOPICS.filter((topic) =>
		`${topic.title} ${topic.keywords} ${topic.body}`
			.toLocaleLowerCase()
			.includes(text),
	);
}
