// Shared contract for `janbam.status-bar`: data schemas and the session-scoped `StatusBar` remote object.
// Safe to import from server, worker, and web facets (data only, no runtime side effects).

import {
	arr,
	bool,
	EpochMs,
	int,
	listOf,
	lit,
	method,
	obj,
	oneOf,
	opt,
	Server,
	SessionId,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { LocationInput } from "@earendil-works/pi-roam/v1/harness";
import { statusBarPlugin } from "./plugin.ts";

// Re-export the plugin's message catalog for translations.
export { messages } from "./messages.ts";

/** Maximum number of pushed status entries allowed per session to keep bar state bounded. */
export const STATUS_MAX_ENTRIES = 50;

/** Horizontal placement slot in the status bar. */
export const StatusSlot = oneOf("start", "center", "end");
/** Horizontal placement slot in the status bar (see `StatusSlot`). */
export type StatusSlot = Static<typeof StatusSlot>;

/** Semantic visual tone for a status entry. */
export const StatusTone = oneOf("neutral", "info", "success", "warning", "danger");
/** Semantic visual tone for a status entry (see `StatusTone`). */
export type StatusTone = Static<typeof StatusTone>;

/** Bounded identifier for a pushed status entry within a session. */
export const StatusKey = str({ min: 1, max: 80 });

/** Visible label text for a pushed status entry. */
export const StatusText = str({ min: 1, max: 200 });

/** Optional hover detail text for a pushed status entry. */
export const StatusTooltip = str({ max: 500 });

/**
 * One dynamic status entry pushed to a session (by an agent, worker facet, server facet, or person).
 * Keyed by `key` per session; updating a key replaces its entry in place.
 */
export const StatusEntry = obj({
	key: StatusKey,
	text: StatusText,
	slot: StatusSlot,
	order: int({ min: -1000, max: 1000 }),
	tone: StatusTone,
	tooltip: opt(StatusTooltip),
	updatedAt: EpochMs,
});
/** One dynamic status entry pushed to a session (see `StatusEntry`). */
export type StatusEntry = Static<typeof StatusEntry>;

/** Input payload for upserting a status entry (`slot` defaults to `"end"`, `order` to `50`, `tone` to `"neutral"`). */
export const SetStatusInput = obj({
	key: StatusKey,
	text: StatusText,
	slot: opt(StatusSlot),
	order: opt(int({ min: -1000, max: 1000 })),
	tone: opt(StatusTone),
	tooltip: opt(StatusTooltip),
});
/** Input payload for upserting a status entry (see `SetStatusInput`). */
export type SetStatusInput = Static<typeof SetStatusInput>;

/**
 * Lightweight Git working-tree snapshot for a folder on a session's machine:
 * `none` outside a repository, or `repo` with branch/detached ref and dirty breakdown.
 */
export const GitStatus = union([
	obj({ kind: lit("none") }),
	obj({
		kind: lit("repo"),
		/** Active branch name, short commit SHA when `detached` is true, or `"HEAD"` for an unborn repo. */
		branch: str({ max: 300 }),
		detached: bool(),
		/** True when there are uncommitted changes matching the requested `includeUntracked` setting. */
		dirty: bool(),
		/** True when tracked files have staged, unstaged, or merge changes. */
		modified: bool(),
		/** True when untracked (non-ignored) files exist and untracked checking was enabled. */
		untracked: bool(),
	}),
]);
/** Lightweight Git working-tree snapshot (see `GitStatus`). */
export type GitStatus = Static<typeof GitStatus>;

/**
 * Session-scoped status bar service served on the Pi server for callers present in `session`.
 * Exposes live-synced `entries` for pushed items, mutators for agents/plugins, and a hardened lightweight `gitStatus` query.
 */
export const StatusBar = statusBarPlugin.remote("bar", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { entries: listOf(StatusEntry) },
	methods: {
		/** Returns all pushed status entries currently set on this session. */
		list: method(obj({}), arr(StatusEntry)),
		/** Upserts a keyed status entry on this session. */
		set: method(SetStatusInput, StatusEntry),
		/** Removes one entry by `key`, or clears all entries on this session when `key` is omitted. */
		clear: method(obj({ key: opt(StatusKey) })),
		/** Reads the Git branch and dirty state for `at` on its machine, respecting the caller's machine reach. */
		gitStatus: method(obj({ at: LocationInput, includeUntracked: opt(bool()) }), GitStatus),
	},
});
