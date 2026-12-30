// Durable storage for pushed status bar entries per session. Server facet only.

import {
	arr,
	EpochMs,
	eq,
	type FacetHost,
	int,
	invalid,
	method,
	obj,
	type PiRoamPrincipal,
	queries,
	query,
	SessionId,
	str,
} from "@earendil-works/pi-roam/v1";
import { STATUS_MAX_ENTRIES, StatusEntry, StatusKey } from "./contract.ts";
import { messages } from "./messages.ts";
import { statusBarPlugin } from "./plugin.ts";

/** Table row stored per `(session, key)`. Absent tooltip is stored as `""` because table columns are non-optional. */
const StatusEntryTable = statusBarPlugin.table("entries", {
	version: 1,
	columns: {
		session: SessionId,
		key: str(),
		text: str(),
		slot: str(),
		order: int(),
		tone: str(),
		tooltip: str(),
		updatedAt: EpochMs,
	},
	key: ["session", "key"],
});

/** Local store object owning durable pushed status entries across sessions. */
export const StatusStore = statusBarPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		entries: queries(StatusEntry, { ofSession: obj({ session: SessionId }) }),
		/** Lists all entries for `session`, sorted by `order` ascending then `key`. */
		list: method(obj({ session: SessionId }), arr(StatusEntry)),
		/** Upserts an entry for `session`, enforcing `STATUS_MAX_ENTRIES` when inserting a new key. */
		put: method(obj({ session: SessionId, entry: StatusEntry })),
		/** Deletes one key from `session`. Safe to repeat when missing. */
		remove: method(obj({ session: SessionId, key: StatusKey })),
		/** Deletes all entries belonging to `session`. */
		clearSession: method(obj({ session: SessionId })),
	},
});

/** Maps a stored table row to the public `StatusEntry` shape, omitting empty tooltips. */
function toEntry(row: {
	readonly key: string;
	readonly text: string;
	readonly slot: string;
	readonly order: number;
	readonly tone: string;
	readonly tooltip: string;
	readonly updatedAt: StatusEntry["updatedAt"];
}): StatusEntry {
	return {
		key: row.key,
		text: row.text,
		slot: row.slot as StatusEntry["slot"],
		order: row.order,
		tone: row.tone as StatusEntry["tone"],
		...(row.tooltip === "" ? {} : { tooltip: row.tooltip }),
		updatedAt: row.updatedAt,
	};
}

/** Serves `StatusStore` on `host`. */
export function serveStatusStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(StatusStore, (_params, self) => {
		const table = self.table(StatusEntryTable);
		return {
			// Live query backing `StatusBar.entries` for each session.
			entries: self.queries(
				table,
				{
					map: toEntry,
					reads: ["key", "text", "slot", "order", "tone", "tooltip", "updatedAt"],
				},
				{
					ofSession: ({ session }: { readonly session: SessionId }) =>
						query(StatusEntryTable).where((row) => eq(row.session, session)),
				},
			),
			list: ({ session }, ctx) =>
				self.tx(async (tx) => {
					const found: StatusEntry[] = [];
					for await (const row of tx.rows(
						table,
						query(StatusEntryTable).where((r) => eq(r.session, session)),
					)) {
						found.push(toEntry(row));
					}
					found.sort((a, b) => a.order - b.order || a.key.localeCompare(b.key));
					return found;
				}, ctx),
			put: ({ session, entry }, ctx) =>
				self.tx(async (tx) => {
					// Enforce per-session cap only for new keys so updating an existing key never fails at the cap.
					let count = 0;
					let exists = false;
					for await (const row of tx.rows(
						table,
						query(StatusEntryTable).where((r) => eq(r.session, session)),
					)) {
						count++;
						if (row.key === entry.key) exists = true;
					}
					if (!exists && count >= STATUS_MAX_ENTRIES) {
						throw invalid("args", `status-bar: at most ${STATUS_MAX_ENTRIES} entries per session`, {
							message: messages.message("tooManyEntries", STATUS_MAX_ENTRIES),
						});
					}
					// Persist the entry row atomically.
					tx.put(table, {
						session,
						key: entry.key,
						text: entry.text,
						slot: entry.slot,
						order: entry.order,
						tone: entry.tone,
						tooltip: entry.tooltip ?? "",
						updatedAt: entry.updatedAt,
					});
					return null;
				}, ctx),
			remove: ({ session, key }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(table, { session, key });
					return null;
				}, ctx),
			clearSession: ({ session }, ctx) =>
				self.tx(async (tx) => {
					// Collect and delete every entry belonging to this session.
					for await (const row of tx.rows(
						table,
						query(StatusEntryTable).where((r) => eq(r.session, session)),
					)) {
						tx.delete(table, { session, key: row.key });
					}
					return null;
				}, ctx),
		};
	});
}
