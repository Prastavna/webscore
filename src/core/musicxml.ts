// MusicXML export (full) and best-effort import (score-partwise).

import { drumByMidi, getInstrument } from "./instruments";
import {
	DURATION_TICKS,
	type Duration,
	type NotePitch,
	PPQ,
	type Score,
	type ScoreEvent,
	eventTicks,
	newId,
	sliceMeasures,
} from "./model";
import { findStringFret } from "./pitch";

const TYPE_NAMES: Record<Duration, string> = {
	w: "whole",
	h: "half",
	q: "quarter",
	"8": "eighth",
	"16": "16th",
	"32": "32nd",
};

const STEP_ALTER: [string, number][] = [
	["C", 0],
	["C", 1],
	["D", 0],
	["D", 1],
	["E", 0],
	["F", 0],
	["F", 1],
	["G", 0],
	["G", 1],
	["A", 0],
	["A", 1],
	["B", 0],
];

function esc(s: string): string {
	return s
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;");
}

function pitchXml(midi: number): string {
	const [step, alter] = STEP_ALTER[((midi % 12) + 12) % 12];
	const octave = Math.floor(midi / 12) - 1;
	return (
		`<pitch><step>${step}</step>` +
		(alter ? `<alter>${alter}</alter>` : "") +
		`<octave>${octave}</octave></pitch>`
	);
}

function noteXml(
	event: ScoreEvent,
	note: NotePitch | null,
	isChordNote: boolean,
	isDrums: boolean,
): string {
	const parts: string[] = ["<note>"];
	if (isChordNote) parts.push("<chord/>");
	if (event.rest || !note) {
		parts.push("<rest/>");
	} else if (isDrums) {
		const drum = note.drum ? drumByMidi(note.midi) : undefined;
		const staffKey = drum?.staffKey ?? "c/5";
		const [step, octave] = staffKey.split("/");
		parts.push(
			`<unpitched><display-step>${step.toUpperCase()}</display-step>` +
				`<display-octave>${octave}</display-octave></unpitched>`,
		);
	} else {
		parts.push(pitchXml(note.midi));
	}
	parts.push(`<duration>${eventTicks(event)}</duration>`);
	parts.push(`<type>${TYPE_NAMES[event.duration]}</type>`);
	if (event.dotted) parts.push("<dot/>");
	if (event.triplet) {
		parts.push(
			"<time-modification><actual-notes>3</actual-notes>" +
				"<normal-notes>2</normal-notes></time-modification>",
		);
	}
	if (note?.string && note.fret !== undefined) {
		parts.push(
			"<notations><technical>" +
				`<string>${note.string}</string><fret>${note.fret}</fret>` +
				"</technical></notations>",
		);
	}
	if (event.tremolo && !isChordNote && !event.rest) {
		parts.push(
			`<notations><ornaments><tremolo type="single">${event.tremolo}</tremolo></ornaments></notations>`,
		);
	}
	parts.push("</note>");
	return parts.join("");
}

/** A grace note: struck ahead of the beat, so it carries no duration. */
function graceXml(note: NotePitch, isDrums: boolean): string {
	let body: string;
	if (isDrums) {
		const drum = note.drum ? drumByMidi(note.midi) : undefined;
		const staffKey = drum?.staffKey ?? "c/5";
		const [step, octave] = staffKey.split("/");
		body =
			`<unpitched><display-step>${step.toUpperCase()}</display-step>` +
			`<display-octave>${octave}</display-octave></unpitched>`;
	} else {
		body = pitchXml(note.midi);
	}
	return `<note><grace slash="yes"/>${body}<type>eighth</type></note>`;
}

