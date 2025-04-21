<template>
  <div v-if="authStore.user" class="flex items-center gap-4">
    <div class="flex flex-col">
      <span class="text-sm font-medium">{{ authStore.user.email }}</span>
      <span class="text-xs text-gray-500">{{ authStore.user.user_metadata?.full_name || 'User' }}</span>
    </div>
    <img
      v-if="authStore.user.user_metadata?.avatar_url"
      :src="authStore.user.user_metadata.avatar_url"
      alt="User avatar"
      class="h-10 w-10 rounded-full"
    />
    <button
      @click="handleSignOut"
      class="rounded-md bg-red-50 px-3 py-1 text-xs font-medium text-red-700 hover:bg-red-100 focus:outline-none focus:ring-2 focus:ring-red-500 focus:ring-offset-2"
      :disabled="authStore.loading"
    >
      {{ authStore.loading ? 'Signing out...' : 'Sign out' }}
    </button>
  </div>
  <div v-else>
    <GoogleSignIn />
  </div>
</template>

<script setup lang="ts">
import { useAuthStore } from "@/stores/auth";
import GoogleSignIn from "./GoogleSignIn.vue";

const authStore = useAuthStore();

const handleSignOut = async () => {
	await authStore.logout();
};
</script>
