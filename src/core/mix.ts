// The mix: which parts sound, and how loud.
//
// Mute, solo and volume are a fact about how a piece is heard, not about how it
// is written. They live with the score so a file carries its balance, but every
// notation path ignores them — a muted part is still drawn, printed, exported
// to MusicXML and editable. Playback, MIDI and WAV reading this module is what
// keeps those three destinations agreeing about the same mix.

import type { Part, Score } from "./model";

/** Clamp a mixer level to the model's 0..1 range. */
export function clampVolume(value: number): number {
	if (!Number.isFinite(value)) return 1;
	return Math.min(1, Math.max(0, value));
}

/** Whether any part is soloed; solo silences every part that is not. */
export function hasSolo(score: Score): boolean {
	return score.parts.some((part) => part.solo === true && part.mute !== true);
}

/**
 * Whether a part sounds at all.
 *
 * Mute wins over solo: a part marked both is asking for silence, and honouring
 * the solo instead would make the mute button appear broken.
 */
export function partIsAudible(part: Part, score: Score): boolean {
	if (part.mute === true) return false;
	if (hasSolo(score)) return part.solo === true;
	return true;
}

/**
 * The gain a part's notes are played at.
 *
 * Mute and solo decide whether the part is heard; volume decides how loud. The
 * master level is applied once at the output, not folded into every part.
 */
export function partGain(part: Part, score: Score): number {
	if (!partIsAudible(part, score)) return 0;
	return clampVolume(part.volume ?? 1);
}

/**
 * Whether the score has an audible part.
 *
 * A score whose every part is muted is not "empty" — it has music — but it is
 * also not something playback can start. The distinction lets the transport
 * say "everything is muted" instead of "nothing to play".
 */
export function hasAudiblePart(score: Score): boolean {
	return score.parts.some((part) => partIsAudible(part, score));
}

/** A part's velocity after its mixer level, clamped to a legal MIDI value. */
export function mixVelocity(velocity: number, gain: number): number {
	return Math.max(1, Math.min(127, Math.round(velocity * clampVolume(gain))));
}
