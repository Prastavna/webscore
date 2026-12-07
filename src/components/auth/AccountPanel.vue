<script setup lang="ts">
// The account half of the product: who is signed in, the optional per-score
// cloud copy, and the two irreversible actions. Used by the library screen and
// by Settings, so the wording and the guards cannot drift apart.

import { computed } from "vue";
import { toast } from "vue-sonner";

import { deleteMyAccount, exportAccountScores } from "@/lib/scores";
import { useAuthStore } from "@/stores/auth";
import { useScoreStore } from "@/stores/score";
import { useUiStore } from "@/stores/ui";

import GoogleSignIn from "./GoogleSignIn.vue";

defineProps<{
	/** Hides the per-score cloud controls, which only make sense in the editor. */
	compact?: boolean;
}>();

const authStore = useAuthStore();
const scoreStore = useScoreStore();
const ui = useUiStore();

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
	<p
		v-if="!authStore.cloudConfigured"
		class="text-[11.5px] leading-snug text-ink-3"
	>
		Cloud sync is not configured in this build. Scores are saved on this device.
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

		<div
			v-if="!compact"
			class="mt-2 rounded-[3px] border border-rule bg-plate-2 p-2.5"
		>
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
</template>
