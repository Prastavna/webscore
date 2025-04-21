<template>
  <div class="flex h-screen w-full items-center justify-center">
    <div class="text-center">
      <h2 class="text-xl font-semibold">Processing authentication...</h2>
      <p class="mt-2 text-gray-600">You'll be redirected automatically.</p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useAuthStore } from "@/stores/auth";
import { onMounted } from "vue";

const authStore = useAuthStore();

onMounted(async () => {
	await authStore.initAuth();
	// Redirect to home page or a protected route
	window.location.href = "/";
});
</script>
