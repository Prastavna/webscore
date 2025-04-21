import { defineStore } from "pinia";

interface AppConfigState {
	isDarkMode: boolean;
	language: string;
	isNavbarOpen: boolean;
}
export const useAppConfig = defineStore("appConfig", {
	state: (): AppConfigState => ({
		isDarkMode: false,
		language: "en",
		isNavbarOpen: false,
	}),

	getters: {
		currentTheme: (state) => (state.isDarkMode ? "dark" : "light"),
	},

	actions: {
		toggleDarkMode() {
			this.isDarkMode = !this.isDarkMode;
			localStorage.setItem("darkMode", this.isDarkMode.toString());
		},
		setLanguage(language: string) {
			this.language = language;
			localStorage.setItem("language", language);
		},
		toggleNavbar() {
			this.isNavbarOpen = !this.isNavbarOpen;
		},
		initializeStore() {
			const darkMode = localStorage.getItem("darkMode");
			if (darkMode !== null) {
				this.isDarkMode = darkMode === "true";
			}
			const language = localStorage.getItem("language");
			if (language) {
				this.language = language;
			}
		},
	},
});
