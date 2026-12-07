<script setup lang="ts">
// The things you set once and expect to still be true tomorrow.
//
// The line that decides what belongs here: anything that travels with the file
// — key, tempo, the parts themselves — stays on the rail, because it is part
// of the music. What is left is a description of the person, and it lives in
// this browser rather than in the score.
import { computed } from "vue";
import { toast } from "vue-sonner";

import { useScoreActions } from "@/composables/useScoreActions";
import { INSTRUMENTS } from "@/core/instruments";
import { THEME_PREFERENCES, themeLabel } from "@/core/theme";
import { deleteMyAccount, exportAccountScores } from "@/lib/scores";
import { useAuthStore } from "@/stores/auth";
import { useDiagnosticsStore } from "@/stores/diagnostics";
import { useScoreStore } from "@/stores/score";
import {
	RAIL_DEFAULT,
	RAIL_MAX,
	RAIL_MIN,
	useSettingsStore,
} from "@/stores/settings";
import { useThemeStore } from "@/stores/theme";
import { useUiStore } from "@/stores/ui";

import GoogleSignIn from "../auth/GoogleSignIn.vue";
import DialogShell from "../ui/DialogShell.vue";
import AiProviderPanel from "./AiProviderPanel.vue";

const emit = defineEmits<{ close: [] }>();

const settings = useSettingsStore();
const theme = useThemeStore();
const authStore = useAuthStore();
const diagnostics = useDiagnosticsStore();
const scoreStore = useScoreStore();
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

function download(filename: string, text: string) {
	const blob = new Blob([text], { type: "application/json" });
	const url = URL.createObjectURL(blob);
	const link = document.createElement("a");
	link.href = url;
	link.download = filename;
	link.style.display = "none";
	document.body.append(link);
	link.click();
	link.remove();
	setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function exportAccount() {
	try {
		const bundle = await exportAccountScores();
		download(
			`webscore-account-${new Date().toISOString().slice(0, 10)}.json`,
			bundle,
		);
		toast.success("Account scores exported");
	} catch (err) {
		toast.error(err instanceof Error ? err.message : "Export failed");
	}
}

async function removeCloudCopy() {
	if (
		!confirm(
			"Remove this score's cloud copy? The copy in this browser stays on the device.",
		)
	) {
		return;
	}
	await scoreStore.setCloudSync(false);
}

async function deleteAccount() {
	if (
		!confirm(
			"Delete your account and every cloud score? This cannot be undone. Export first if you want a copy.",
		)
	) {
		return;
	}
	try {
		await deleteMyAccount();
		await authStore.logout();
		toast.success("Account deleted");
	} catch (err) {
		toast.error(
			err instanceof Error ? err.message : "Could not delete the account",
		);
	}
}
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

					<div class="mt-2 rounded-[3px] border border-rule bg-plate-2 p-2.5">
						<p class="text-[11.5px] font-medium">
							{{
								scoreStore.cloudId
									? "This score has a cloud copy"
									: "This score is on this device only"
							}}
						</p>
						<p class="mt-0.5 text-[11px] leading-snug text-ink-3">
							<span v-if="scoreStore.cloudId">
								Version {{ scoreStore.cloudVersion ?? "?" }}. Saving checks the
								version, so another device cannot be overwritten silently.
							</span>
							<span v-else>
								Opt in per score. The device copy stays primary either way.
							</span>
						</p>
						<div class="mt-1.5 flex flex-wrap gap-1.5">
							<button
								v-if="!scoreStore.cloudId"
								class="btn text-[11px]"
								:disabled="scoreStore.saving"
								@click="scoreStore.setCloudSync(true)"
							>
								Keep a cloud copy
							</button>
							<template v-else>
								<button
									class="btn text-[11px]"
									@click="
										ui.openCloudVersions({
											scoreId: scoreStore.cloudId,
											title: scoreStore.score.title,
											currentVersion: scoreStore.cloudVersion ?? 1,
										})
									"
								>
									Versions
								</button>
								<button
									class="btn btn-danger text-[11px]"
									:disabled="scoreStore.saving"
									@click="removeCloudCopy"
								>
									Stop keeping a cloud copy
								</button>
							</template>
						</div>
					</div>

					<div class="mt-2 flex flex-wrap gap-1.5">
						<button class="btn text-[11px]" @click="exportAccount">
							Export every cloud score
						</button>
						<button class="btn btn-danger text-[11px]" @click="deleteAccount">
							Delete account
						</button>
					</div>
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
