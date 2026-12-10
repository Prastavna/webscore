<script setup lang="ts">
import {
	nextTick,
	onBeforeUnmount,
	onErrorCaptured,
	onMounted,
	watch,
} from "vue";
import { Toaster } from "vue-sonner";

import CrashScreen from "@/components/CrashScreen.vue";
import { useAutosave } from "@/composables/useAutosave";
import { useEditorKeys } from "@/composables/useEditorKeys";
import { player } from "@/core/playback";
import { fatalError, reportFatal } from "@/lib/fatal";
import { useAuthStore } from "@/stores/auth";
import { useDiagnosticsStore } from "@/stores/diagnostics";
import { useLibraryStore } from "@/stores/library";
import { useMidiStore } from "@/stores/midi";
import { useScoreStore } from "@/stores/score";
import { useSettingsStore } from "@/stores/settings";
import { useThemeStore } from "@/stores/theme";
import { useUiStore } from "@/stores/ui";

import AiComposeDialog from "./components/editor/AiComposeDialog.vue";
import AiSelectionDialog from "./components/editor/AiSelectionDialog.vue";
import AudioImportDialog from "./components/editor/AudioImportDialog.vue";
import ChartSheet from "./components/editor/ChartSheet.vue";
import CloudConflictDialog from "./components/editor/CloudConflictDialog.vue";
import CloudVersionsDialog from "./components/editor/CloudVersionsDialog.vue";
import CommandPalette from "./components/editor/CommandPalette.vue";
import ContextTip from "./components/editor/ContextTip.vue";
import DiagnosticsDialog from "./components/editor/DiagnosticsDialog.vue";
import FirstRunDialog from "./components/editor/FirstRunDialog.vue";
import FollowPlayhead from "./components/editor/FollowPlayhead.vue";
import HelpDialog from "./components/editor/HelpDialog.vue";
import KeyboardMap from "./components/editor/KeyboardMap.vue";
import Masthead from "./components/editor/Masthead.vue";
import RailHandle from "./components/editor/RailHandle.vue";
import RailToggle from "./components/editor/RailToggle.vue";
import RecoveryBanner from "./components/editor/RecoveryBanner.vue";
import ScoreCanvas from "./components/editor/ScoreCanvas.vue";
import ScoreLibrary from "./components/editor/ScoreLibrary.vue";
import ScoreTextDialog from "./components/editor/ScoreTextDialog.vue";
import SettingsDialog from "./components/editor/SettingsDialog.vue";
import SideRail from "./components/editor/SideRail.vue";
import StatusBar from "./components/editor/StatusBar.vue";
import TemplateGallery from "./components/editor/TemplateGallery.vue";
import TouchEntry from "./components/editor/TouchEntry.vue";
import TourDialog from "./components/editor/TourDialog.vue";
import WavExportDialog from "./components/editor/WavExportDialog.vue";

const authStore = useAuthStore();
const scoreStore = useScoreStore();
const midiStore = useMidiStore();
const settings = useSettingsStore();
const diagnostics = useDiagnosticsStore();
const ui = useUiStore();
const theme = useThemeStore();

// Paint the saved palette and start following the system when it is set to.
theme.initTheme();

useEditorKeys();
const autosave = useAutosave();

// A cloud row belongs to one account. Signing in as someone else must not
// leave the open score pointing at the previous account's id.
watch(
	() => authStore.user?.id ?? null,
	(id) => scoreStore.reconcileCloudOwner(id),
	{ immediate: true },
);

// A child component can fail without taking the whole mount down. Recording it
// swaps the shell for the recovery screen; returning false stops the error from
// also reaching the global handler (which would only report it a second time).
onErrorCaptured((error, _instance, info) => {
	reportFatal(error, info);
	return false;
});

/** The banner's answers; Restore is async, so keep the template expression flat. */
function restoreRecovery() {
	void autosave.restorePending();
}

/**
 * A dialog hands focus back to whatever opened it. If that was nothing in
 * particular, the score takes it, so the keyboard always lands somewhere useful.
 */
function closeOverlay() {
	ui.closeOverlay();
	void nextTick(() => {
		if (document.activeElement === document.body) ui.focusScore();
	});
}

