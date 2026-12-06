<script setup lang="ts">
// The things you set once and expect to still be true tomorrow.
//
// The line that decides what belongs here: anything that travels with the file
// — key, tempo, the parts themselves — stays on the rail, because it is part
// of the music. What is left is a description of the person, and it lives in
// this browser rather than in the score.
import { computed } from "vue";

import { useScoreActions } from "@/composables/useScoreActions";
import { INSTRUMENTS } from "@/core/instruments";
import { useAuthStore } from "@/stores/auth";
import { useDiagnosticsStore } from "@/stores/diagnostics";
import {
	RAIL_DEFAULT,
	RAIL_MAX,
	RAIL_MIN,
	useSettingsStore,
} from "@/stores/settings";
import { useUiStore } from "@/stores/ui";

import GoogleSignIn from "../auth/GoogleSignIn.vue";
import DialogShell from "../ui/DialogShell.vue";
import AiKeyPanel from "./AiKeyPanel.vue";

const emit = defineEmits<{ close: [] }>();

const settings = useSettingsStore();
const authStore = useAuthStore();
const diagnostics = useDiagnosticsStore();
const ui = useUiStore();
const actions = useScoreActions();

const accountName = computed(
	() =>
		authStore.user?.user_metadata?.full_name ||
		authStore.user?.email ||
		"Signed in",
);

const handleSignOut = async () => {
	await authStore.logout();
};
</script>

<template>
	<DialogShell
		title="Settings"
		subtitle="Kept in this browser. Nothing here changes a score you have already written."
		width="max-w-lg"
		@close="emit('close')"
	>
		<div class="space-y-5">
			<section>
				<h3 class="stamp mb-1.5">Default instrument</h3>
				<select
					data-autofocus
					:value="settings.defaultInstrumentId"
					aria-label="Default instrument"
					class="field w-full"
					@change="
						settings.setDefaultInstrument(
							($event.target as HTMLSelectElement).value,
						)
					"
				>
					<option
						v-for="instr in INSTRUMENTS"
						:key="instr.id"
						:value="instr.id"
					>
						{{ instr.name }}
					</option>
				</select>
				<p class="mt-1.5 text-[11.5px] leading-snug text-ink-3">
					A new score starts as one {{ settings.defaultInstrument.name }} part,
					and the rail's Add picker opens on it. Every other instrument is still
					one click away.
				</p>
			</section>

			<section>
				<h3 class="stamp mb-1.5">Side rail</h3>
				<span class="flex items-center gap-2">
					<input
						type="range"
						:min="RAIL_MIN"
						:max="RAIL_MAX"
						step="8"
						:value="settings.railWidth"
						class="min-w-0 flex-1 accent-ink"
						aria-label="Side rail width in pixels"
						@input="
							settings.setRailWidth(
								Number(($event.target as HTMLInputElement).value),
							)
						"
						@change="settings.saveRailWidth()"
					/>
					<span
						class="numeral w-[3.6rem] shrink-0 text-right text-[11px] text-ink-3"
					>
						{{ settings.railWidth }} px
					</span>
					<button
						class="btn shrink-0"
						:disabled="settings.railWidth === RAIL_DEFAULT"
						@click="settings.resetRailWidth()"
					>
						Reset
					</button>
				</span>
				<p class="mt-1.5 text-[11.5px] leading-snug text-ink-3">
					You can also drag the line between the rail and the score, or focus it
					and use the arrow keys. On a narrow screen the rail sits across the
					top instead and takes the full width.
				</p>
			</section>

			<section>
				<h3 class="stamp mb-1.5">Cloud</h3>
				<p
					v-if="!authStore.cloudConfigured"
					class="text-[11.5px] leading-snug text-ink-3"
				>
					Cloud sync is not configured in this build. Scores are saved on this
					device.
				</p>

				<template v-else-if="authStore.user">
					<div class="flex items-center justify-between gap-2">
						<span class="min-w-0 truncate text-[12px]">
							{{ accountName }}
						</span>
						<button
							class="btn shrink-0"
							:disabled="authStore.loading"
							@click="handleSignOut"
						>
							{{ authStore.loading ? "Signing out…" : "Sign out" }}
						</button>
					</div>
					<p class="mt-1.5 text-[11.5px] leading-snug text-ink-3">
						Cloud saving is on for this account. The library lists the scores
						you have saved to it, alongside the copy kept in this browser.
					</p>
				</template>

				<template v-else>
					<p class="text-[11.5px] leading-snug text-ink-3">
						Signing in is optional: it enables cloud saving on top of the copy
						autosave already keeps in this browser.
					</p>
					<div class="mt-2">
						<GoogleSignIn />
					</div>
					<p
						v-if="authStore.error"
						class="mt-1.5 text-[11.5px] leading-snug text-rubric"
					>
						{{ authStore.error }}
					</p>
				</template>
			</section>

			<section>
				<h3 class="stamp mb-1.5">AI</h3>
				<AiKeyPanel />
			</section>

			<section>
				<h3 class="stamp mb-1.5">Privacy and diagnostics</h3>
				<label class="flex items-start gap-2">
					<input
						type="checkbox"
						class="mt-0.5"
						:checked="diagnostics.enabled"
						@change="
							diagnostics.setEnabled(
								($event.target as HTMLInputElement).checked,
							)
						"
					/>
					<span class="text-[11.5px] leading-snug text-ink-2">
						Share anonymous usage events
						<span class="block text-[11px] text-ink-3">
							Counts of actions such as “score played” or “WAV exported”. No
							score, title, note, key or account. Off by default.
						</span>
					</span>
				</label>
				<button
					class="btn mt-2 text-[11.5px]"
					@click="ui.openOverlay('diagnostics')"
				>
					Open the local log
				</button>
			</section>

			<section>
				<h3 class="stamp mb-1.5">Help and onboarding</h3>
				<div class="flex flex-wrap gap-1.5">
					<button class="btn text-[11.5px]" @click="ui.openOverlay('help')">
						Open help
					</button>
					<button class="btn text-[11.5px]" @click="ui.openOverlay('tour')">
						Take the tour
					</button>
					<button
						class="btn text-[11.5px]"
						@click="actions.loadExample('beggin-style')"
					>
						Open the sample
					</button>
				</div>
				<div class="mt-2 flex flex-wrap gap-3 text-[11px] text-ink-3">
					<button
						class="underline decoration-rule-2 underline-offset-2 hover:text-ink"
						@click="settings.resetTips()"
					>
						Show contextual tips again
					</button>
					<button
						class="underline decoration-rule-2 underline-offset-2 hover:text-ink"
						@click="
							settings.resetTour();
							ui.openOverlay('tour');
						"
					>
						Replay the tour
					</button>
				</div>
			</section>
		</div>

		<template #footer>
			<button class="btn btn-ink btn-lg" @click="emit('close')">Done</button>
		</template>
	</DialogShell>
</template>