export function exportMusicXml(score: Score): string {
	const lines: string[] = [
		'<?xml version="1.0" encoding="UTF-8"?>',
		'<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">',
		'<score-partwise version="4.0">',
		`<work><work-title>${esc(score.title)}</work-title></work>`,
		"<identification>" +
			`<creator type="composer">${esc(score.composer)}</creator>` +
			"<encoding><software>WebScore</software></encoding>" +
			"</identification>",
		"<part-list>",
	];
	score.parts.forEach((part, i) => {
		lines.push(
			`<score-part id="P${i + 1}"><part-name>${esc(part.name)}</part-name></score-part>`,
		);
	});
	lines.push("</part-list>");

	score.parts.forEach((part, i) => {
		const instr = getInstrument(part.instrumentId);
		const isDrums = instr.playback === "drums";
		lines.push(`<part id="P${i + 1}">`);
		const measures = sliceMeasures(part.events, score.timeSig);
		const measureList = measures.length > 0 ? measures : [[]];
		measureList.forEach((measure, m) => {
			lines.push(`<measure number="${m + 1}">`);
			if (m === 0) {
				const clefXml =
					instr.clef === "percussion"
						? "<clef><sign>percussion</sign></clef>"
						: instr.clef === "bass"
							? "<clef><sign>F</sign><line>4</line></clef>"
							: "<clef><sign>G</sign><line>2</line></clef>";
				lines.push(
					"<attributes>" +
						`<divisions>${PPQ}</divisions>` +
						`<key><fifths>${score.keyFifths}</fifths></key>` +
						`<time><beats>${score.timeSig.beats}</beats>` +
						`<beat-type>${score.timeSig.beatValue}</beat-type></time>` +
						clefXml +
						"</attributes>",
				);
				lines.push(
					"<direction><direction-type>" +
						`<metronome><beat-unit>quarter</beat-unit><per-minute>${score.tempo}</per-minute></metronome>` +
						`</direction-type><sound tempo="${score.tempo}"/></direction>`,
				);
			}
			for (const event of measure) {
				for (const grace of event.graceNotes ?? []) {
					lines.push(graceXml(grace, isDrums));
				}
				if (event.rest || event.notes.length === 0) {
					lines.push(noteXml(event, null, false, isDrums));
				} else {
					event.notes.forEach((note, n) => {
						lines.push(noteXml(event, note, n > 0, isDrums));
					});
				}
			}
			lines.push("</measure>");
		});
		lines.push("</part>");
	});
	lines.push("</score-partwise>");
	return lines.join("\n");
}

// ---------------------------------------------------------------------------
// Import
// ---------------------------------------------------------------------------

/** Map a tick length to the closest duration + dot, triplet lengths included. */
function ticksToDuration(ticks: number): {
	duration: Duration;
	dotted: boolean;
	triplet: boolean;
} {
	let best: { duration: Duration; dotted: boolean; triplet: boolean } = {
		duration: "q",
		dotted: false,
		triplet: false,
	};
	let bestDiff = Number.POSITIVE_INFINITY;
	for (const [dur, base] of Object.entries(DURATION_TICKS) as [
		Duration,
		number,
	][]) {
		for (const dotted of [false, true]) {
			for (const triplet of [false, true]) {
				const value = base * (dotted ? 1.5 : 1) * (triplet ? 2 / 3 : 1);
				const diff = Math.abs(value - ticks);
				// Strictly closer, so on a tie the straight reading wins.
				if (diff < bestDiff) {
					bestDiff = diff;
					best = { duration: dur, dotted, triplet };
				}
			}
		}
	}
	return best;
}

const STEP_SEMITONE: Record<string, number> = {
	C: 0,
	D: 2,
	E: 4,
	F: 5,
	G: 7,
	A: 9,
	B: 11,
};

function guessInstrument(partName: string, hasUnpitched: boolean): string {
	const name = partName.toLowerCase();
	if (hasUnpitched || /drum|percussion|kit/.test(name)) return "drums";
	if (/bass/.test(name)) return "bass";
	if (/guitar/.test(name)) return "guitar";
	if (/violin|fiddle/.test(name)) return "violin";
	if (/flute|recorder|wind/.test(name)) return "flute";
	if (/piano|keys|keyboard|organ/.test(name)) return "piano";
	return "piano";
}

function text(el: Element | null | undefined, selector: string): string | null {
	const child = el?.querySelector(selector);
	return child?.textContent?.trim() ?? null;
}