onMounted(() => {
	void authStore.initAuth();
	void useLibraryStore().refreshLocalCount();
	diagnostics.record("app_open", {
		online: typeof navigator !== "undefined" ? navigator.onLine : true,
		cloud: authStore.cloudConfigured,
		installable: typeof window !== "undefined" && "serviceWorker" in navigator,
	});
	// Silent: this only reconnects when MIDI was already allowed for this site,
	// so nobody gets a permission prompt they did not ask for.
	void midiStore.restore();
	// Warm the AudioContext inside the first user gesture. Autoplay policy can
	// otherwise leave it suspended, and a suspended context plays as silence.
	// Left attached: unlock() is a no-op once running, and re-resumes a context
	// the browser suspended later (e.g. after an output-device change).
	window.addEventListener("pointerdown", () => player.unlock(), {
		capture: true,
	});
	window.addEventListener("keydown", () => player.unlock(), { capture: true });
	window.addEventListener("online", onOnline);
});

/** A cloud save that was waiting for a connection retries on reconnect. */
function onOnline() {
	if (scoreStore.cloudDirty) void scoreStore.retryCloudSave();
}

onBeforeUnmount(() => {
	window.removeEventListener("online", onOnline);
});
</script>

<template>
	<CrashScreen v-if="fatalError" />
	<div v-else class="flex h-full flex-col bg-plate-2">
		<Toaster position="top-center" richColors />

		<a
			href="#score"
			class="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-[60] focus:rounded focus:bg-ink focus:px-3 focus:py-1.5 focus:text-paper"
		>
			Skip to the score
		</a>

		<Masthead />
		<ContextTip />

		<RecoveryBanner
			v-if="scoreStore.pendingRecovery"
			:title="scoreStore.pendingRecovery?.title ?? ''"
			@restore="restoreRecovery()"
			@discard="autosave.discardPending()"
		/>

		<div class="flex min-h-0 flex-1 flex-col lg:flex-row">
			<RailToggle />
			<SideRail
				id="rail-panels"
				:class="settings.railCollapsed ? 'hidden lg:flex' : ''"
			/>
			<RailHandle />

			<div class="relative flex min-h-0 flex-1 flex-col">
				<main class="scrollbar-thin min-h-0 flex-1 overflow-y-auto p-4 lg:p-6">
					<div class="print-area mx-auto flex min-h-full max-w-5xl flex-col">
						<div class="hidden text-center print:block">
							<h1 class="display-title text-2xl">
								{{ scoreStore.score.title }}
							</h1>
							<p v-if="scoreStore.score.composer" class="text-sm">
								{{ scoreStore.score.composer }}
							</p>
						</div>
						<ScoreCanvas />
					</div>
				</main>

				<FollowPlayhead
					v-if="scoreStore.isPlaying && !ui.followPlayhead"
					class="absolute right-4 top-3 z-30 print:hidden"
				/>
			</div>
		</div>

		<TouchEntry v-if="settings.showTouchEntry" />

		<KeyboardMap v-if="ui.keyMapOpen" />
		<StatusBar />

		<CommandPalette v-if="ui.overlay === 'palette'" @close="closeOverlay()" />
		<ScoreLibrary v-if="ui.overlay === 'library'" @close="closeOverlay()" />
		<ChartSheet v-if="ui.overlay === 'chart'" @close="closeOverlay()" />
		<TemplateGallery
			v-if="ui.overlay === 'templates'"
			@close="closeOverlay()"
		/>
		<AudioImportDialog v-if="ui.overlay === 'audio'" @close="closeOverlay()" />
		<AiComposeDialog v-if="ui.overlay === 'compose'" @close="closeOverlay()" />
		<AiSelectionDialog v-if="ui.overlay === 'assist'" @close="closeOverlay()" />
		<WavExportDialog v-if="ui.overlay === 'wav'" @close="closeOverlay()" />
		<SettingsDialog v-if="ui.overlay === 'settings'" @close="closeOverlay()" />
		<HelpDialog v-if="ui.overlay === 'help'" @close="closeOverlay()" />
		<ScoreTextDialog
			v-if="ui.overlay === 'score-text'"
			@close="closeOverlay()"
		/>
		<DiagnosticsDialog
			v-if="ui.overlay === 'diagnostics'"
			@close="closeOverlay()"
		/>
		<CloudConflictDialog
			v-if="scoreStore.cloudConflict"
			@close="closeOverlay()"
		/>
		<CloudVersionsDialog
			v-if="ui.overlay === 'cloud-versions' && ui.versionTarget !== null"
			:score-id="ui.versionTarget.scoreId"
			:title="ui.versionTarget.title"
			:current-version="ui.versionTarget.currentVersion"
			@close="closeOverlay()"
		/>
		<TourDialog v-if="ui.overlay === 'tour'" @close="closeOverlay()" />
		<FirstRunDialog
			v-if="settings.needsInstrumentPick && !fatalError"
			@close="closeOverlay()"
		/>
	</div>
</template>
