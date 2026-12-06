// A plain-text reading of the score, for a screen reader or a quick audit.
//
// The SVG is a visual engraving; a reader cannot walk it like a document. This
// module writes the same facts in the order a player reads them: part, bar,
// then each event's duration, pitches, chord, dynamic and words.

import { getDrum, getInstrument } from "./instruments";
import {
	type Part,
	type Score,
	type ScoreEvent,
	type Staff,
	sliceMeasures,
	staffVoices,
} from "./model";
import { KEY_SIGNATURES, midiToName } from "./pitch";

const DURATION_WORDS: Record<string, string> = {
	w: "whole",
	h: "half",
	q: "quarter",
	8: "eighth",
	16: "sixteenth",
	32: "thirty-second",
};

function durationWord(event: ScoreEvent): string {
	const base = DURATION_WORDS[event.duration] ?? event.duration;
	const bits = event.dotted ? ["dotted", base] : [base];
	if (event.triplet) bits.push("triplet");
	return bits.join(" ");
}

function noteWords(part: Part, event: ScoreEvent): string {
	if (event.rest || event.notes.length === 0) return "rest";
	if (getInstrument(part.instrumentId).playback === "drums") {
		return event.notes
			.map((note) => getDrum(note.drum ?? "snare").name)
			.join(" + ");
	}
	return event.notes.map((note) => midiToName(note.midi)).join(" + ");
}

function eventWords(part: Part, event: ScoreEvent): string {
	const bits = [`${noteWords(part, event)}, ${durationWord(event)}`];
	if (event.chord) bits.push(`chord ${event.chord}`);
	if (event.dynamic) bits.push(`dynamic ${event.dynamic}`);
	if (event.articulations?.length) {
		bits.push(`articulation ${event.articulations.join(", ")}`);
	}
	if (event.tieToNext) bits.push("tied to the next note");
	if (event.lyrics?.length) {
		bits.push(
			`words ${event.lyrics
				.map((lyric) => `verse ${lyric.verse}: ${lyric.text}`)
				.join("; ")}`,
		);
	}
	return bits.join("; ");
}

function staffText(
	score: Score,
	part: Part,
	staff: Staff,
	staffIndex: number,
): string {
	const lines: string[] = [];
	const voices = staffVoices(staff);
	voices.forEach((events, voiceIndex) => {
		if (events.length === 0 && voices.length > 1) return;
		const measures = sliceMeasures(events, score.timeSig, score.pickup);
		const label =
			voices.length > 1
				? `  Staff ${staffIndex + 1}, voice ${voiceIndex + 1}`
				: `  Staff ${staffIndex + 1}`;
		lines.push(label);
		measures.forEach((measure, measureIndex) => {
			const shownBar = score.pickup ? measureIndex : measureIndex + 1;
			const items = measure.map((event) => eventWords(part, event)).join(" | ");
			lines.push(`    Bar ${shownBar}: ${items || "(empty)"}`);
		});
	});
	return lines.join("\n");
}

/** The whole score as readable text. */
export function scoreAsText(score: Score): string {
	const lines: string[] = [
		score.title || "Untitled Score",
		score.composer ? `Composer: ${score.composer}` : "",
		`Tempo: ${score.tempo} BPM`,
		`Time: ${score.timeSig.beats}/${score.timeSig.beatValue}`,
		`Key: ${
			KEY_SIGNATURES.find((key) => key.fifths === score.keyFifths)?.name ??
			`${score.keyFifths} fifths`
		}`,
		"",
	];
	for (const part of score.parts) {
		lines.push(
			`${part.name} (${getInstrument(part.instrumentId).name})${part.mute ? ", muted" : ""}`,
		);
		part.staves.forEach((staff, staffIndex) => {
			lines.push(staffText(score, part, staff, staffIndex));
		});
		lines.push("");
	}
	return lines.filter((line) => line !== "").join("\n");
}
