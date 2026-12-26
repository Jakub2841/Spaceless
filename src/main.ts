import { Plugin } from 'obsidian';
import { showSpacesInExplorer, showSpacesInGraph } from './display';

export default class SpacelessPlugin extends Plugin {
	onload() {
		showSpacesInExplorer(this);
		showSpacesInGraph(this);
	}
}
