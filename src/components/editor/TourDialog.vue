<script setup lang="ts">
// A short tour of the real interface, not a slideshow.
//
// Each step highlights a live target and leaves the app underneath visible.
// The overlay owns the keyboard while it is open, so a letter cannot write a
// note behind the card; Escape skips the rest.

import { ArrowLeft, ArrowRight, X } from "lucide-vue-next";
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from "vue";

import { TOUR_STEPS } from "@/core/help";
import { useDiagnosticsStore } from "@/stores/diagnostics";
import { useSettingsStore } from "@/stores/settings";

const emit = defineEmits<{ close: [] }>();
const settings = useSettingsStore();
const diagnostics = useDiagnosticsStore();

const stepIndex = ref(0);
const card = ref<HTMLElement>();
const highlight = ref<{
	left: number;
	top: number;
	width: number;
	height: number;
} | null>(null);

const step = computed(() => TOUR_STEPS[stepIndex.value]);
const isLast = computed(() => stepIndex.value === TOUR_STEPS.length - 1);

function measure() {
	const selector = step.value?.target;
	const target = selector
		? document.querySelector<HTMLElement>(selector)
		: null;
	if (!target) {
		highlight.value = null;
		return;
	}
	const rect = target.getBoundingClientRect();
	const pad = 6;
	highlight.value = {
		left: Math.max(0, rect.left - pad),
		top: Math.max(0, rect.top - pad),
		width: Math.min(
			window.innerWidth - Math.max(0, rect.left - pad),
			rect.width + pad * 2,
		),
		height: Math.min(
			window.innerHeight - Math.max(0, rect.top - pad),
			rect.height + pad * 2,
		),
	};
}

function move(delta: number) {
	stepIndex.value = Math.max(
		0,
		Math.min(TOUR_STEPS.length - 1, stepIndex.value + delta),
	);
	void nextTick(measure);
	card.value?.focus();
}

function finish() {
	settings.markTourSeen();
	diagnostics.record("tour_finished", {
		steps: stepIndex.value + 1,
		last: isLast.value,
	});
	emit("close");
}

function onKeyDown(event: KeyboardEvent) {
	if (event.key === "Escape") {
		event.preventDefault();
		finish();
	} else if (event.key === "ArrowRight") {
		event.preventDefault();
		if (isLast.value) finish();
		else move(1);
	} else if (event.key === "ArrowLeft") {
		event.preventDefault();
		move(-1);
	}
}

onMounted(() => {
	diagnostics.record("tour_started");
	void nextTick(() => {
		measure();
		card.value?.focus();
	});
	window.addEventListener("resize", measure);
	window.addEventListener("scroll", measure, { capture: true, passive: true });
});
onBeforeUnmount(() => {
	window.removeEventListener("resize", measure);
	window.removeEventListener("scroll", measure, { capture: true });
});
</script>

<template>
	<div
		class="fixed inset-0 z-[70] print:hidden"
		role="dialog"
		aria-modal="true"
		aria-labelledby="tour-title"
		@keydown="onKeyDown"
	>
		<div class="absolute inset-0" @click="finish" />

		<div
			v-if="highlight"
			class="pointer-events-none absolute rounded-[3px] border-2 border-rubric transition-all duration-200"
			:style="{
				left: `${highlight.left}px`,
				top: `${highlight.top}px`,
				width: `${highlight.width}px`,
				height: `${highlight.height}px`,
				boxShadow: '0 0 0 9999px rgb(22 24 29 / 0.55)',
			}"
		/>
		<div v-else class="pointer-events-none absolute inset-0 bg-black/55" />

		<section
			ref="card"
			tabindex="-1"
			class="absolute right-4 bottom-4 w-[min(24rem,calc(100vw-2rem))] rounded-md border border-rule-2 bg-paper p-4 shadow-[0_24px_60px_-20px_rgb(22_24_29/0.5)] outline-none sm:right-6 sm:bottom-6"
		>
			<div class="flex items-center justify-between gap-3">
				<p class="stamp text-rubric">
					Tour · {{ stepIndex + 1 }} / {{ TOUR_STEPS.length }}
				</p>
				<button
					class="btn btn-quiet btn-icon h-7 w-7"
					aria-label="Skip the tour"
					@click="finish"
				>
					<X class="h-4 w-4" />
				</button>
			</div>
			<h2 id="tour-title" class="display-title mt-1 text-[20px]">
				{{ step.title }}
			</h2>
			<p class="mt-1.5 text-[12.5px] leading-relaxed text-ink-2">
				{{ step.body }}
			</p>
			<div class="mt-4 flex items-center gap-2">
				<button
					class="btn btn-quiet btn-lg"
					:disabled="stepIndex === 0"
					@click="move(-1)"
				>
					<ArrowLeft class="h-4 w-4" /> Back
				</button>
				<span class="flex-1" />
				<button class="btn btn-quiet" @click="finish">Skip</button>
				<button class="btn btn-ink btn-lg" @click="isLast ? finish() : move(1)">
					{{ isLast ? "Start writing" : "Next" }}
					<ArrowRight v-if="!isLast" class="h-4 w-4" />
				</button>
			</div>
		</section>
	</div>
</template>
