// Every action in WebScore, in one list.
//
// The palette, the keyboard map and the shell all read from here, so a command
// gets its name, its shortcut and its availability in exactly one place. Titles
// are written in active voice and name what happens, not how it is built.
import { type ComputedRef, computed } from "vue";

import { measureStartIndices } from "@/core/bars";
import { EXAMPLES } from "@/core/examples";
import {
	DRUMS,
	INSTRUMENTS,
	getInstrument,
	tuningFor,
} from "@/core/instruments";
import {
	type Articulation,
	type Duration,
	eventTicks,
	measureTicks,
} from "@/core/model";
import { KEY_SIGNATURES, midiFromName, midiToName } from "@/core/pitch";
import { formatSpeed, loopLabel } from "@/core/practice";
import { DYNAMICS } from "@/core/sequence";
import { themeLabel } from "@/core/theme";
import { isCloudConfigured } from "@/lib/supabase";
import { useAuthStore } from "@/stores/auth";
import { useMidiStore } from "@/stores/midi";
import { usePracticeStore } from "@/stores/practice";
import { useScoreStore, type MeasureFlag } from "@/stores/score";
import { SCORE_PAGES_MIN_VIEWPORT, useSettingsStore } from "@/stores/settings";
import { useThemeStore } from "@/stores/theme";
import { useUiStore } from "@/stores/ui";

import { useScoreActions } from "./useScoreActions";

export type CommandSection =
	| "Recent scores"
	| "Transport"
	| "Input"
	| "Write"
	| "Expression"
	| "Move"
	| "Bars"
	| "Parts"
	| "Score"
	| "File"
	| "AI"
	| "View"
	| "Settings"
	| "Help";

export interface Command {
	id: string;
	/** What happens, in active voice. */
	title: string;
	/** One line of explanation. Never repeats the title. */
	hint?: string;
	section: CommandSection;
	/** Display tokens, e.g. ["Ctrl", "S"]. */
	keys?: string[];
	/** Shown in the palette before you type anything. */
	primary?: boolean;
	/** Extra search terms that are not in the title. */
	keywords?: string;
	disabled?: boolean;
	run: () => void;
}

export const IS_MAC =
	typeof navigator !== "undefined" &&
	/Mac|iP(hone|ad)/.test(navigator.platform);

/** The modifier this platform actually uses, for display. */
export const MOD = IS_MAC ? "⌘" : "Ctrl";

export const TIME_SIGS = [
	{ label: "4/4", beats: 4, beatValue: 4 },
	{ label: "3/4", beats: 3, beatValue: 4 },
	{ label: "2/4", beats: 2, beatValue: 4 },
	{ label: "6/8", beats: 6, beatValue: 8 },
	{ label: "12/8", beats: 12, beatValue: 8 },
];

export const DURATION_NAMES: {
	value: Duration;
	name: string;
	/** The fraction of a bar, for tight spaces. */
	short: string;
	key: string;
}[] = [
	{ value: "w", name: "Whole note", short: "1", key: "7" },
	{ value: "h", name: "Half note", short: "1/2", key: "6" },
	{ value: "q", name: "Quarter note", short: "1/4", key: "5" },
	{ value: "8", name: "Eighth note", short: "1/8", key: "4" },
	{ value: "16", name: "Sixteenth note", short: "1/16", key: "3" },
	{ value: "32", name: "Thirty-second note", short: "1/32", key: "2" },
];

export const ARTICULATION_NAMES: { value: Articulation; label: string }[] = [
	{ value: "staccato", label: "Staccato" },
	{ value: "accent", label: "Accent" },
	{ value: "tenuto", label: "Tenuto" },
	{ value: "marcato", label: "Marcato" },
];

