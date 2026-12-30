// Worker facet for `janbam.status-bar`: exposes code-mode tools so agents in a session can push or clear status items.
// Other plugins' worker facets can also call `StatusBar { session }.set(...)` directly via Chord.

import { contribute, defineFacet, described, int, obj, opt, type SessionId } from "@earendil-works/pi-roam/v1";
import { chord, defineExtension, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool, HarnessPlugins } from "@earendil-works/pi-roam/v1/worker/harness";
import { StatusBar, StatusEntry, StatusKey, StatusSlot, StatusText, StatusTone, StatusTooltip } from "./contract.ts";
import { statusBarPlugin } from "./plugin.ts";

export default defineFacet((host) => {
	// Read `WorkerRuntime` inside a host-lifetime contributor because facet setup only contributes.
	contribute(host, statusBarPlugin.id("agent"), (self) => {
		const session = self.registry(WorkerRuntime).value.session;
		self.contribute(HarnessPlugins, [
			defineExtension({
				name: statusBarPlugin.id("agent"),
				tools: [setStatusTool(session), clearStatusTool(session)],
			}),
		]);
	});
});

/** Tool `janbam__statusbar__set`: upserts a keyed status item in the session's bottom status bar. */
function setStatusTool(session: SessionId) {
	return defineTool({
		name: "janbam__statusbar__set",
		description:
			"Set or update a keyed status item in this session's bottom status bar. " +
			"Updating an existing `key` replaces it in place. Answers `{ entry }`.",
		parameters: obj({
			key: described(StatusKey, "Stable identifier for this status item (e.g. 'build', 'mode', 'phase')."),
			text: described(StatusText, "Short text displayed in the status bar."),
			slot: opt(described(StatusSlot, "Placement slot: 'start', 'center', or 'end' (default 'end').")),
			order: opt(described(int({ min: -1000, max: 1000 }), "Sort order within the slot (default 50).")),
			tone: opt(described(StatusTone, "Visual tone: 'neutral', 'info', 'success', 'warning', or 'danger'.")),
			tooltip: opt(described(StatusTooltip, "Optional hover tooltip with extra detail.")),
		}),
		structuredOutputSchema: obj({ entry: StatusEntry }),
		execute: async (args, _api, context) => {
			const entry = await chord(async (ctx) => (await ctx.get(StatusBar, { session })).set(args, ctx), context);
			return answered({ entry });
		},
	});
}

/** Tool `janbam__statusbar__clear`: removes one keyed status item, or clears all pushed items on the session. */
function clearStatusTool(session: SessionId) {
	return defineTool({
		name: "janbam__statusbar__clear",
		description:
			"Remove a status item from this session's bottom status bar by `key`, or clear all pushed items when `key` is omitted. Answers `{}`.",
		parameters: obj({
			key: opt(described(StatusKey, "Key of the status item to remove; omit to clear all pushed items.")),
		}),
		structuredOutputSchema: obj({}),
		execute: async ({ key }, _api, context) => {
			await chord(async (ctx) => (await ctx.get(StatusBar, { session })).clear({ key }, ctx), context);
			return answered({});
		},
	});
}
