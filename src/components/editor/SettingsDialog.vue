<script setup lang="ts">
// The things you set once and expect to still be true tomorrow.
//
// The line that decides what belongs here: anything that travels with the file
// — key, tempo, the parts themselves — stays on the rail, because it is part
// of the music. What is left is a description of the person, and it lives in
// this browser rather than in the score.
import { useScoreActions } from "@/composables/useScoreActions";
import { INSTRUMENTS } from "@/core/instruments";
import { THEME_PREFERENCES, themeLabel } from "@/core/theme";
import { useDiagnosticsStore } from "@/stores/diagnostics";
import {
	RAIL_DEFAULT,
	RAIL_MAX,
	RAIL_MIN,
	useSettingsStore,
} from "@/stores/settings";
import { useThemeStore } from "@/stores/theme";
import { useUiStore } from "@/stores/ui";

import AccountPanel from "../auth/AccountPanel.vue";
import DialogShell from "../ui/DialogShell.vue";
import AiProviderPanel from "./AiProviderPanel.vue";

const emit = defineEmits<{ close: [] }>();

const settings = useSettingsStore();
const theme = useThemeStore();
const diagnostics = useDiagnosticsStore();
const ui = useUiStore();
const actions = useScoreActions();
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
				<h3 class="stamp mb-1.5">Appearance</h3>
				<div role="group" aria-label="Theme" class="flex flex-wrap gap-1.5">
					<button
						v-for="preference in THEME_PREFERENCES"
						:key="preference"
						class="chip"
						:class="{ 'chip-on': theme.preference === preference }"
						:aria-pressed="theme.preference === preference"
						@click="theme.setPreference(preference)"
					>
						{{ themeLabel(preference) }}
					</button>
				</div>
				<p class="mt-1.5 text-[11.5px] leading-snug text-ink-3">
					{{
						theme.preference === "system"
							? `Following this device, which is currently ${theme.resolved}.`
							: `Fixed to ${themeLabel(theme.preference).toLowerCase()}.`
					}}
					The score sheet stays white so notation and printing do not change
					with the room.
				</p>
			</section>

			<section>
				<h3 class="stamp mb-1.5">Cloud and account</h3>
				<AccountPanel />
				<button
					class="btn mt-2 text-[11.5px]"
					@click="ui.openOverlay('library')"
				>
					Open your saved scores
				</button>
				<p class="mt-1.5 text-[11px] leading-snug text-ink-3">
					The saved-score list, cloud copies, backups and account actions are
					there. This panel keeps the preferences.
				</p>
			</section>

			<section>
				<h3 class="stamp mb-1.5">AI</h3>
				<AiProviderPanel />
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

			<section>
				<h3 class="stamp mb-1.5">About</h3>
				<p class="text-[11.5px] leading-snug text-ink-2">
					WebScore is free software under the GNU Affero General Public License,
					version 3. The source is public; bug reports are welcome.
				</p>
				<div class="mt-2 flex flex-wrap gap-3 text-[11px] text-ink-3">
					<a
						href="https://github.com/Prastavna/webscore"
						target="_blank"
						rel="noreferrer"
						class="underline decoration-rule-2 underline-offset-2 hover:text-ink"
					>
						Source code
					</a>
					<a
						href="https://github.com/Prastavna/webscore/blob/main/LICENSE"
						target="_blank"
						rel="noreferrer"
						class="underline decoration-rule-2 underline-offset-2 hover:text-ink"
					>
						License
					</a>
					<a
						href="https://github.com/Prastavna/webscore/issues/new?template=bug_report.yml"
						target="_blank"
						rel="noreferrer"
						class="underline decoration-rule-2 underline-offset-2 hover:text-ink"
					>
						Report an issue
					</a>
				</div>
			</section>
		</div>

		<template #footer>
			<button class="btn btn-ink btn-lg" @click="emit('close')">Done</button>
		</template>
	</DialogShell>
</template>
