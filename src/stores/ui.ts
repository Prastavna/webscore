// Shell state: which overlay owns the screen, whether the keyboard map is
// showing, and which keys are down right now.
//
// The overlay field is what stops editor shortcuts from firing underneath a
// dialog — without it, Space plays the score while you are reading a preview.
import { defineStore } from "pinia";

export type OverlayId =
	| "palette"
	| "library"
	| "audio"
	| "compose"
	| "settings"
	| "templates"
	| "shortcuts"
	| "chart"
	| "wav"
	| "assist"
	| "tour"
	| "help"
	| "diagnostics"
	| "score-text"
	| "cloud-versions";

interface UiState {
	overlay: OverlayId | null;
	/** The cloud score whose version history is open. */
	versionTarget: {
		scoreId: string;
		title: string;
		currentVersion: number;
	} | null;
	/** The keyboard map along the bottom edge. Toggled with `?`. */
	keyMapOpen: boolean;
	/** Whether playback scrolls the score to keep the playhead in view. */
	followPlayhead: boolean;
	/** Physical keys currently held, lower-cased, for the keyboard map. */
	pressed: string[];
	/** Last message for the polite live region. */
	announcement: string;
	/** Bumped to ask the score region to take focus back. */
	focusScoreRequest: number;
}

export const useUiStore = defineStore("ui", {
	state: (): UiState => ({
		overlay: null,
		versionTarget: null,
		keyMapOpen: false,
		followPlayhead: true,
		pressed: [],
		announcement: "",
		focusScoreRequest: 0,
	}),

	getters: {
		/** True while anything modal is on screen. */
		overlayOpen(state): boolean {
			return state.overlay !== null;
		},
	},

	actions: {
		openOverlay(id: OverlayId) {
			this.overlay = id;
		},
		openCloudVersions(target: {
			scoreId: string;
			title: string;
			currentVersion: number;
		}) {
			this.versionTarget = target;
			this.overlay = "cloud-versions";
		},
		closeOverlay() {
			this.overlay = null;
			this.versionTarget = null;
		},
		toggleOverlay(id: OverlayId) {
			this.overlay = this.overlay === id ? null : id;
		},
		toggleKeyMap() {
			this.keyMapOpen = !this.keyMapOpen;
		},

		/** Keep the score in step with the playhead while it plays. */
		resumeFollowPlayhead() {
			if (this.followPlayhead) return;
			this.followPlayhead = true;
			this.announce("Following the playhead.");
		},

		/**
		 * Stop following after a deliberate scroll. Playback continues; the
		 * reader keeps the part of the score they chose.
		 */
		pauseFollowPlayhead() {
			if (!this.followPlayhead) return;
			this.followPlayhead = false;
			this.announce("Stopped following the playhead.");
		},

		/** Hand the keyboard back to the score after a dialog or a text field. */
		focusScore() {
			this.focusScoreRequest += 1;
		},

		keyDown(key: string) {
			const k = key.toLowerCase();
			if (!this.pressed.includes(k)) this.pressed.push(k);
		},
		keyUp(key: string) {
			const k = key.toLowerCase();
			this.pressed = this.pressed.filter((p) => p !== k);
		},
		clearKeys() {
			this.pressed = [];
		},

		/**
		 * Send a sentence to the live region. Repeating the same string would be
		 * dropped by screen readers, so a hair space is appended to force it out.
		 */
		announce(message: string) {
			this.announcement =
				this.announcement === message ? `${message} ` : message;
		},
	},
});
