import { Plugin } from 'obsidian';
import {
	type GetDisplayName,
	showSpacesInExplorer,
	showSpacesInGraph,
	showSpacesInTabs,
	showSpacesInTitles,
	toDisplayName,
} from './display';

export default class SpacelessPlugin extends Plugin {
	onload() {
		const getDisplayName: GetDisplayName = (_path, name) => toDisplayName(name);
		showSpacesInExplorer(this, getDisplayName);
		showSpacesInGraph(this, getDisplayName);
		showSpacesInTabs(this, getDisplayName);
		showSpacesInTitles(this, getDisplayName);
	}
}
