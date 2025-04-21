import { defineStore } from "pinia";

interface Note {
	name: string;
	key: string;
	duration: string;
	accidental?: string;
	displayName: string;
}

interface MusicState {
	notes: Note[];
}

export const useMusicStore = defineStore("music", {
	state: (): MusicState => ({
		notes: [],
	}),

	actions: {
		addNote(note: Note) {
			this.notes.push(note);
		},

		removeNote(index: number) {
			this.notes.splice(index, 1);
		},

		clearNotes() {
			this.notes = [];
		},
	},
});
