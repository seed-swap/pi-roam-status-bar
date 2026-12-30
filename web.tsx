// Web facet for `janbam.status-bar`: serves `StatusBarItems`, mounts the bar in the composer `below` slot,
// and registers the built-in working directory and Git branch items through the same public registry.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { StatusBarItems, statusBarItem } from "./contract.web.ts";
import { CwdItem, GitItem } from "./items.tsx";
import { messages } from "./messages.ts";
import { statusBarPlugin } from "./plugin.ts";
import { ComposerStatusBar, composeStatusBarItems } from "./status-bar.tsx";

export default defineFacet((host, self) => {
	// Serve the extensible UI registry so any plugin can contribute React segments to the status bar.
	host.serve(StatusBarItems, {
		compose: (table, { report }) => composeStatusBarItems(table, report),
	});

	// Mount the status bar beneath the session composer.
	composerPart(self, {
		slot: "below",
		part: statusBarPlugin.id("bar"),
		component: ComposerStatusBar,
	});

	// Register the built-in working directory and Git branch segments using the exact same public API.
	statusBarItem(self, {
		slot: "start",
		part: statusBarPlugin.id("cwd"),
		order: 10,
		component: CwdItem,
	});
	statusBarItem(self, {
		slot: "start",
		part: statusBarPlugin.id("git"),
		order: 20,
		component: GitItem,
	});

	self.contribute(Translations, messages.translations);
});
