// How many scores this device holds, for the masthead and the library nav.
//
// The number is read from IndexedDB rather than kept as a counter: an import,
// a restore, or a delete in another tab must not leave a badge lying. A null
// count means "not known yet", and the button shows no number.

import { defineStore } from "pinia";
import { ref } from "vue";

import { listLocalScores } from "@/lib/local-store";

export const useLibraryStore = defineStore("library", () => {
	const localCount = ref<number | null>(null);

	async function refreshLocalCount() {
		try {
			localCount.value = (await listLocalScores()).length;
		} catch {
			// Storage can refuse to open. The library explains that when it is
			// asked for the list; the badge stays quiet rather than guessing.
			localCount.value = null;
		}
	}

	return { localCount, refreshLocalCount };
});
