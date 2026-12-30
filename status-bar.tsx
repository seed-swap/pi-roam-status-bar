// Status bar container rendered in the composer's `below` slot, composing both `StatusBarItems` registry entries
// and live server-pushed `StatusEntry` items into start / center / end zones.

import { collectedByKey, type RegistryConflict, type RegistryTable, type SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { useHeld, useMessages, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { useConversationLocation } from "@earendil-works/pi-roam/v1/web/sessions";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useMemo } from "react";
import { StatusBar, type StatusEntry, type StatusSlot } from "./contract.ts";
import { type StatusBarContext, type StatusBarItem, StatusBarItems } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { MiddleLabel } from "./middle-label.tsx";
import styles from "./status-bar.module.css";

/** Default sort order for items that omit `order`. */
const DEFAULT_ORDER = 50;

/** Read mask for `StatusBar`: subscribe to live pushed entries. */
const READ_ENTRIES = ["entries"] as const;

/** Unified renderable unit inside one slot zone (either a React component item or a server-pushed text pill). */
type ZoneUnit =
	| { readonly kind: "component"; readonly key: string; readonly order: number; readonly item: StatusBarItem }
	| { readonly kind: "pushed"; readonly key: string; readonly order: number; readonly entry: StatusEntry };

/**
 * Composes the `StatusBarItems` registry: deduplicates by `part` (first in plugin order wins, duplicates reported),
 * then stably sorts by `order ?? 50` while preserving plugin order on ties.
 */
export function composeStatusBarItems(
	table: RegistryTable<readonly StatusBarItem[]>,
	report: (conflict: RegistryConflict) => void,
): readonly StatusBarItem[] {
	const unique = [...collectedByKey<StatusBarItem>(table, (entry) => entry.part, report).values()].map(
		(item) => item.value,
	);
	return unique
		.map((item, index) => ({ item, index, order: item.order ?? DEFAULT_ORDER }))
		.sort((a, b) => a.order - b.order || a.index - b.index)
		.map(({ item }) => item);
}

/**
 * Composer `below`-slot entry point. Renders only inside an active session (leaving the new-session start screen
 * untouched for onboarding chips).
 */
export function ComposerStatusBar({ where }: ComposerButtonProps) {
	if (where.session === undefined) return null;
	return <SessionStatusBar conversation={where.conversation} session={where.session} />;
}

/**
 * Renders the three-zone status bar for `session` and `conversation`, merging registered `StatusBarItems`
 * and live pushed `StatusBar.entries` in `order`.
 */
export function SessionStatusBar({
	session,
	conversation,
}: {
	readonly session: SessionId;
	readonly conversation: ConversationKey | undefined;
}) {
	const { t } = useMessages(messages);
	const locationHold = useConversationLocation(session, conversation);
	const items = useRegistry(StatusBarItems) ?? [];
	const barHold = useHeld(StatusBar, { session }, READ_ENTRIES);

	const location = locationHold.kind === "ready" ? locationHold.chosen : null;
	const activeConversation = locationHold.kind === "ready" ? locationHold.key : conversation;
	const pushed = barHold.kind === "ready" ? barHold.held.data.entries.rows : [];

	const context = useMemo<StatusBarContext>(
		() => ({ session, conversation: activeConversation, location }),
		[session, activeConversation, location],
	);

	// Group registered components and pushed entries into start / center / end zones sorted by `order`.
	const zones = useMemo(() => buildZones(items, pushed), [items, pushed]);

	return (
		<output aria-label={t("barLabel")} className={styles.bar} data-status-bar="">
			<div className={`${styles.zone} ${styles.start}`} data-status-zone="start">
				{zones.start.map((unit) => renderUnit(unit, context))}
			</div>
			<div className={`${styles.zone} ${styles.center}`} data-status-zone="center">
				{zones.center.map((unit) => renderUnit(unit, context))}
			</div>
			<div className={`${styles.zone} ${styles.end}`} data-status-zone="end">
				{zones.end.map((unit) => renderUnit(unit, context))}
			</div>
		</output>
	);
}

/** Merges plugin UI items and server-pushed entries into ordered `start`, `center`, and `end` lists. */
function buildZones(
	items: readonly StatusBarItem[],
	pushed: readonly StatusEntry[],
): Record<StatusSlot, readonly ZoneUnit[]> {
	const buckets: Record<StatusSlot, ZoneUnit[]> = { start: [], center: [], end: [] };

	for (const item of items) {
		buckets[item.slot].push({
			kind: "component",
			key: `part:${item.part}`,
			order: item.order ?? DEFAULT_ORDER,
			item,
		});
	}

	const sortedPushed = [...pushed].sort((a, b) => a.order - b.order || a.key.localeCompare(b.key));
	for (const entry of sortedPushed) {
		buckets[entry.slot].push({
			kind: "pushed",
			key: `entry:${entry.key}`,
			order: entry.order,
			entry,
		});
	}

	// Preserve relative order within each bucket on order ties (registered items before pushed entries at same order).
	for (const slot of ["start", "center", "end"] as const) {
		buckets[slot] = buckets[slot]
			.map((unit, index) => ({ unit, index }))
			.sort((a, b) => a.unit.order - b.unit.order || a.index - b.index)
			.map(({ unit }) => unit);
	}

	return buckets;
}

/** Renders either a registered React item or a server-pushed status pill. */
function renderUnit(unit: ZoneUnit, context: StatusBarContext) {
	if (unit.kind === "component") {
		const Item = unit.item.component;
		return <Item {...context} key={unit.key} />;
	}
	const { entry } = unit;
	return (
		<span
			className={`${styles.segment} ${styles.pill}`}
			data-status-entry={entry.key}
			data-tone={entry.tone}
			key={unit.key}
			title={entry.tooltip ?? entry.text}
		>
			<MiddleLabel text={entry.text} />
		</span>
	);
}
