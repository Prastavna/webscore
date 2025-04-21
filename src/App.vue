<script setup lang="ts">
import { onMounted } from "vue";
import UserProfile from "./components/auth/UserProfile.vue";
import Button from "./components/ui/button/Button.vue";
import { useAuthStore } from "./stores/auth";

const authStore = useAuthStore();

onMounted(async () => {
	await authStore.initAuth();
});
</script>

<template>
  <div class="container mx-auto p-4">
    <header class="mb-8 flex items-center justify-between">
      <UserProfile />
    </header>
    
    <main>
      <div v-if="authStore.user" class="mt-8 rounded-lg bg-green-50 p-4 text-green-700">
        <h2 class="text-lg font-medium">Welcome {{ authStore.user.user_metadata?.full_name || authStore.user.email }}</h2>
        <p class="mt-2">You've successfully signed in with Google!</p>
      </div>
    </main>
  </div>
</template>

<style>
.logo {
  height: 6em;
  padding: 1.5em;
  will-change: filter;
  transition: filter 300ms;
}
.logo:hover {
  filter: drop-shadow(0 0 2em #646cffaa);
}
.logo.vue:hover {
  filter: drop-shadow(0 0 2em #42b883aa);
}
</style>