export function importMusicXml(xml: string): Score {
	const doc = new DOMParser().parseFromString(xml, "application/xml");
	if (doc.querySelector("parsererror")) {
		throw new Error("Not a valid XML file.");
	}
	const root = doc.querySelector("score-partwise");
	if (!root) {
		throw new Error(
			"Only score-partwise MusicXML is supported (this looks like score-timewise or another format).",
		);
	}

	const score: Score = {
		title: text(root, "work > work-title") ?? "Imported Score",
		composer: text(root, 'identification creator[type="composer"]') ?? "",
		tempo: 120,
		timeSig: { beats: 4, beatValue: 4 },
		keyFifths: 0,
		parts: [],
	};

	const partNames = new Map<string, string>();
	for (const sp of root.querySelectorAll("part-list > score-part")) {
		partNames.set(sp.getAttribute("id") ?? "", text(sp, "part-name") ?? "Part");
	}

	root.querySelectorAll(":scope > part").forEach((partEl, partIdx) => {
		const partId = partEl.getAttribute("id") ?? `P${partIdx + 1}`;
		const name = partNames.get(partId) ?? `Part ${partIdx + 1}`;
		let divisions = PPQ;
		const events: ScoreEvent[] = [];
		let hasUnpitched = false;

		for (const measure of partEl.querySelectorAll(":scope > measure")) {
			for (const el of measure.children) {
				if (el.tagName === "attributes") {
					const div = text(el, "divisions");
					if (div) divisions = Number.parseInt(div, 10) || divisions;
					const beats = text(el, "time > beats");
					const beatType = text(el, "time > beat-type");
					if (beats && beatType && partIdx === 0) {
						score.timeSig = {
							beats: Number.parseInt(beats, 10) || 4,
							beatValue: Number.parseInt(beatType, 10) || 4,
						};
					}
					const fifths = text(el, "key > fifths");
					if (fifths && partIdx === 0) {
						score.keyFifths = Number.parseInt(fifths, 10) || 0;
					}
				} else if (el.tagName === "direction" || el.tagName === "sound") {
					const sound = el.tagName === "sound" ? el : el.querySelector("sound");
					const tempo = sound?.getAttribute("tempo");
					if (tempo) score.tempo = Math.round(Number.parseFloat(tempo));
				} else if (el.tagName === "note") {
					if (el.querySelector("grace") || el.querySelector("cue")) continue;
					const durText = text(el, "duration");
					if (!durText) continue;
					const ticks = (Number.parseInt(durText, 10) / divisions) * PPQ;
					const isChord = el.querySelector("chord") !== null;
					const isRest = el.querySelector("rest") !== null;

					let note: NotePitch | null = null;
					const pitch = el.querySelector("pitch");
					const unpitched = el.querySelector("unpitched");
					if (pitch) {
						const step = text(pitch, "step") ?? "C";
						const alter = Number.parseInt(text(pitch, "alter") ?? "0", 10);
						const octave = Number.parseInt(text(pitch, "octave") ?? "4", 10);
						const midi = (octave + 1) * 12 + STEP_SEMITONE[step] + alter;
						note = { midi };
						const str = text(el, "technical > string");
						const fret = text(el, "technical > fret");
						if (str && fret) {
							note.string = Number.parseInt(str, 10);
							note.fret = Number.parseInt(fret, 10);
						}
					} else if (unpitched) {
						hasUnpitched = true;
						// Rough drum mapping from staff position.
						const step = text(unpitched, "display-step") ?? "C";
						const octave = text(unpitched, "display-octave") ?? "5";
						const pos = `${step.toLowerCase()}/${octave}`;
						const map: Record<string, number> = {
							"f/4": 36,
							"c/5": 38,
							"g/5": 42,
							"e/5": 48,
							"d/5": 45,
							"a/4": 41,
							"a/5": 49,
							"f/5": 51,
						};
						const gm = map[pos] ?? 38;
						note = { midi: gm, drum: drumByMidi(gm)?.key ?? "snare" };
					}

					if (isChord && events.length > 0 && note) {
						events[events.length - 1].notes.push(note);
						continue;
					}
					const { duration, dotted, triplet } = ticksToDuration(ticks);
					events.push({
						id: newId(),
						duration,
						dotted,
						rest: isRest || !note,
						notes: note && !isRest ? [note] : [],
						triplet: triplet || undefined,
					});
				}
			}
		}

		const instrumentId = guessInstrument(name, hasUnpitched);
		const instr = getInstrument(instrumentId);
		// Fill in tab positions for fretted instruments when missing.
		if (instr.strings) {
			for (const e of events) {
				const used: number[] = [];
				for (const n of e.notes) {
					if (n.string === undefined) {
						const pos = findStringFret(n.midi, instr.strings, used);
						if (pos) {
							n.string = pos.string;
							n.fret = pos.fret;
						}
					}
					if (n.string !== undefined) used.push(n.string);
				}
			}
		}
		score.parts.push({ id: newId(), instrumentId, name, events });
	});

	if (score.parts.length === 0) {
		throw new Error("No parts found in the MusicXML file.");
	}
	return score;
}
