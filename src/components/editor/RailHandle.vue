<script setup lang="ts">
// The seam between the rail and the score, and the grip that moves it.
//
// A separator rather than a decoration: the rail holds a part list that grows
// with the piece and instrument names nobody chose to be short, so how much
// room it deserves is a judgement only the person reading it can make.
//
// It answers the keyboard as well as the pointer, because a splitter that only
// a mouse can reach is a setting some people simply do not have.
import { onBeforeUnmount, ref } from "vue";

import {
	RAIL_DEFAULT,
	RAIL_MAX,
	RAIL_MIN,
	useSettingsStore,
} from "@/stores/settings";
import { useUiStore } from "@/stores/ui";

const settings = useSettingsStore();
const ui = useUiStore();

/** Nudge per arrow key: coarse enough to get somewhere, fine enough to aim. */
const KEY_STEP = 16;

const dragging = ref(false);
/** Where the pointer went down, and how wide the rail was at that moment. */
let startX = 0;
let startWidth = 0;

/**
 * Hold the resize cursor for the whole drag. Without it the cursor reverts the
 * moment the pointer leaves the one-pixel line, which reads as the drag having
 * been dropped when it is still very much in hand.
 */
function setDragCursor(on: boolean) {
	document.body.style.cursor = on ? "col-resize" : "";
	document.body.style.userSelect = on ? "none" : "";
}

function onPointerDown(e: PointerEvent) {
	if (e.button !== 0) return;
	// Stops the drag from selecting the rail's text on its way past.
	e.preventDefault();
	dragging.value = true;
	startX = e.clientX;
	startWidth = settings.railWidth;
	setDragCursor(true);
	// Capture, so a pointer that outruns the line keeps sending here.
	(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
}

function onPointerMove(e: PointerEvent) {
	if (!dragging.value) return;
	settings.setRailWidth(startWidth + (e.clientX - startX));
}

/** Pointer up, or the browser taking the gesture away. Both end the drag. */
function endDrag() {
	if (!dragging.value) return;
	dragging.value = false;
	setDragCursor(false);
	settings.saveRailWidth();
}

function reset() {
	settings.resetRailWidth();
	ui.announce("Rail width reset.");
}

/**
 * Keys the splitter answers to.
 *
 * Up and down are in the list without moving anything: they mean nothing to a
 * vertical seam, but the editor listens for arrows on the window — where they
 * transpose the selected note — and a keystroke aimed at the splitter must not
 * quietly edit the music instead.
 */
const RESIZE_KEYS = new Set([
	"ArrowLeft",
	"ArrowRight",
	"ArrowUp",
	"ArrowDown",
	"Home",
	"End",
	"Enter",
	" ",
]);

function onKeyDown(e: KeyboardEvent) {
	if (!RESIZE_KEYS.has(e.key)) return;
	e.preventDefault();
	e.stopPropagation();
	if (e.key === "ArrowLeft")
		settings.setRailWidth(settings.railWidth - KEY_STEP);
	else if (e.key === "ArrowRight")
		settings.setRailWidth(settings.railWidth + KEY_STEP);
	else if (e.key === "Home") settings.setRailWidth(RAIL_MIN);
	else if (e.key === "End") settings.setRailWidth(RAIL_MAX);
	else if (e.key === "Enter" || e.key === " ") settings.resetRailWidth();
	settings.saveRailWidth();
}

// A component unmounted mid-drag would otherwise leave the page wearing a
// resize cursor it can no longer explain.
onBeforeUnmount(() => setDragCursor(false));
</script>

<template>
	<div
		role="separator"
		aria-orientation="vertical"
		aria-label="Side rail width — drag, or use the arrow keys"
		:aria-valuenow="settings.railWidth"
		:aria-valuemin="RAIL_MIN"
		:aria-valuemax="RAIL_MAX"
		tabindex="0"
		class="group relative hidden w-px shrink-0 cursor-col-resize bg-rule lg:block print:hidden"
		@pointerdown="onPointerDown"
		@pointermove="onPointerMove"
		@pointerup="endDrag"
		@pointercancel="endDrag"
		@dblclick="reset"
		@keydown="onKeyDown"
	>
		<!-- A one-pixel rule is not a target. This widens what the pointer has to
		     hit without widening the line it sees. -->
		<span class="absolute inset-y-0 -left-1.5 -right-1.5" />
		<!-- Rubric means "this is where you are", so the line takes it while it
		     is being held, and previews it on hover. -->
		<span
			aria-hidden="true"
			class="absolute inset-y-0 -left-px -right-px bg-rubric opacity-0 transition-opacity duration-100 group-hover:opacity-100"
			:class="{ 'opacity-100': dragging }"
		/>
	</div>
</template>
