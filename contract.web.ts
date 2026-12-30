// Web contract for `janbam.status-bar`: the `StatusBarItems` place registry so other plugins can contribute React segments.

import { collect, type FacetSelf, type SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey, Location } from "@earendil-works/pi-roam/v1/harness";
import type { ComponentType } from "react";
import type { StatusSlot } from "./contract.ts";
import { statusBarPlugin } from "./plugin.ts";

/** Context handed to every registered status bar item component. */
export type StatusBarContext = {
	readonly session: SessionId;
	readonly conversation: ConversationKey | undefined;
	/** Active working location of the conversation (`null` when working nowhere or not yet loaded). */
	readonly location: Location | null;
};

/**
 * One item contributed to the status bar via `StatusBarItems`.
 * Built-in items use orders `10` (working directory) and `20` (Git branch) in `"start"`.
 * Default `order` is `50`; ties break by plugin order.
 */
export type StatusBarItem = {
	readonly slot: StatusSlot;
	/** Unique part identifier (`<plugin>.<name>`); duplicates keep the first in plugin order and report the conflict. */
	readonly part: string;
	readonly order?: number;
	readonly component: ComponentType<StatusBarContext>;
};

/**
 * Registry of all contributed status bar items, deduplicated by `part` and sorted by `order` (default `50`),
 * ties broken in plugin order.
 */
export const StatusBarItems = statusBarPlugin.registry<readonly StatusBarItem[], readonly StatusBarItem[]>("items", {
	version: 1,
});

/** Contributes a React segment to the session status bar. */
export function statusBarItem(self: FacetSelf, item: StatusBarItem): void {
	collect(self, StatusBarItems, [item]);
}
