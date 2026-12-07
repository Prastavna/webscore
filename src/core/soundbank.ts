// Sampled kits: fetching them, holding them, and sounding one note.
//
// `core/kits.ts` says what the kits are; this is what makes them audible. It is
// the only place in the app that knows samples exist at all — the player asks
// it to sound a note and is told yes or no, and everything else (a part that
// has never been played, a kit still downloading, a connection that dropped)
// comes out as "no", which the player answers with its built-in synth. A wrong
// timbre is a much smaller failure than silence.
//
// Samples come from smplr's hosts: General MIDI programs from Benjamin
// Gleitzman's pre-rendered soundfonts, drum machines from smpldsnds. Both are
// freely redistributable and both serve CORS headers, which is what makes
// fetching them from a browser possible at all.

import {
	DrumAbuse,
	DrumMachine,
	SampleLoader,
	Scheduler,
	type Smplr,
	Soundfont,
	type Storage,
} from "smplr";

import { drumByMidi } from "./instruments";
import { BUILTIN_KIT_ID, type KitDef, type Voice, getKit } from "./kits";

export type KitState = "idle" | "loading" | "ready" | "failed";

export interface KitStatus {
	state: KitState;
	/** Samples fetched so far, 0..1. Meaningful only while loading. */
	progress: number;
	/** Why it failed, for the message the rail shows. */
	error?: string;
}

const IDLE: KitStatus = { state: "idle", progress: 0 };

const SAMPLE_CACHE = "webscore-samples-v2";

/**
 * smplr's CacheStorage caches whatever `fetch` returned, including a transient
 * 404 or a captive-portal page, and then serves it forever. This adapter keeps
 * the same cache-first behaviour but stores only successful responses; the
 * previous cache name is dropped once so a poisoned entry from an older build
 * cannot pin a kit to the synth fallback.
 */
class ValidatedSampleStorage implements Storage {
	private cache: Promise<Cache>;

	constructor(name: string) {
		this.cache =
			typeof caches === "undefined"
				? Promise.reject(new Error("CacheStorage is not available."))
				: caches.open(name);
		this.cache.catch(() => undefined);
	}

	async fetch(url: string): Promise<Response> {
		const request = new Request(url);
		try {
			const hit = await (await this.cache).match(request);
			if (hit) return hit;
		} catch {
			// A missing or blocked cache is not a reason to refuse the sample.
		}
		const response = await fetch(request);
		if (response.ok) {
			try {
				await (await this.cache).put(request, response.clone());
			} catch {
				// Quota or private mode: the sample still plays this time.
			}
		}
		return response;
	}
}

if (typeof caches !== "undefined") {
	void caches.delete("webscore-samples");
}

/**
 * How long `warm` waits before starting anyway.
 *
 * Long enough for a few megabytes on a slow connection, short enough that a
 * host which has quietly stopped answering costs one pause rather than a Play
 * button that never does anything. Whatever has not arrived by then plays on
 * the built-in synth, and the download carries on for next time.
 */
const WARM_TIMEOUT_MS = 20_000;

/**
 * smplr keeps its own scheduling queue, polled on a `setInterval`, and only
 * hands an event to Web Audio once it is inside that window. That is the wrong
 * shape for this player, which already schedules its own rolling lookahead and
 * relies on notes being safe in the audio clock — a background tab throttles
 * timers to a second or more, which would drag every sampled note late.
 *
 * A lookahead longer than any session makes the queue unreachable: every note
 * is "due now" as far as smplr is concerned, so it goes straight into a
 * `BufferSource` started at an absolute time, exactly like the synth voices.
 */
const NEVER_QUEUE_MS = 24 * 60 * 60 * 1000;

interface Entry {
	status: KitStatus;
	/** Present once loading has finished; `stop()` still works while loading. */
	player?: Smplr;
	/** In flight, so a second request joins the first rather than re-fetching. */
	pending?: Promise<void>;
}

class SoundBank {
	private ctx: AudioContext | null = null;
	private destination: AudioNode | null = null;
	private loader: SampleLoader | null = null;
	private scheduler: Scheduler | null = null;
	private storage = new ValidatedSampleStorage(SAMPLE_CACHE);
	private entries = new Map<string, Entry>();
	private listeners = new Set<() => void>();
	/**
	 * Kits asked for before there was a context to decode them into.
	 *
	 * The player builds its context on the first gesture, and a kit can be
	 * chosen from the keyboard before any gesture has reached it. Dropping the
	 * request would leave the picker showing a kit that never downloads and
	 * never says why, so it is held and honoured the moment a context arrives.
	 */
	private deferred = new Set<string>();

	/**
	 * Point the bank at the context and output the player is using.
	 *
	 * Called every time the player touches its context, and cheap when nothing
	 * changed. A context really changing is not expected — the player makes one
	 * and keeps it — so anything already loaded against the old one is dropped
	 * rather than migrated, because its buffers belong to a context that is no
	 * longer sounding anything.
	 */
	attach(ctx: AudioContext, destination: AudioNode) {
		if (this.ctx === ctx) {
			this.destination = destination;
			return;
		}
		this.disposeAll();
		this.ctx = ctx;
		this.destination = destination;
		// Shared, so two kits built from the same soundfont decode each sample
		// once and every kit dispatches through the same (unreachable) queue.
		this.loader = SampleLoader(ctx, { storage: this.storage });
		this.scheduler = Scheduler(ctx, { lookaheadMs: NEVER_QUEUE_MS });

		const waiting = [...this.deferred];
		this.deferred.clear();
		for (const kitId of waiting) void this.load(kitId);
	}

