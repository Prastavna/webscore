<script setup lang="ts">
// The one modal container. Owns the things every dialog has to get right and
// most get wrong: Escape closes, Tab cannot walk out, and focus goes back to
// whatever opened it.
import { X } from "lucide-vue-next";
import { onBeforeUnmount, onMounted, ref, useId } from "vue";

withDefaults(
	defineProps<{
		title: string;
		/** Sits under the title. One line, plain language. */
		subtitle?: string;
		width?: string;
		/** Drops the body padding, for list-shaped dialogs like the palette. */
		dense?: boolean;
		/** Fills the window, for a workspace rather than a short form. */
		full?: boolean;
		/** Lets a full dialog own its scrolling; the body clips instead. */
		scroll?: boolean;
	}>(),
	{ width: "max-w-xl", dense: false, full: false, scroll: true },
);

const emit = defineEmits<{ close: [] }>();

const panel = ref<HTMLElement>();
let restoreTo: HTMLElement | null = null;

const titleId = useId();

const FOCUSABLE =
	'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

function focusables(): HTMLElement[] {
	if (!panel.value) return [];
	return Array.from(
		panel.value.querySelectorAll<HTMLElement>(FOCUSABLE),
	).filter((el) => el.offsetParent !== null || el === document.activeElement);
}

function onKeyDown(e: KeyboardEvent) {
	if (e.key === "Escape") {
		e.preventDefault();
		e.stopPropagation();
		emit("close");
		return;
	}
	if (e.key !== "Tab") return;
	const items = focusables();
	if (items.length === 0) {
		e.preventDefault();
		return;
	}
	const first = items[0];
	const last = items[items.length - 1];
	const active = document.activeElement as HTMLElement | null;
	if (e.shiftKey && (active === first || active === panel.value)) {
		e.preventDefault();
		last.focus();
	} else if (!e.shiftKey && active === last) {
		e.preventDefault();
		first.focus();
	}
}

onMounted(() => {
	restoreTo = document.activeElement as HTMLElement | null;
	// Give the panel the keyboard first; the dialog's own content decides
	// whether something inside deserves it instead.
	const target =
		panel.value?.querySelector<HTMLElement>("[data-autofocus]") ?? panel.value;
	target?.focus();
});

onBeforeUnmount(() => restoreTo?.focus?.());
</script>

<template>
	<div
		class="fixed inset-0 z-50 flex items-start justify-center bg-black/45 backdrop-blur-[1px] print:hidden"
		:class="full ? 'p-2 sm:p-3' : 'p-4 pt-[9vh]'"
		@mousedown.self="emit('close')"
	>
		<div
			ref="panel"
			role="dialog"
			aria-modal="true"
			:aria-labelledby="titleId"
			tabindex="-1"
			class="flex w-full flex-col rounded-md border border-rule-2 bg-paper shadow-[0_24px_60px_-20px_rgb(22_24_29/0.45)] outline-none"
			:class="[
				full
					? 'h-[calc(100dvh-1rem)] sm:h-[calc(100dvh-1.5rem)]'
					: 'max-h-[82vh]',
				width,
			]"
			@keydown="onKeyDown"
		>
			<header
				class="flex items-start justify-between gap-4 border-b border-rule px-4 py-3"
			>
				<div class="min-w-0">
					<h2 :id="titleId" class="display-title truncate text-[17px]">
						{{ title }}
					</h2>
					<p v-if="subtitle" class="mt-0.5 text-[11.5px] text-ink-3">
						{{ subtitle }}
					</p>
				</div>
				<div class="flex shrink-0 items-center gap-2">
					<span class="keycap">Esc</span>
					<button
						class="btn btn-quiet btn-icon"
						aria-label="Close"
						@click="emit('close')"
					>
						<X class="h-4 w-4" />
					</button>
				</div>
			</header>

			<div v-if="$slots.toolbar" class="border-b border-rule px-4 py-2.5">
				<slot name="toolbar" />
			</div>

			<div
				class="min-h-0 flex-1"
				:class="[
					dense ? 'py-1.5' : 'p-4',
					scroll ? 'scrollbar-thin overflow-y-auto' : 'overflow-hidden',
				]"
			>
				<slot />
			</div>

			<footer
				v-if="$slots.footer"
				class="flex items-center justify-end gap-2 border-t border-rule px-4 py-3"
			>
				<slot name="footer" />
			</footer>
		</div>
	</div>
</template>