export function useCommands(): ComputedRef<Command[]> {
	const store = useScoreStore();
	const ui = useUiStore();
	const midi = useMidiStore();
	const auth = useAuthStore();
	const settings = useSettingsStore();
	const practice = usePracticeStore();
	const theme = useThemeStore();
	const actions = useScoreActions();

	/** Index of the first event in the bar the cursor is sitting in. */
	function barBoundaries(): number[] {
		const events = store.currentVoiceEvents;
		const mTicks = measureTicks(store.score.timeSig);
		const starts: number[] = [0];
		let filled = 0;
		events.forEach((event, i) => {
			if (filled >= mTicks) {
				starts.push(i);
				filled = 0;
			}
			filled += eventTicks(event);
		});
		return starts;
	}

	function jumpBar(direction: 1 | -1) {
		const events = store.currentVoiceEvents;
		const starts = barBoundaries();
		const here = store.cursor.eventIndex;
		const target =
			direction === 1
				? (starts.find((s) => s > here) ?? events.length)
				: ([...starts].reverse().find((s) => s < here) ?? 0);
		store.setCursor(store.cursor.partIndex, target);
	}

	function stepPart(direction: 1 | -1) {
		const count = store.score.parts.length;
		if (count < 2) return;
		const next = (store.cursor.partIndex + direction + count) % count;
		const part = store.score.parts[next];
		// A different part opens on its upper staff, voice 1.
		const length = part.staves[0]?.events.length ?? 0;
		store.setCursor(next, Math.min(store.cursor.eventIndex, length));
		ui.announce(`${part.name} selected.`);
	}

	/** Whether the cursor is already sitting on a downbeat. */
	function atBarStart(): boolean {
		return measureStartIndices(
			store.currentVoiceEvents,
			store.score.timeSig,
			store.score.pickup,
		).includes(store.cursor.eventIndex);
	}

	/** The first unused rehearsal letter, so a new mark is not a duplicate. */
	function nextRehearsalLetter(): string {
		const used = new Set(
			(store.score.marks ?? [])
				.map((mark) => mark.rehearsal)
				.filter((value): value is string => !!value),
		);
		for (let i = 0; i < 26; i++) {
			const letter = String.fromCharCode(65 + i);
			if (!used.has(letter)) return letter;
		}
		return String((store.score.marks ?? []).length + 1);
	}

	return computed<Command[]>(() => {
		const part = store.currentPart;
		const instrument = part ? getInstrument(part.instrumentId) : null;
		const onDrums = instrument?.playback === "drums";
		/** The fretboard in use, its own tuning override winning. */
		const fretboard = part ? tuningFor(part) : null;
		const lyricPart = instrument?.entryModel === "lyrics";
		const list: Command[] = [];

		// ---- Transport ----
		list.push({
			id: "play",
			title: store.isPlaying ? "Stop" : "Play the score",
			hint: store.isPlaying
				? "Stop playback"
				: practice.loop
					? `From ${loopLabel(practice.loop)}`
					: "From the top",
			section: "Transport",
			keys: ["Space"],
			primary: true,
			keywords: "playback listen audition",
			run: () => void store.togglePlay(),
		});
		list.push(
			{
				id: "play-from-cursor",
				title: store.isPlaying ? "Stop" : "Play from the cursor",
				hint: "Starts at the note under the caret",
				section: "Transport",
				keys: ["Shift", "Space"],
				keywords: "play here current note caret practice",
				run: () => void store.playFromCursor(),
			},
			{
				id: "loop-bar",
				title: practice.loop
					? "Clear the practice loop"
					: "Loop the bar at the cursor",
				hint: practice.loop
					? `${loopLabel(practice.loop)} — loops until stopped`
					: "A written-bar range; repeats are followed",
				section: "Transport",
				keys: ["L"],
				keywords: "loop repeat practice bar range",
				run: () => practice.toggleLoopAtMeasure(store.currentMeasure),
			},
			{
				id: "loop-selection",
				title:
					store.hasSelection && store.selectionMeasures
						? `Loop ${store.selectionMeasures.startMeasure === store.selectionMeasures.endMeasure ? "the selected bar" : "the selected bars"}`
						: "Loop the selection",
				hint: store.hasSelection
					? store.selectionLabel
					: "Select a passage with shift-click or shift-arrow first",
				section: "Transport",
				keys: ["Shift", "L"],
				keywords: "loop repeat practice selection range passage",
				disabled: !store.hasSelection,
				run: () => {
					const span = store.selectionMeasures;
					if (!span) return;
					const same =
						practice.loop?.startMeasure === span.startMeasure &&
						practice.loop?.endMeasure === span.endMeasure;
					practice.setLoop(same ? null : span);
				},
			},
			{
				id: "metronome",
				title: practice.metronome
					? "Stop the metronome"
					: "Metronome during playback",
				hint: "A click on every beat while the score plays",
				section: "Transport",
				keys: ["M"],
				keywords: "metronome click beat practice tempo",
				run: () => practice.toggleMetronome(),
			},
			{
				id: "count-in",
				title: practice.countIn
					? "Play without a count-in"
					: "Count in one bar",
				hint: "A bar of click before the first note",
				section: "Transport",
				keywords: "count in pickup precede start practice",
				run: () => practice.toggleCountIn(),
			},
			{
				id: "speed-down",
				title: "Practise a little slower",
				hint: `Currently ${formatSpeed(practice.speed)}`,
				section: "Transport",
				keywords: "slower speed tempo practice slow",
				disabled: practice.speed <= 0.5,
				run: () => practice.nudgeSpeed(-1),
			},
			{
				id: "speed-up",
				title: "Practise a little faster",
				hint: `Currently ${formatSpeed(practice.speed)}`,
				section: "Transport",
				keywords: "faster speed tempo practice",
				disabled: practice.speed >= 1.2,
				run: () => practice.nudgeSpeed(1),
			},
			{
				id: "speed-reset",
				title: "Practise at full speed",
				hint: "Back to 100%",
				section: "Transport",
				keywords: "speed reset normal tempo 100",
				disabled: practice.speed === 1,
				run: () => practice.resetSpeed(),
			},
		);
		if (store.sourceAudio) {
			list.push({
				id: "play-along",
				title: store.playAlong
					? "Mute the recording"
					: "Play the recording under the score",
				hint: store.sourceAudio.name,
				section: "Transport",
				primary: true,
				keywords: "audio source along backing",
				run: () => {
					store.playAlong = !store.playAlong;
				},
			});
		}

		// ---- Input ----
		if (midi.status !== "unsupported") {
			list.push({
				id: "midi-connect",
				title: midi.listening
					? "Stop listening to MIDI devices"
					: "Connect a MIDI keyboard",
				hint: midi.listening
					? midi.connectedDevices.map((d) => d.name).join(", ") ||
						"No device plugged in"
					: "Detect keyboards attached to this computer",
				section: "Input",
				keywords: "midi keyboard controller device usb hardware",
				run: () => {
					if (midi.listening) midi.disconnect();
					else void midi.connect();
				},
			});
		}
		if (midi.listening) {
			list.push({
				id: "midi-record",
				title: midi.recording
					? "Stop recording and write the take"
					: "Record a MIDI take",
				hint: midi.recording
					? `${midi.takeCount} notes so far`
					: "Play in time; the rhythm is quantized to the score's tempo",
				section: "Input",
				primary: true,
				keywords: "midi record take perform capture rhythm quantize",
				run: () => midi.toggleRecording(),
			});
			list.push({
				id: "midi-refresh",
				title: "Look for MIDI devices again",
				hint: "For a keyboard that is plugged in but not in the list",
				section: "Input",
				keywords:
					"midi refresh rescan detect device missing plugged reconnect usb",
				run: () => midi.refreshDevices(),
			});
			list.push({
				id: "midi-step-entry",
				title: midi.stepEntry
					? "Stop writing MIDI hits into the score"
					: "Write MIDI hits into the score",
				hint: "What you play on the device becomes notes at the cursor",
				section: "Input",
				keywords: "midi record step entry write notes",
				run: () => midi.toggleStepEntry(),
			});
			for (const device of midi.connectedOutputs) {
				if (device.id === midi.outputId) continue;
				list.push({
					id: `midi-out-${device.id}`,
					title: `Play through ${device.name}`,
					hint: "The score and the notes you play both go to it",
					section: "Input",
					keywords: "midi output out module synth hardware route play through",
					run: () => midi.setOutput(device.id),
				});
			}
			if (midi.outputId) {
				list.push({
					id: "midi-out-also-local",
					title: midi.alsoLocal
						? "Let only the MIDI output sound"
						: "Hear the built-in sounds alongside the MIDI output",
					hint: midi.alsoLocal
						? "Stops the built-in sounds doubling the module"
						: "Plays both at once, a few milliseconds apart",
					section: "Input",
					keywords: "midi output local both double alongside monitor sound",
					run: () => midi.toggleAlsoLocal(),
				});
				list.push({
					id: "midi-out-none",
					title: "Play through this computer again",
					hint: "Back to the built-in sounds",
					section: "Input",
					keywords: "midi output local internal builtin route stop through",
					run: () => midi.setOutput(null),
				});
			}
			list.push({
				id: "midi-click",
				title: midi.click ? "Record without a click" : "Record to a click",
				hint: midi.click
					? "The take will start on your first note instead"
					: "The click defines the beats the take is written onto",
				section: "Input",
				keywords: "midi click metronome count in beat tempo time record",
				run: () => midi.toggleClick(),
			});
			if (midi.click) {
				list.push({
					id: "midi-rehearse",
					title: midi.rehearsing
						? "Stop the click"
						: "Hear the click before recording",
					hint: `Runs the click at ${store.score.tempo} bpm without recording anything`,
					section: "Input",
					keywords: "midi click rehearse practice metronome hear speed tempo",
					run: () => midi.toggleRehearse(),
				});
				list.push({
					id: "midi-tap-tempo",
					title: "Tap the click's speed",
					hint: "Tap a pad at the speed you want; the click follows",
					section: "Input",
					keywords:
						"midi tap tempo speed click bpm set metronome slower faster",
					run: () => midi.beginTapTempo(),
				});
			}
			list.push({
				id: "midi-monitor",
				title: midi.monitor
					? "Silence MIDI notes as you play them"
					: "Play MIDI notes as you press them",
				hint: "Sounds each note with the voice its part plays back with",
				section: "Input",
				keywords: "midi monitor sound audible hear thru listen volume",
				run: () => midi.toggleMonitor(),
			});
			for (const delta of [1, -1]) {
				list.push({
					id: `midi-octave-${delta > 0 ? "up" : "down"}`,
					title: `Write MIDI notes an octave ${delta > 0 ? "higher" : "lower"}`,
					hint:
						midi.octaveShift === 0
							? "For a controller too short to reach the register"
							: `Currently ${midi.octaveShift > 0 ? "+" : ""}${midi.octaveShift} octaves`,
					section: "Input",
					keywords: "midi octave transpose shift register range short keyboard",
					run: () => midi.shiftOctave(delta),
				});
			}
		}

		// The touch surface is an input device too, and the palette is where a
		// phone finds it when the rail or masthead button is out of reach.
		list.push({
			id: "touch-entry",
			title: settings.showTouchEntry
				? "Hide the touch entry"
				: "Show the touch entry",
			hint: settings.showTouchEntry
				? "The on-screen keys are taking input"
				: "On-screen keys, fretboard or drum pads for touch screens",
			section: "Input",
			keywords:
				"touch screen mobile phone tablet on-screen keyboard keybed piano fretboard pads tap",
			run: () => settings.toggleTouchEntry(),
		});

		// ---- Write ----
		for (const d of DURATION_NAMES) {
			list.push({
				id: `duration-${d.value}`,
				title: `Write ${d.name.toLowerCase()}s`,
				hint:
					store.selectedDuration === d.value ? "Currently selected" : undefined,
				section: "Write",
				keys: fretboard ? ["Shift", d.key] : [d.key],
				keywords: "duration length note value rhythm",
				run: () => store.setDuration(d.value),
			});
		}
		list.push(
			{
				id: "dot",
				title: store.dotted
					? "Stop writing dotted notes"
					: "Write dotted notes",
				hint: "Adds half the note's length again",
				section: "Write",
				keys: ["."],
				keywords: "dot dotted augment",
				run: () => store.toggleDot(),
			},
			{
				id: "rest",
				title: "Write a rest",
				section: "Write",
				keys: ["R"],
				keywords: "silence pause gap",
				run: () => store.insertRest(),
			},
			{
				id: "delete",
				title: store.hasSelection
					? "Delete the selection"
					: "Delete the selected note",
				hint: store.hasSelection ? store.selectionLabel : undefined,
				section: "Write",
				keys: ["Del"],
				keywords: "remove erase backspace selection range",
				run: () => {
					if (store.hasSelection) store.deleteSelection();
					else store.deleteAtCursor();
				},
			},
			{
				id: "select-all",
				title: "Select the whole voice",
				hint: "A range stays in one staff and voice; copies can cross parts",
				section: "Write",
				keys: [MOD, "A"],
				keywords: "select all range passage",
				run: () => store.selectAll(),
			},
			{
				id: "select-bar",
				title: "Select the bar at the cursor",
				hint: "Useful before copying, deleting or looping a bar",
				section: "Write",
				keywords: "select bar measure range passage",
				run: () => store.selectBar(),
			},
			{
				id: "copy",
				title: "Copy the selection",
				hint: "Kept in this session; paste it into any part",
				section: "Write",
				keys: [MOD, "C"],
				keywords: "copy clipboard duplicate passage",
				disabled: !store.hasSelection,
				run: () => store.copySelection(),
			},
			{
				id: "cut",
				title: "Cut the selection",
				hint: "Copies it and removes it in one undo step",
				section: "Write",
				keys: [MOD, "X"],
				keywords: "cut clipboard remove passage",
				disabled: !store.hasSelection,
				run: () => store.cutSelection(),
			},
			{
				id: "paste",
				title: "Paste at the cursor",
				hint: store.clipboard
					? `${store.clipboard.events.length} events from ${store.clipboard.sourcePartName}`
					: "Nothing has been copied yet",
				section: "Write",
				keys: [MOD, "V"],
				keywords: "paste clipboard insert passage",
				disabled: !store.clipboard,
				run: () => store.pasteClipboard(),
			},
			{
				id: "duplicate",
				title: "Duplicate the selection",
				hint: "Puts a copy directly after the selected passage",
				section: "Write",
				keys: [MOD, "D"],
				keywords: "duplicate copy repeat passage",
				disabled: !store.hasSelection,
				run: () => store.duplicateSelection(),
			},
			{
				id: "undo",
				title: store.undoLabel ? `Undo: ${store.undoLabel}` : "Undo",
				hint: "Takes back the last edit",
				section: "Write",
				keys: [MOD, "Z"],
				primary: true,
				disabled: store.undoStack.length === 0,
				run: () => store.undo(),
			},
			{
				id: "redo",
				title: store.redoLabel ? `Redo: ${store.redoLabel}` : "Redo",
				hint: "Puts the last undone edit back",
				section: "Write",
				keys: [MOD, "Y"],
				disabled: store.redoStack.length === 0,
				run: () => store.redo(),
			},
			{
				id: "transpose-up",
				title: onDrums ? "Change to the next kit voice" : "Raise by a semitone",
				section: "Write",
				keys: ["↑"],
				keywords: "transpose pitch higher sharp",
				run: () => store.transposeSelection(1),
			},
			{
				id: "transpose-down",
				title: onDrums
					? "Change to the previous kit voice"
					: "Lower by a semitone",
				section: "Write",
				keys: ["↓"],
				keywords: "transpose pitch lower flat",
				run: () => store.transposeSelection(-1),
			},
		);
		if (fretboard) {
			list.push(
				{
					id: "string-up",
					title: "Move the note to the string above",
					hint: "Keeps the pitch, changes the fret",
					section: "Write",
					keys: [MOD, "↑"],
					keywords: "tab string fret",
					run: () => store.changeString(-1),
				},
				{
					id: "string-down",
					title: "Move the note to the string below",
					hint: "Keeps the pitch, changes the fret",
					section: "Write",
					keys: [MOD, "↓"],
					keywords: "tab string fret",
					run: () => store.changeString(1),
				},
			);
		}
		if (onDrums) {
			for (const drum of DRUMS) {
				list.push({
					id: `drum-${drum.key}`,
					title: `Write a ${drum.name.toLowerCase()}`,
					section: "Write",
					keys: [drum.shortcut.toUpperCase()],
					keywords: "drum kit percussion hit",
					run: () => store.inputDrum(drum.key),
				});
			}
		}
		if (lyricPart) {
			// Lyrics follow the note under the cursor; the field in the rail is
			// for typing, and these are for the palette and for a quick fix.
			const event = store.currentEvent;
			const lyricTarget = event && !event.rest ? event : null;
			list.push(
				{
					id: "lyric-set",
					title: "Set the lyric on this note",
					hint: "Verse 1; one syllable per note",
					section: "Write",
					disabled: !lyricTarget,
					keywords: "lyrics words voice sing text verse syllable",
					run: () => {
						const current = store.currentEvent;
						if (!current || current.rest) return;
						const existing = current.lyrics?.find((l) => l.verse === 1);
						const text = prompt("Lyric for this note:", existing?.text ?? "");
						if (text === null) return;
						store.setLyric(
							text,
							1,
							existing?.melisma ?? false,
							store.cursor.eventIndex,
						);
						ui.announce(
							text.trim() || existing?.melisma
								? "Lyric written."
								: "Lyric cleared.",
						);
					},
				},
				{
					id: "lyric-clear",
					title: "Clear the lyric",
					hint: "Verse 1 on this note",
					section: "Write",
					disabled: !lyricTarget,
					keywords: "lyrics words voice sing text verse remove",
					run: () => {
						const current = store.currentEvent;
						if (!current || current.rest) return;
						store.setLyric("", 1, false, store.cursor.eventIndex);
						ui.announce("Lyric cleared.");
					},
				},
			);
		}

		if (!onDrums) {
			const current = store.currentEvent;
			const noteAtCursor = current && !current.rest ? current : null;
			const after = noteAtCursor
				? (store.currentVoiceEvents[store.cursor.eventIndex + 1] ?? null)
				: null;
			const nextNote = after && !after.rest ? after : null;

			list.push(
				{
					id: "tie",
					title: store.hasTie ? "Untie this note" : "Tie this note to the next",
					hint: store.hasTie
						? "The note is already held into the next one"
						: "Holds the same pitch across the next note",
					section: "Expression",
					keywords: "tie hold sustain join connect",
					disabled: !noteAtCursor || (!store.hasTie && !nextNote),
					run: () => store.toggleTie(),
				},
				{
					id: "slur-next",
					title: "Add a slur to the next note",
					hint: "A curved line over the phrase, not a held note",
					section: "Expression",
					keywords: "slur phrase legato curve connect",
					disabled: !noteAtCursor || !nextNote,
					run: () => {
						store.slurToNext();
						ui.announce("Slur added.");
					},
				},
				{
					id: "slur-clear",
					title: "Clear the slur on this note",
					hint: "Removes either end of the slur written here",
					section: "Expression",
					keywords: "slur phrase legato curve remove",
					disabled: !store.hasSlur,
					run: () => {
						store.clearSlur();
						ui.announce("Slur cleared.");
					},
				},
			);
			for (const dynamic of DYNAMICS) {
				list.push({
					id: `dynamic-${dynamic}`,
					title: `Mark this note ${dynamic}`,
					hint:
						store.currentDynamic === dynamic
							? "Currently written on this note"
							: "Sets the written dynamic and its playback level",
					section: "Expression",
					keywords: "dynamics loud soft velocity volume",
					disabled: !noteAtCursor || store.currentDynamic === dynamic,
					run: () => store.setDynamic(dynamic),
				});
			}
			list.push({
				id: "dynamic-clear",
				title: "Clear the dynamic on this note",
				section: "Expression",
				keywords: "dynamics loud soft velocity volume remove",
				disabled: !noteAtCursor || store.currentDynamic === null,
				run: () => store.setDynamic(null),
			});
			for (const articulation of ARTICULATION_NAMES) {
				const present = store.currentArticulations.includes(articulation.value);
				list.push({
					id: `articulation-${articulation.value}`,
					title: present
						? `Remove ${articulation.label.toLowerCase()} from this note`
						: `Add ${articulation.label.toLowerCase()} to this note`,
					section: "Expression",
					keywords: "articulation attack bowing staccato accent tenuto marcato",
					disabled: !noteAtCursor,
					run: () => store.toggleArticulation(articulation.value),
				});
			}
			list.push(
				{
					id: "chord-symbol",
					title: store.currentChord
						? "Change the chord symbol"
						: "Write a chord symbol",
					hint: store.currentChord
						? `Currently ${store.currentChord}`
						: "Stored at concert pitch; the chart transposes it",
					section: "Expression",
					keywords: "chord harmony symbol chart lead sheet changes",
					disabled: !store.currentEvent,
					run: () => {
						const answer = prompt(
							"Chord symbol (for example Cmaj7 or D/F♯)",
							store.currentChord ?? "",
						);
						if (answer !== null) store.setChord(answer);
					},
				},
				{
					id: "chord-detect",
					title: "Name the chord from these notes",
					hint: "Writes the symbol the selected notes spell",
					section: "Expression",
					keywords: "chord detect name harmony symbol lead sheet",
					disabled: !noteAtCursor || (current?.notes.length ?? 0) < 2,
					run: () => store.detectChord(),
				},
			);
		}

		// ---- Move ----
		list.push(
			{
				id: "cursor-left",
				title: "Select the previous note",
				section: "Move",
				keys: ["←"],
				run: () => store.moveCursor(-1),
			},
			{
				id: "cursor-right",
				title: "Select the next note",
				section: "Move",
				keys: ["→"],
				run: () => store.moveCursor(1),
			},
			{
				id: "bar-back",
				title: "Jump to the previous bar",
				section: "Move",
				keys: ["Page ↑"],
				keywords: "measure",
				run: () => jumpBar(-1),
			},
			{
				id: "bar-forward",
				title: "Jump to the next bar",
				section: "Move",
				keys: ["Page ↓"],
				keywords: "measure",
				run: () => jumpBar(1),
			},
			{
				id: "go-start",
				title: "Jump to the start of the part",
				section: "Move",
				keys: ["Home"],
				run: () => store.setCursor(store.cursor.partIndex, 0),
			},
			{
				id: "go-end",
				title: "Jump to the end of the part",
				section: "Move",
				keys: ["End"],
				run: () =>
					store.setCursor(
						store.cursor.partIndex,
						store.currentVoiceEvents.length,
					),
			},
			{
				id: "part-prev",
				title: "Select the part above",
				section: "Move",
				keys: ["["],
				primary: store.score.parts.length > 1,
				disabled: store.score.parts.length < 2,
				keywords: "instrument staff switch",
				run: () => stepPart(-1),
			},
			{
				id: "part-next",
				title: "Select the part below",
				section: "Move",
				keys: ["]"],
				primary: store.score.parts.length > 1,
				disabled: store.score.parts.length < 2,
				keywords: "instrument staff switch",
				run: () => stepPart(1),
			},
		);
		// Between the hands of a grand staff. Absent on one-staff parts, where
		// the keys do nothing rather than pretending there is a lower one.
		if ((part?.staves.length ?? 0) > 1) {
			const lastStaff = (part?.staves.length ?? 1) - 1;
			list.push(
				{
					id: "staff-upper",
					title: "Select the upper staff",
					hint: "Write on the top hand",
					section: "Move",
					keys: ["Alt", "Shift", "↑"],
					disabled: store.cursor.staffIndex === 0,
					keywords: "staff hand grand piano upper treble left right",
					run: () => store.setStaff(0),
				},
				{
					id: "staff-lower",
					title: "Select the lower staff",
					hint: "Write on the bottom hand",
					section: "Move",
					keys: ["Alt", "Shift", "↓"],
					disabled: store.cursor.staffIndex === lastStaff,
					keywords: "staff hand grand piano lower bass left right",
					run: () => store.setStaff(lastStaff),
				},
			);
		}

		// ---- Voices ----
		// Independent voices on one staff: the cursor decides which timeline a
		// keystroke lands on, so switching is a Move rather than a Write.
		const voiceCount = store.currentVoiceCount;
		for (let i = 0; i < 4; i++) {
			list.push({
				id: `voice-${i + 1}`,
				title: `Select voice ${i + 1}`,
				hint:
					store.cursor.voiceIndex === i
						? "Currently writing on this voice"
						: i > 0 && i >= voiceCount
							? "Add the voice first"
							: undefined,
				section: "Move",
				keys: ["Alt", String(i + 1)],
				disabled: i >= voiceCount,
				keywords: "voice layer staff polyphony independent switch",
				run: () => store.setVoice(i),
			});
		}
		list.push(
			{
				id: "add-voice",
				title: "Add a voice to this staff",
				hint:
					voiceCount >= 4
						? "A staff carries at most four voices"
						: "A second independent line on the same staff",
				section: "Move",
				disabled: voiceCount >= 4,
				keywords: "voice layer staff polyphony independent add second",
				run: () => store.addVoice(),
			},
			{
				id: "remove-voice",
				title: "Remove the selected voice",
				hint:
					store.cursor.voiceIndex === 0
						? "Voice 1 is the staff itself and stays"
						: store.currentVoiceEvents.length > 0
							? "Empty the voice before removing it"
							: "The empty voice is taken off the staff",
				section: "Move",
				disabled:
					store.cursor.voiceIndex === 0 || store.currentVoiceEvents.length > 0,
				keywords: "voice layer staff polyphony independent remove delete",
				run: () => store.removeVoice(),
			},
		);

		// ---- Bars ----
		// Bars are implicit: inserting one writes rests, and a split pushes the
		// cursor event behind a barline by adding silence before it. The titles
		// say what happens to the notes rather than promising a movable line.
		const mark = store.markAtCurrentMeasure();
		const repeatEnd = mark?.repeatEnd;
		const nextBusy = store.nextBarHasMusic;
		const hasNext = store.hasNextBar;
		const joinHint = !hasNext
			? "There is no bar after this one"
			: nextBusy
				? "The next bar has music; only an empty bar can be joined"
				: "Removes the empty bar after this one";
		const repeatEndHint =
			repeatEnd === undefined
				? "The section plays twice by default"
				: repeatEnd >= 4
					? "The next press removes the repeat end"
					: `Currently ${repeatEnd} passes; the next press makes it ${repeatEnd + 1}`;
		const repeatHint = mark?.repeatStart
			? "Takes the forward repeat barline off this bar"
			: "Repeats from this bar to the next repeat end";
		list.push(
			{
				id: "bar-insert-before",
				title: "Insert an empty bar before this one",
				hint: "A full bar of rests in every part",
				section: "Bars",
				keywords: "measure insert add before bar",
				run: () => store.insertBar("before"),
			},
			{
				id: "bar-insert-after",
				title: "Insert an empty bar after this one",
				hint: "A full bar of rests in every part",
				section: "Bars",
				keywords: "measure insert add after bar",
				run: () => store.insertBar("after"),
			},
			{
				id: "bar-delete",
				title: "Delete this bar",
				hint: "Removes its notes from every part",
				section: "Bars",
				keywords: "measure remove erase delete bar",
				run: () => store.deleteCurrentBar(),
			},
			{
				id: "bar-split",
				title: "Split the bar at the cursor",
				hint: atBarStart()
					? "The cursor is already at a bar start"
					: "Fills the space before the cursor with rests",
				section: "Bars",
				keywords: "measure rebar split barline",
				run: () => store.splitBarAtCursor(),
			},
			{
				id: "bar-join",
				title: "Join the next bar into this one",
				hint: joinHint,
				section: "Bars",
				disabled: !hasNext || nextBusy,
				keywords: "measure join merge combine bar",
				run: () => store.joinNextBar(),
			},
			{
				id: "repeat-start",
				title: mark?.repeatStart
					? "Remove the repeat start"
					: "Start a repeat here",
				hint: repeatHint,
				section: "Bars",
				keywords: "repeat forward barline section",
				run: () => store.toggleMeasureFlag("repeatStart"),
			},
			{
				id: "repeat-end",
				title:
					repeatEnd === undefined
						? "End the repeat at this bar"
						: repeatEnd >= 4
							? "Remove the repeat end"
							: "Cycle the repeat count",
				hint: repeatEndHint,
				section: "Bars",
				keywords: "repeat backward barline passes times",
				run: () => store.cycleRepeatEnd(),
			},
		);
		for (const [index, ordinal] of ["first", "second"].entries()) {
			const number = index + 1;
			const active = mark?.endingStart === number && mark.endingStop === true;
			list.push({
				id: `ending-${number}`,
				title: active
					? `Remove the ${ordinal} ending`
					: `Add the ${ordinal} ending here`,
				hint: active
					? "Takes the bracket off this bar"
					: "A one-bar ending; close it with a repeat end",
				section: "Bars",
				keywords: "ending repeat volta first second",
				run: () => store.toggleEnding(number),
			});
		}
		const flagCommands: {
			flag: MeasureFlag;
			name: string;
			keywords: string;
		}[] = [
			{ flag: "segno", name: "segno", keywords: "segno jump sign" },
			{ flag: "coda", name: "coda", keywords: "coda jump sign" },
			{ flag: "toCoda", name: "To Coda", keywords: "to coda jump" },
			{ flag: "fine", name: "Fine", keywords: "fine end stop" },
			{ flag: "dcAlFine", name: "D.C. al Fine", keywords: "da capo dc fine" },
			{ flag: "dsAlCoda", name: "D.S. al Coda", keywords: "dal segno ds coda" },
		];
		for (const command of flagCommands) {
			const active = mark?.[command.flag] === true;
			list.push({
				id: `form-${command.flag}`,
				title: active
					? `Remove the ${command.name}`
					: `Add the ${command.name} at this bar`,
				hint: active
					? "It is already marked on this bar"
					: "A jump sign above the staff",
				section: "Bars",
				keywords: `form ${command.keywords}`,
				run: () => store.toggleMeasureFlag(command.flag),
			});
		}
		list.push(
			{
				id: "bar-rehearsal",
				title: "Add a rehearsal mark here",
				hint: mark?.rehearsal
					? `Currently "${mark.rehearsal}"`
					: "A boxed letter or figure above the bar",
				section: "Bars",
				keywords: "rehearsal letter figure box marker",
				run: () => {
					const current = mark?.rehearsal ?? nextRehearsalLetter();
					const answer = prompt("Rehearsal mark:", current);
					if (answer === null) return;
					store.setRehearsal(answer);
					ui.announce(
						answer.trim()
							? "Rehearsal mark written."
							: "Rehearsal mark cleared.",
					);
				},
			},
			{
				id: "bar-section",
				title: "Add a section label here",
				hint: mark?.section
					? `Currently "${mark.section}"`
					: "Names the passage above the bar",
				section: "Bars",
				keywords: "section label form text passage",
				run: () => {
					const answer = prompt("Section label:", mark?.section ?? "");
					if (answer === null) return;
					store.setSection(answer);
					ui.announce(
						answer.trim() ? "Section label written." : "Section label cleared.",
					);
				},
			},
			{
				id: "bar-text",
				title: "Add text at this bar",
				hint: mark?.text
					? `Currently "${mark.text}"`
					: "Free text above the staff",
				section: "Bars",
				keywords: "text words annotation note bar",
				run: () => {
					const answer = prompt("Text at this bar:", mark?.text ?? "");
					if (answer === null) return;
					store.setMeasureText(answer);
					ui.announce(answer.trim() ? "Text written." : "Text cleared.");
				},
			},
			{
				id: "bar-tempo",
				title: "Set the tempo at this bar",
				hint:
					mark?.tempo !== undefined
						? `Currently ${mark.tempo} BPM at this bar`
						: "Blank or 0 clears the change",
				section: "Bars",
				keywords: "tempo bpm metronome change speed bar",
				run: () => {
					const current = String(mark?.tempo ?? store.score.tempo);
					const answer = prompt(
						"Tempo at this bar in BPM (0 or blank clears):",
						current,
					);
					if (answer === null) return;
					const text = answer.trim();
					if (!text || Number(text) === 0) {
						store.setMeasureTempo(null);
						ui.announce("Bar tempo cleared.");
						return;
					}
					const value = Number(text);
					if (!Number.isFinite(value)) {
						ui.announce("Not a tempo; the bar tempo was left as it was.");
						return;
					}
					store.setMeasureTempo(value);
					ui.announce("Bar tempo written.");
				},
			},
		);

		// ---- Parts ----
		for (const instr of INSTRUMENTS) {
			list.push({
				id: `add-${instr.id}`,
				title: `Add ${instr.name}`,
				hint: "New empty part at the bottom of the score",
				section: "Parts",
				keywords: "instrument staff new part",
				run: () => {
					store.addPart(instr.id);
					ui.announce(`${instr.name} added.`);
				},
			});
		}
		list.push(
			{
				id: "rename-part",
				title: "Rename the selected part",
				hint: part ? `Currently "${part.name}"` : undefined,
				section: "Parts",
				disabled: !part,
				keywords: "name title label instrument part",
				run: () => {
					const current = store.currentPart;
					if (!current) return;
					const name = prompt(`Rename "${current.name}":`, current.name);
					if (name === null) return;
					const trimmed = name.trim();
					if (!trimmed) {
						ui.announce("A part needs a name.");
						return;
					}
					store.renamePart(store.cursor.partIndex, trimmed);
					ui.announce(`${current.name} renamed.`);
				},
			},
			{
				id: "move-part-up",
				title: "Move the selected part up",
				hint: "Earlier in the score",
				section: "Parts",
				keys: ["Alt", "↑"],
				disabled: !part || store.cursor.partIndex === 0,
				keywords: "reorder raise earlier instrument staff",
				run: () => {
					const current = store.currentPart;
					if (!current) return;
					store.movePart(store.cursor.partIndex, store.cursor.partIndex - 1);
					ui.announce(`${current.name} moved up.`);
				},
			},
			{
				id: "move-part-down",
				title: "Move the selected part down",
				hint: "Later in the score",
				section: "Parts",
				keys: ["Alt", "↓"],
				disabled:
					!part || store.cursor.partIndex === store.score.parts.length - 1,
				keywords: "reorder lower later instrument staff",
				run: () => {
					const current = store.currentPart;
					if (!current) return;
					store.movePart(store.cursor.partIndex, store.cursor.partIndex + 1);
					ui.announce(`${current.name} moved down.`);
				},
			},
			{
				id: "duplicate-part",
				title: "Duplicate the selected part",
				hint: "Copies its notes into a new part below it",
				section: "Parts",
				disabled: !part,
				keywords: "copy clone double instrument staff",
				run: () => {
					const index = store.cursor.partIndex;
					store.duplicatePart(index);
					ui.announce(`${store.currentPart?.name ?? "Part"} added.`);
				},
			},
			{
				id: "double-part-up",
				title: "Double the part an octave up",
				hint: "A new part with the same music, sounding an octave higher",
				section: "Parts",
				disabled: !part || onDrums,
				keywords: "double octave parallel harmony layer duplicate",
				run: () => {
					store.doublePart(store.cursor.partIndex, 1);
					ui.announce(`${store.currentPart?.name ?? "Double"} added.`);
				},
			},
			{
				id: "double-part-down",
				title: "Double the part an octave down",
				hint: "A new part with the same music, sounding an octave lower",
				section: "Parts",
				disabled: !part || onDrums,
				keywords: "double octave parallel harmony layer duplicate",
				run: () => {
					store.doublePart(store.cursor.partIndex, -1);
					ui.announce(`${store.currentPart?.name ?? "Double"} added.`);
				},
			},
			{
				id: "remove-part",
				title: part ? `Remove ${part.name}` : "Remove the selected part",
				section: "Parts",
				disabled: store.score.parts.length < 2,
				keywords: "delete instrument staff",
				run: () => actions.removePart(store.cursor.partIndex),
			},
		);
		if (fretboard) {
			const capo = part?.capo ?? 0;
			list.push(
				{
					id: "capo-up",
					title: "Move the capo up a fret",
					hint: capo === 0 ? "Currently no capo" : `Currently fret ${capo}`,
					section: "Parts",
					disabled: capo >= 12,
					keywords: "capo fret clamp transposition fretted guitar bass",
					run: () =>
						store.setPartCapo(
							store.cursor.partIndex,
							(store.currentPart?.capo ?? 0) + 1,
						),
				},
				{
					id: "capo-down",
					title: "Move the capo down a fret",
					hint: capo === 0 ? "Currently no capo" : `Currently fret ${capo}`,
					section: "Parts",
					disabled: capo <= 0,
					keywords: "capo fret clamp transposition fretted guitar bass",
					run: () =>
						store.setPartCapo(
							store.cursor.partIndex,
							(store.currentPart?.capo ?? 0) - 1,
						),
				},
				{
					id: "tuning-reset",
					title: "Reset the tuning to factory",
					hint: "Back to the instrument's own open strings",
					section: "Parts",
					disabled: !part?.tuning,
					keywords: "tuning open strings factory standard reset fretted",
					run: () => store.setPartTuning(store.cursor.partIndex, null),
				},
				{
					id: "tuning-set",
					title: "Set the tuning…",
					hint: "String 1 first, e.g. E4 B3 G3 D3 A2 E2",
					section: "Parts",
					keywords: "tuning open strings alternate drop d dadgad fretboard",
					run: () => {
						const strings = store.currentPart
							? tuningFor(store.currentPart)
							: null;
						if (!strings) return;
						const answer = prompt(
							"Open strings, string 1 first:",
							strings.map(midiToName).join(" "),
						);
						if (answer === null) return;
						const names = answer.split(/[\s,]+/).filter(Boolean);
						const next: number[] = [];
						for (const name of names) {
							const midi = midiFromName(name);
							if (midi === null) {
								ui.announce(
									"Tuning not changed — use note names like E4 or B3.",
								);
								return;
							}
							next.push(midi);
						}
						if (next.length < 1 || next.length > 12) {
							ui.announce(
								"Tuning not changed — a fretboard has 1 to 12 strings.",
							);
							return;
						}
						store.setPartTuning(store.cursor.partIndex, next);
						ui.announce(`Tuning set to ${next.map(midiToName).join(" ")}.`);
					},
				},
			);
		}

		// ---- Score ----
		for (const ts of TIME_SIGS) {
			list.push({
				id: `time-${ts.label}`,
				title: `Set the time signature to ${ts.label}`,
				section: "Score",
				keywords: "meter bar length beats",
				run: () => store.setTimeSig(ts.beats, ts.beatValue),
			});
		}
		for (const k of KEY_SIGNATURES) {
			list.push({
				id: `key-${k.fifths}`,
				title: `Set the key to ${k.name}`,
				section: "Score",
				keywords: "key signature sharps flats",
				run: () => store.setKeyFifths(k.fifths),
			});
		}
		// Written pitch is the page a player is handed; concert pitch is what
		// the conductor hears. Both read the same sounding notes.
		list.push({
			id: "concert-pitch",
			title: settings.concertPitch
				? "Show written pitch"
				: "Show concert pitch",
			hint: settings.concertPitch
				? "Draw each part the way its player reads it"
				: "Draw every part at sounding pitch",
			section: "Score",
			keywords:
				"concert written transposed sounding transposition pitch view clarinet horn sax",
			run: () => settings.toggleConcertPitch(),
		});
		// Page setup for print and PDF. Margins and systems per page are
		// steppers in the rail; these are the choices worth finding by name.
		for (const page of [
			{ size: "a4" as const, label: "A4" },
			{ size: "letter" as const, label: "Letter" },
		]) {
			list.push({
				id: `page-size-${page.size}`,
				title: `Print on ${page.label} paper`,
				hint:
					store.layout.pageSize === page.size
						? "Currently selected"
						: "Sets the printed page size",
				section: "Score",
				keywords: "page paper size print pdf a4 letter",
				run: () => store.setLayout({ pageSize: page.size }),
			});
		}
		list.push(
			{
				id: "page-portrait",
				title: "Print in portrait",
				hint: store.layout.landscape
					? "Switches the page upright"
					: "Currently portrait",
				section: "Score",
				keywords: "page orientation portrait upright print pdf",
				run: () => store.setLayout({ landscape: false }),
			},
			{
				id: "page-landscape",
				title: "Print in landscape",
				hint: store.layout.landscape
					? "Currently landscape"
					: "Turns the page on its side",
				section: "Score",
				keywords: "page orientation landscape sideways print pdf",
				run: () => store.setLayout({ landscape: true }),
			},
			{
				id: "page-title-block",
				title: store.layout.titleBlock
					? "Hide the title block"
					: "Show the title block",
				hint: "Title and composer at the top of page 1",
				section: "Score",
				keywords: "page title composer heading print pdf",
				run: () => store.setLayout({ titleBlock: !store.layout.titleBlock }),
			},
			{
				id: "page-numbers",
				title: store.layout.pageNumbers
					? "Hide page numbers"
					: "Show page numbers",
				hint: "Page number at the foot of each page",
				section: "Score",
				keywords: "page number footer print pdf",
				run: () => store.setLayout({ pageNumbers: !store.layout.pageNumbers }),
			},
		);
		for (const example of EXAMPLES) {
			list.push({
				id: `example-${example.id}`,
				title: `Load the example "${example.name}"`,
				hint: "Replaces the current score",
				section: "Score",
				keywords: "example demo sample template",
				run: () => actions.loadExample(example.id),
			});
		}

		// ---- File ----
		list.push(
			{
				id: "new",
				title: "Start a new score",
				section: "File",
				primary: true,
				keywords: "blank empty reset",
				run: actions.newScore,
			},
			{
				id: "templates",
				title: "Start from a template",
				hint: "A grand staff, a groove, a lead sheet, a quartet or a band sketch",
				section: "File",
				primary: true,
				keywords:
					"template starter example quartet band lead sheet groove blank",
				run: () => ui.openOverlay("templates"),
			},
			{
				id: "save",
				title: "Save now",
				hint: "Saved automatically on this device",
				section: "File",
				keys: [MOD, "S"],
				primary: true,
				keywords: "save local device autosave keep",
				run: () => void actions.saveNow(),
			},
			{
				// Cloud saving is optional, so the command stays visible and says
				// exactly what is missing rather than disappearing or doing nothing.
				id: "save-cloud",
				title: "Save to your account",
				hint: !isCloudConfigured
					? "Cloud sync is not configured in this build"
					: !auth.user
						? "Sign in from Scores → Account first"
						: "Copies this score to your account; local autosave still runs",
				section: "File",
				disabled: !isCloudConfigured || !auth.user || store.saving,
				keywords: "cloud account sync upload backup supabase",
				run: () => void store.saveToCloud(),
			},
			{
				id: "library",
				title: "Open a saved score",
				hint: "Scores kept on this device, and in the cloud when set up",
				section: "File",
				primary: true,
				keywords: "library my scores local device autosave recent cloud list",
				run: actions.openLibrary,
			},
			{
				id: "backup-library",
				title: "Back up the local library",
				hint: "Every score on this device in one restorable JSON file",
				section: "File",
				keywords: "backup export all library device download archive restore",
				run: () => void actions.backupLibrary(),
			},
			{
				id: "restore-library",
				title: "Restore a local backup",
				hint: "Adds the backup's scores; ones already here are skipped",
				section: "File",
				keywords: "restore import backup library device json archive",
				run: actions.restoreLibrary,
			},
			{
				id: "export",
				title: "Export MusicXML",
				hint: "Opens in Sibelius, Dorico, MuseScore",
				section: "File",
				primary: true,
				keywords: "download xml save file",
				run: actions.exportXml,
			},
			{
				id: "import",
				title: "Import MusicXML",
				section: "File",
				primary: true,
				keywords: "upload open xml file mxl compressed zip",
				run: actions.importXml,
			},
			{
				id: "export-webscore",
				title: "Export .webscore file",
				hint: "The whole score, kits and all — opens here again later",
				section: "File",
				primary: true,
				keywords: "download json native save file backup webscore",
				run: actions.exportWebscoreFile,
			},
			{
				id: "import-webscore",
				title: "Import .webscore file",
				hint: "Restores a score exactly as it was saved here",
				section: "File",
				primary: true,
				keywords: "upload open json native webscore draft backup",
				run: actions.importWebscoreFile,
			},
			{
				id: "export-midi",
				title: "Export a MIDI file",
				hint: "Opens in Logic, Ableton, Reaper, or a hardware sequencer",
				section: "File",
				primary: true,
				keywords: "download midi mid smf save file daw sequencer",
				run: actions.exportMidiFile,
			},
			{
				id: "import-midi",
				title: "Import a MIDI file",
				hint: "Quantized onto the staff the way a played-in take is",
				section: "File",
				primary: true,
				keywords: "upload open midi mid smf file daw sequencer",
				run: actions.importMidiFile,
			},
			{
				id: "export-svg",
				title: "Export an SVG image",
				hint: "Scalable notation for a page, slide, or another app",
				section: "File",
				primary: true,
				keywords: "download picture graphic vector image svg",
				run: actions.exportSvgFile,
			},
			{
				id: "export-png",
				title: "Export a PNG image",
				hint: "A high-resolution picture of the score",
				section: "File",
				primary: true,
				keywords: "download picture graphic raster image bitmap png",
				run: () => void actions.exportPngFile(),
			},
			{
				id: "export-wav",
				title: "Export a WAV file",
				hint: "Offline audio, as one mix or one file per part",
				section: "File",
				primary: true,
				keywords: "audio wav render mix stems sound recording",
				run: () => ui.openOverlay("wav"),
			},
			{
				id: "print",
				title: "Print or save as PDF",
				hint: "Lays the score onto pages; choose 'Save as PDF'",
				section: "File",
				keys: [MOD, "P"],
				primary: true,
				keywords: "pdf paper sheet print dialog",
				run: actions.downloadPdf,
			},
			{
				id: "chart",
				title: "Open the chord chart",
				hint: "Lead sheet or chord chart, in the part's written key",
				section: "File",
				primary: true,
				keywords: "chart chords lead sheet harmony changes lyrics view",
				run: () => ui.openOverlay("chart"),
			},
		);

		// ---- AI ----
		list.push(
			{
				id: "compose",
				title: "Write a score with AI",
				hint: "Describe the music; uses your own API key",
				section: "AI",
				primary: true,
				keywords: "claude generate compose prompt",
				run: () => ui.openOverlay("compose"),
			},
			{
				id: "assist",
				title: "Edit the selection with AI",
				hint: store.hasSelection
					? store.selectionLabel
					: "Select a passage first; the whole file is never sent",
				section: "AI",
				keys: [MOD, "Shift", "A"],
				primary: true,
				keywords:
					"claude reharmonize simplify countermelody continue fix transcription groove lyrics voicing selection",
				disabled: !store.hasSelection,
				run: () => ui.openOverlay("assist"),
			},
			{
				id: "transcribe",
				title: "Transcribe a recording",
				hint: "Audio is analysed in this browser and never uploaded",
				section: "AI",
				primary: true,
				keywords: "audio mp3 wav import listen notate",
				run: () => ui.openOverlay("audio"),
			},
		);

		// ---- View ----
		list.push(
			{
				id: "zoom-in",
				title: "Zoom the score in",
				hint: `Currently ${Math.round(settings.scoreZoom * 100)}% — up to 200%`,
				section: "View",
				keys: [MOD, "+"],
				keywords: "zoom in bigger larger enlarge scale view notation",
				run: () => settings.nudgeScoreZoom(0.1),
			},
			{
				id: "zoom-out",
				title: "Zoom the score out",
				hint: `Currently ${Math.round(settings.scoreZoom * 100)}% — down to 50%`,
				section: "View",
				keys: [MOD, "-"],
				keywords: "zoom out smaller reduce scale view notation",
				run: () => settings.nudgeScoreZoom(-0.1),
			},
			{
				id: "zoom-reset",
				title: "Reset the score zoom",
				hint: "Back to 100%",
				section: "View",
				keys: [MOD, "0"],
				keywords: "zoom reset actual size 100 view notation",
				run: () => settings.resetScoreZoom(),
			},
			{
				id: "two-page",
				title: settings.scorePages ? "Show one page" : "Show two pages",
				hint:
					typeof window !== "undefined" &&
					window.innerWidth >= SCORE_PAGES_MIN_VIEWPORT
						? "A page spread on this wide window"
						: `Needs a window at least ${SCORE_PAGES_MIN_VIEWPORT} px wide`,
				section: "View",
				disabled:
					typeof window !== "undefined" &&
					window.innerWidth < SCORE_PAGES_MIN_VIEWPORT,
				keywords: "pages page spread two book layout wide screen",
				run: () => settings.toggleScorePages(),
			},
		);

		// ---- Settings ----
		list.push({
			id: "settings",
			title: "Open settings",
			hint: "Default instrument, rail width, API key",
			section: "Settings",
			keys: [MOD, ","],
			primary: true,
			keywords:
				"preferences options configure default instrument rail width sidebar key",
			run: () => ui.openOverlay("settings"),
		});
		list.push({
			id: "diagnostics",
			title: "Open privacy and diagnostics",
			hint: "Opt-in usage events, the local error log and an export",
			section: "Settings",
			keywords: "privacy telemetry analytics errors log diagnostics opt in",
			run: () => ui.openOverlay("diagnostics"),
		});
		list.push({
			id: "theme",
			title: "Switch theme",
			hint: `Currently ${themeLabel(theme.preference)} — follows this device, or Light or Dark`,
			section: "Settings",
			primary: true,
			keywords: "theme dark light appearance contrast system night mode",
			run: () => theme.cyclePreference(),
		});

		// ---- Help ----
		list.push(
			{
				id: "help",
				title: "Open help",
				hint: "Search short answers, the tour and the sample project",
				section: "Help",
				primary: true,
				keywords: "help docs guide search support manual",
				run: () => ui.openOverlay("help"),
			},
			{
				id: "tour",
				title: "Take the 60-second tour",
				hint: "Highlights the page, rail, transport and command palette",
				section: "Help",
				keywords: "tour onboarding introduce learn start welcome",
				run: () => ui.openOverlay("tour"),
			},
			{
				id: "sample",
				title: "Open the sample project",
				hint: "A full band score to explore without writing anything",
				section: "Help",
				keywords: "sample example demo project band explore",
				run: () => actions.loadExample("beggin-style"),
			},
			{
				id: "read-score-text",
				title: "Read the score as text",
				hint: "A plain list of parts, bars, notes and words for a screen reader",
				section: "Help",
				keywords: "accessibility screen reader text transcript notes list",
				run: () => ui.openOverlay("score-text"),
			},
			{
				id: "report-issue",
				title: "Report a problem",
				hint: "Opens a GitHub issue with the browser and steps to fill in",
				section: "Help",
				keywords: "bug issue feedback github support broken wrong",
				run: () =>
					window.open(
						"https://github.com/Prastavna/webscore/issues/new?template=bug_report.yml",
						"_blank",
						"noopener,noreferrer",
					),
			},
			{
				id: "keymap",
				title: ui.keyMapOpen
					? "Hide the keyboard map"
					: "Show the keyboard map",
				hint: "Every key, labelled for the selected part",
				section: "Help",
				keys: ["?"],
				primary: true,
				keywords: "help shortcuts keys legend",
				run: () => ui.toggleKeyMap(),
			},
		);

		return list;
	});
}