	/** Told whenever any kit's status changes, so the UI can follow along. */
	onChange(fn: () => void): () => void {
		this.listeners.add(fn);
		return () => this.listeners.delete(fn);
	}

	private set(kitId: string, status: KitStatus) {
		const entry = this.entries.get(kitId);
		if (entry) entry.status = status;
		for (const listener of this.listeners) listener();
	}

	status(kitId: string): KitStatus {
		if (kitId === BUILTIN_KIT_ID) return { state: "ready", progress: 1 };
		return this.entries.get(kitId)?.status ?? IDLE;
	}

	isReady(kitId: string): boolean {
		return this.status(kitId).state === "ready";
	}

	/**
	 * Fetch a kit if it is not already here, and resolve when it is playable.
	 *
	 * Resolves rather than rejects on failure: every caller's answer to a kit
	 * that would not load is the same — carry on with the synth — and the state
	 * is on the entry for anything that wants to say so.
	 */
	async load(kitId: string): Promise<void> {
		const kit = getKit(kitId);
		if (kit.source.engine === "builtin") return;
		if (!this.ctx || !this.destination) {
			this.deferred.add(kit.id);
			return;
		}

		const existing = this.entries.get(kit.id);
		if (existing?.status.state === "ready") return;
		if (existing?.pending) return existing.pending;

		const entry: Entry = { status: { state: "loading", progress: 0 } };
		this.entries.set(kit.id, entry);
		this.set(kit.id, entry.status);

		const pending = this.build(kit)
			.then((player) => {
				entry.player = player;
				this.set(kit.id, { state: "ready", progress: 1 });
			})
			.catch((err: unknown) => {
				this.set(kit.id, {
					state: "failed",
					progress: 0,
					error: err instanceof Error ? err.message : "Could not load",
				});
			})
			.finally(() => {
				entry.pending = undefined;
			});
		entry.pending = pending;
		return pending;
	}

	private async build(kit: KitDef): Promise<Smplr> {
		const ctx = this.ctx as AudioContext;
		const shared = {
			destination: this.destination as AudioNode,
			loader: this.loader as SampleLoader,
			scheduler: this.scheduler as Scheduler,
			storage: this.storage,
			onLoadProgress: ({ loaded, total }: { loaded: number; total: number }) =>
				this.set(kit.id, {
					state: "loading",
					progress: total > 0 ? loaded / total : 0,
				}),
		};

		let player: Smplr;
		switch (kit.source.engine) {
			case "soundfont":
				player = Soundfont(ctx, {
					...shared,
					instrument: kit.source.instrument,
					kit: "FluidR3_GM",
				});
				break;
			case "drum-machine":
				player = DrumMachine(ctx, {
					...shared,
					instrument: kit.source.machine,
				});
				break;
			case "drum-abuse":
				player = DrumAbuse(ctx, {
					...shared,
					source: { kind: "machine", machine: kit.source.machine },
				});
				break;
			default:
				throw new Error(`${kit.name} has no samples to load`);
		}
		await player.ready;
		return player;
	}

	/**
	 * Get every one of these kits loaded before a take starts, giving up after
	 * `WARM_TIMEOUT_MS` on whatever has not arrived.
	 *
	 * Playback calls this so a piece does not begin on the synth and switch
	 * timbre a second in, which sounds like a fault rather than a load.
	 */
	async warm(kitIds: Iterable<string>): Promise<void> {
		const wanted = [...new Set(kitIds)].filter(
			(id) => id !== BUILTIN_KIT_ID && !this.isReady(id),
		);
		if (wanted.length === 0) return;
		await Promise.race([
			Promise.all(wanted.map((id) => this.load(id))),
			new Promise((resolve) => setTimeout(resolve, WARM_TIMEOUT_MS)),
		]);
	}

	/**
	 * Sound one note from a kit at an absolute context time.
	 *
	 * Returns false when this kit cannot play it — not sampled, not loaded yet,
	 * or a drum voice the machine has no pad for — which is the caller's cue to
	 * use the built-in synth instead.
	 */
	play(
		voice: Voice,
		midi: number,
		time: number,
		seconds: number,
		velocity: number,
	): boolean {
		const entry = this.entries.get(voice.kitId);
		if (!entry?.player || entry.status.state !== "ready") return false;
		const kit = getKit(voice.kitId);

		if (voice.kind === "drums") {
			// A drum sample is a one-shot: it rings for as long as it was recorded
			// for, and cutting it to the written length would clip every crash.
			const drum = drumByMidi(midi);
			const sample = drum && kit.drumVoices?.[drum.key];
			if (!sample) return false;
			entry.player.start({ note: sample, time, velocity });
			return true;
		}

		entry.player.start({ note: midi, time, duration: seconds, velocity });
		return true;
	}

	/** Silence every kit, including notes already scheduled ahead of the clock. */
	stopAll() {
		for (const entry of this.entries.values()) entry.player?.stop();
	}

	private disposeAll() {
		for (const entry of this.entries.values()) entry.player?.dispose();
		this.entries.clear();
	}
}

export const soundbank = new SoundBank();
