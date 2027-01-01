<p align="center">
  <img src="images/banner.png" alt="Spaceless: names without spaces on disk, names with spaces in Obsidian">
</p>

<p align="center">
  <b>File names without spaces on disk. The same names with spaces in Obsidian.</b>
</p>

<p align="center">
  <a href="https://github.com/Jakub2841/Spaceless/releases/latest"><img src="https://img.shields.io/github/v/release/Jakub2841/Spaceless?label=release&color=7c3aed" alt="Latest release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="License: MIT"></a>
  <a href="https://obsidian.md"><img src="https://img.shields.io/badge/Obsidian-1.16.2%2B-7c3aed?logo=obsidian&logoColor=white" alt="Requires Obsidian 1.16.2 or newer"></a>
</p>

<p align="center">
  <a href="#features">Features</a> ·
  <a href="#installation">Installation</a> ·
  <a href="#getting-started">Getting started</a> ·
  <a href="#how-to-use">How to use</a> ·
  <a href="#settings">Settings</a> ·
  <a href="#good-to-know">Good to know</a> ·
  <a href="#before-you-uninstall">Uninstall</a>
</p>

---

Spaceless is a plugin for [Obsidian](https://obsidian.md). It renames your files and folders to names that are easy to use in a terminal, such as `My Note.md` to `My_Note.md`. In Obsidian you keep reading and typing `My Note`.

## Why

A space in a file name is fine in Obsidian, but not in a terminal. There, a space means "next word", so one file name turns into two:

```console
$ cat My Note.md
cat: My: No such file or directory
cat: Note.md: No such file or directory
```

You have to put quotes around the name every time. With Spaceless, you don't:

```console
$ cat My_Note.md
Hello from my note!
```

## Features

| | |
| --- | --- |
| **Automatic renaming** | New files and folders get a name without spaces on disk. |
| **Names stay readable** | You see spaces in the file explorer, tabs, note titles, graph view, quick switcher and link suggestions. |
| **Three naming styles** | Choose `My_Note`, `my-note` or `myNote`. |
| **Rename your whole vault** | See every old and new name first. Nothing changes until you agree. |
| **Undo and restore** | Undo the last bulk rename, or put all original names back. |
| **Links are kept** | Links to renamed files are updated, and your notes read the same as before. |
| **Never overwrites a file** | If a name is taken, Spaceless asks you, adds a number or skips the file. |
| **Leaves folders alone if you ask** | Exclude folders, or rename only files or only folders. |

<p align="center">
  <img src="images/graph.png" alt="Obsidian graph view showing note names with spaces" width="800">
</p>

## Installation

You need Obsidian 1.16.2 or newer.

Spaceless works on desktop and mobile. On mobile, it has been tested on an Android phone, but not yet on iPhones or tablets.

On some Android versions, Obsidian needs access to your files before it can rename anything. If renaming fails, allow file access for Obsidian in the Android settings.

### From Obsidian

1. Open **Settings → Community plugins** and click **Browse**.
2. Search for **Spaceless**.
3. Click **Install**, then **Enable**.

### By hand

1. Download `main.js`, `manifest.json` and `styles.css` from the [latest release](https://github.com/Jakub2841/Spaceless/releases/latest).
2. Put them in the folder `<vault>/.obsidian/plugins/spaceless/`. Create the folder if it isn't there. `.obsidian` can be hidden on your computer.
3. Reload Obsidian.
4. Open **Settings → Community plugins** and turn on **Spaceless**.

## Getting started

> [!IMPORTANT]
> Make a backup of your vault before you rename a lot of files.

The first time you turn on Spaceless, it asks how you want your names. **Nothing is renamed until you finish these steps**, or save the settings yourself.

1. **Choose how names look on disk.** An example changes along with your choices.
2. **Choose what to rename**, which folders to leave alone, and what to do when a name is taken.
3. **Choose what happens to the files you already have.** Click **Show changes** to see the new names first, or **Only new files** to leave existing files as they are.

<p align="center">
  <img src="images/onboarding.gif" alt="Going through the onboarding steps, checking the preview and renaming all files. A strip below Obsidian shows the real file names on disk." width="800">
</p>

You can go through the steps again at any time with the **Onboarding** button in the settings.

## How to use

### New files and folders

Create and name a note as you always do. Spaceless waits until you have finished typing, then renames the file on disk. If you rename a note in Obsidian later, you also see and type the name with spaces.

<p align="center">
  <img src="images/create.gif" alt="Creating a note called Trip to Norway in Obsidian. On disk it becomes Trip_to_Norway.md." width="800">
</p>

### Files you already have

Run the command **Rename existing files and folders**, or click **Run Spaceless again** in the settings. You get a list of all old and new names. Click **Rename** to go ahead, or **Cancel** to change nothing.

<p align="center">
  <img src="images/preview.png" alt="Preview window with a list of old names and new names" width="700">
</p>

You can also use this after you change the naming style. Files that Spaceless renamed before then get a name in the new style.

> [!NOTE]
> Obsidian may ask if it should update links. Let it, or links to the renamed files will break.

### When a name is taken

Say `My Note` should become `My_Note`, but that file already exists. Spaceless then asks if it may use `My_Note_1` instead. You can answer for one file, or for all of them with **Yes to all**. Tick **Do not show again** to save your answer in the settings.

### Links and the quick switcher

Type `[[` and search for a note by its name with spaces. When you pick a renamed note, Spaceless adds the readable name to the link: `[[My_Note|My Note]]`. The quick switcher also shows and finds names with spaces. The name on disk works in both places too.

You can also type a full link yourself. `[[My Note]]` finds `My_Note.md` while Spaceless is on.

<p align="center">
  <img src="images/links.gif" alt="Typing two square brackets, picking a note by its name with spaces, then finding a note in the quick switcher" width="800">
</p>

When a file is renamed, the text of your notes stays readable. `[[Decision Trees]]` becomes `[[decision_trees|Decision Trees]]`, so a sentence still says "Decision Trees". Links that already have their own text keep it.

Version 1.1.0 and older changed that text to `decision_trees`. To repair those links, click **Run Spaceless again**. You see every link first, and you can turn the repair off. It also changes links that you typed with underscores yourself.

### Undo and restore

| You want to | Use |
| --- | --- |
| Take back the last time you renamed existing files | **Undo last bulk rename**. Use it again to undo the one before that. |
| Put back the names of everything Spaceless renamed, new files included | **Restore all original names** |

Both show a preview first. If another file has the old name by now, the renamed file keeps its current name.

## Settings

<p align="center">
  <img src="images/settings.png" alt="The Spaceless settings page in Obsidian" width="700">
</p>

| Setting | What it does | Options | Default |
| --- | --- | --- | --- |
| **Naming style** | How names are written on disk. | Underscores, Kebab-case, camelCase | Underscores |
| **Apply to** | Which names to change on disk. | Files and folders, Only files, Only folders | Files and folders |
| **Lowercase** | Writes names on disk in lowercase. | On, off | Off |
| **CLI-safe cleanup** | Also cleans up `(` `)` `&` `'` `#` and `!`, which need quotes in a terminal too. | On, off | Off |
| **On collision** | What to do when another file or folder already has the new name. | Ask, Add suffix, Skip | Ask |
| **Excluded folders** | Folders to leave alone, with everything in them. One vault path per line, such as `Work/Archive`. | List of folders | Empty |
| **Show underscores as spaces** | Also in names that already had underscores. This only changes what you see in Obsidian. | On, off | On |

Click **Save** to use your changes for new files. Click **Run Spaceless again** to save them and also rename the files you already have. If you close the settings without saving, your changes are dropped.

## Commands

Open the command palette and type "Spaceless".

| Command | What it does |
| --- | --- |
| **Rename existing files and folders** | Shows the new names for your existing files and folders, then renames them if you agree. |
| **Undo last bulk rename** | Puts back the names from before the last bulk rename. |
| **Restore all original names** | Puts back the names of everything Spaceless renamed. |

## Naming styles

| You type | Underscores | Kebab-case | camelCase |
| --- | --- | --- | --- |
| `My Note` | `My_Note` | `my-note` | `myNote` |
| `ESP service notes` | `ESP_service_notes` | `esp-service-notes` | `espServiceNotes` |
| `Version 1.2 notes` | `Version_1.2_notes` | `version-1.2-notes` | `version1.2Notes` |
| `MyNote` | `MyNote` | `MyNote` | `MyNote` |

With extra options turned on:

| Option | You type | Underscores | Kebab-case | camelCase |
| --- | --- | --- | --- | --- |
| **Lowercase** | `My Note` | `my_note` | `my-note` | `mynote` |
| **CLI-safe cleanup** | `Don't stop` | `Dont_stop` | `dont-stop` | `dontStop` |
| **CLI-safe cleanup** | `Q&A (draft) #1` | `Q_A_draft_1` | `q-a-draft-1` | `qADraft1` |

The file extension, such as `.md`, never changes.

## Good to know

- **Names without spaces are left alone.** `MyNote` stays `MyNote`, unless you turn on **Lowercase** or the name has characters that **CLI-safe cleanup** removes.
- **Daily notes can keep their spaces.** Obsidian finds a daily note by its exact name. If your date format has spaces, such as `YYYY-MM-DD dddd`, Spaceless leaves those notes alone. Use a format without spaces to avoid them.
- **Other plugins may need a new path.** Spaceless updates Obsidian's own settings when it renames your daily notes, templates or attachment folder. If another plugin uses a folder with a space in its name, change the path there yourself or exclude the folder.
- **Undo doesn't take back every repaired link.** Links to files that Spaceless renamed go back with those files. Links to files that always had underscores keep their new text.
- **Links you type by hand need Spaceless.** A link like `[[My Note]]` to `My_Note.md` only works while Spaceless is on. Other programs can't follow it.
- **An Obsidian update can break the display of names.** Obsidian has no official way to change how names are shown, so Spaceless uses internal parts of the app. If those change, you may see the names on disk until Spaceless is updated.
- **Some places still show the name on disk.** Spaceless only changes the places listed under [Features](#features), the window title and the list of open tabs.
- **Renaming files outside Obsidian can lose their original name.** Spaceless may then not be able to restore it.
- **Syncing between devices has not been tested.** If two devices with Spaceless sync the same vault, both could rename the same file.

## Before you uninstall

Your files keep their new names when you remove Spaceless. To get the old names back, do this first:

1. Run the command **Restore all original names**, or click **Restore all** in the settings.
2. Check the list and click **Restore**.
3. Turn off or uninstall Spaceless.

Do this before you remove the plugin. The original names are stored in its folder.

## Privacy

Spaceless makes no network requests and collects no data about you. It looks at the names of all files and folders in your vault, because it renames them and shows them with spaces. Your settings and the original names are stored in the plugin's own folder in your vault.

## Development

You need [Node.js](https://nodejs.org) 22.12 or newer, and npm.

```bash
git clone https://github.com/Jakub2841/Spaceless.git
cd Spaceless
npm install
npm run build
npm test
```

| Command | What it does |
| --- | --- |
| `npm run dev` | Builds again each time you change a file. |
| `npm run build` | Checks the types and makes the final `main.js`. |
| `npm test` | Runs the tests. |
| `npm run lint` | Checks the code for common mistakes. |

To try your build in Obsidian, copy `.env.example` to `.env` and set `SPACELESS_PLUGIN_DIR` to the plugin folder of a test vault. Each build is then copied there too.

Changes are listed in the [changelog](CHANGELOG.md).

## Feedback

Found a bug or have an idea? [Open an issue on GitHub](https://github.com/Jakub2841/Spaceless/issues). For a bug, please add your Obsidian version, your system and the names of the files it happened with.

## License

[MIT](LICENSE). Made by [MadeByJakub](https://madebyjakub.dev).
