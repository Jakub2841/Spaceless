import { Plugin } from 'obsidian';
import { showSpacesInExplorer, showSpacesInGraph } from './display';
import { NameStore } from './nameStore';
import { Renamer } from './renamer';
import { parseSettings, type Settings, SpacelessSettingTab } from './settings';

export default class SpacelessPlugin extends Plugin {
	settings!: Settings;
	names!: NameStore;
	/** data.json as it was loaded, so that keys we don't know are kept. */
	private loaded: Record<string, unknown> | null = null;

	async onload() {
		this.loaded = (await this.loadData()) as Record<string, unknown> | null;
		this.settings = parseSettings(this.loaded?.settings);
		this.names = new NameStore(this.loaded?.names, () => void this.saveSettings());
		this.addSettingTab(new SpacelessSettingTab(this.app, this));

		showSpacesInExplorer(this);
		showSpacesInGraph(this);
		new Renamer(this).start();
	}

	/** Always writes settings and names together, so that neither overwrites the other. */
	async saveSettings() {
		await this.saveData({ ...this.loaded, settings: this.settings, names: this.names.toJSON() });
	}
}
