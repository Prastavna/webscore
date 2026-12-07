<script setup lang="ts">
import { computed } from "vue";

import { useAuthStore } from "@/stores/auth";

import GoogleSignIn from "./GoogleSignIn.vue";

const authStore = useAuthStore();

const name = computed(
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
	<div v-if="authStore.user" class="flex shrink-0 items-center gap-2">
		<img
			v-if="authStore.user.user_metadata?.avatar_url"
			:src="authStore.user.user_metadata.avatar_url"
			alt=""
			class="h-6 w-6 rounded-full"
		/>
		<span
			class="hidden max-w-[10rem] truncate text-[12px] text-shell-ink lg:block"
		>
			{{ name }}
		</span>
		<button
			class="btn btn-quiet h-7 px-2"
			:disabled="authStore.loading"
			@click="handleSignOut"
		>
			{{ authStore.loading ? "Signing out…" : "Sign out" }}
		</button>
	</div>
	<!-- No backend in this build means no account to show or offer. -->
	<GoogleSignIn v-else-if="authStore.cloudConfigured" />
</template>
