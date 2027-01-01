# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Fixed

- On Android, names that only change in capitals, such as `Notes` to `notes`, are renamed. They gave the message "could not rename" before.
- On Android, the buttons at the bottom of a window are no longer behind the navigation bar, and stay in sight on phones.
- The window titles in the onboarding and for renaming existing files fit on a phone screen.

## [1.2.0] - 2026-12-31

### Added

- "Run Spaceless again" and the command for existing files can repair links that show a name on disk, such as those changed by earlier versions. The preview lists every link, and the repair can be turned off.

### Fixed

- Links keep their readable text when files are renamed: `[[Decision Trees]]` becomes `[[decision_trees|Decision Trees]]`. Undo and restore take the text out again.
- Link text that is the same as the file name no longer changes to the name on disk.

## [1.1.0] - 2026-12-27

### Added

- An icon for Spaceless, shown in the settings sidebar and with its commands.
- Obsidian's settings search finds the Spaceless settings.

## [1.0.0] - 2026-12-27

### Added

- The file explorer, graph view, tabs, window title and note titles show the original names of renamed files and folders. You also see and edit those names when you rename a file or folder in Obsidian.
- New files and folders are renamed on disk to use underscores instead of spaces. Links to them are updated, and their original names are remembered.
- Settings page with a Save button, and a button to run Spaceless again so that existing files match changed settings.
- When a new name is already taken, Spaceless asks what to do, adds a suffix or skips the file, depending on the "On collision" setting. The question has "Yes to all" and "Do not show again".
- Renaming can be limited to files or folders, and folders can be excluded.
- Obsidian's settings for daily notes, templates, attachments and new notes are updated when Spaceless renames their folders or templates.
- Daily notes keep their name on disk when their date format has spaces, because Obsidian finds them by that name.
- Command to rename all existing files and folders, with a preview of the old and new names. One notification counts how many are done and left.
- Commands and settings buttons to undo the last bulk rename, or to restore all original names.
- The quick switcher and link suggestions show and search names with spaces. A note chosen from the link suggestions gets its name with spaces as the link text.
- Links typed with spaces, such as `[[My Note]]`, find the renamed note while Spaceless is on.
- Underscores are shown as spaces in all names, also when Spaceless didn't rename the file. This can be turned off.
- A backup of the original names, used when Obsidian was closed while saving them.
- Onboarding that asks for your preferences the first time Spaceless is turned on in a vault, before anything is renamed. It can be opened again from the settings.
- Kebab-case and camelCase naming styles.
- Optional cleanup of ( ) & ' # and !.
- Optional lowercase names.
- Can be installed on desktop and mobile. On mobile it has only been tested in Obsidian's mobile emulation.

[Unreleased]: https://github.com/Jakub2841/Spaceless/compare/1.2.0...develop
[1.2.0]: https://github.com/Jakub2841/Spaceless/compare/1.1.0...1.2.0
[1.1.0]: https://github.com/Jakub2841/Spaceless/compare/1.0.0...1.1.0
[1.0.0]: https://github.com/Jakub2841/Spaceless/releases/tag/1.0.0
