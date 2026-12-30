// User-facing strings for the status bar, in English and German.

import { statusBarPlugin } from "./plugin.ts";

/** Message catalog for `janbam.status-bar`. */
export const messages = statusBarPlugin.messages({
	en: {
		barLabel: "Session status bar",
		notPresent: "You are not present in this session.",
		unreachable: "This machine could not be reached.",
		gitFailed: (words: string) => `Git failed: ${words}`,
		tooManyEntries: (max: number) => `At most ${max} status entries are allowed per session.`,
		openFiles: (path: string) => `Working directory: ${path} (click to open Files)`,
		workingDirectory: (path: string) => `Working directory: ${path}`,
		gitClean: (branch: string) => `Git branch ${branch} (clean)`,
		gitDirty: (branch: string) => `Git branch ${branch} (uncommitted changes)`,
		gitModifiedAndUntracked: (branch: string) => `Git branch ${branch} (modified and untracked files)`,
		gitUntrackedOnly: (branch: string) => `Git branch ${branch} (untracked files)`,
		gitDetached: (ref: string) => `Detached HEAD at ${ref}`,
		gitOpenChangesHint: "Click to open Changes",
	},
	de: {
		barLabel: "Sitzungs-Statusleiste",
		notPresent: "Du bist in dieser Sitzung nicht anwesend.",
		unreachable: "Dieser Rechner konnte nicht erreicht werden.",
		gitFailed: (words: string) => `Git fehlgeschlagen: ${words}`,
		tooManyEntries: (max: number) => `Maximal ${max} Statuseinträge pro Sitzung erlaubt.`,
		openFiles: (path: string) => `Arbeitsverzeichnis: ${path} (klicken für Dateien)`,
		workingDirectory: (path: string) => `Arbeitsverzeichnis: ${path}`,
		gitClean: (branch: string) => `Git-Branch ${branch} (sauber)`,
		gitDirty: (branch: string) => `Git-Branch ${branch} (ungesicherte Änderungen)`,
		gitModifiedAndUntracked: (branch: string) => `Git-Branch ${branch} (geänderte und unversionierte Dateien)`,
		gitUntrackedOnly: (branch: string) => `Git-Branch ${branch} (unversionierte Dateien)`,
		gitDetached: (ref: string) => `Losgelöster HEAD bei ${ref}`,
		gitOpenChangesHint: "Klicken für Änderungen",
	},
});
