import { Plugin } from 'obsidian';
import { showSpacesInExplorer } from './display';

export default class SpacelessPlugin extends Plugin {
	onload() {
		showSpacesInExplorer(this);
	}
}
