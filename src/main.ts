import { Plugin } from 'obsidian';
import { showSpacesInExplorer, showSpacesInGraph } from './display';
import { parseSettings, type Settings, SpacelessSettingTab } from './settings';

/** data.json. The display names live next to the settings. */
type SavedData = Record<string, unknown> | null;

export default class SpacelessPlugin extends Plugin {
	settings!: Settings;

	async onload() {
		const data = (await this.loadData()) as SavedData;
		this.settings = parseSettings(data?.settings);
		this.addSettingTab(new SpacelessSettingTab(this.app, this));

		showSpacesInExplorer(this);
		showSpacesInGraph(this);
	}

	async saveSettings() {
		// Read again, so that everything else in the file is kept.
		const data = (await this.loadData()) as SavedData;
		await this.saveData({ ...data, settings: this.settings });
	}
}
