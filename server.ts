// Server facet for `janbam.status-bar`: serves durable session status entries and lightweight Git status inspection.
// Enforces session presence admission on `StatusBar` and machine-reach checks (`placeReachNow`) on `gitStatus`.

import {
	type Admission,
	type AdmitSelf,
	allow,
	type Caller,
	type Context,
	type Ctx,
	defineFacet,
	deny,
	epochNow,
	forbidden,
	invalid,
	type PiRoamPrincipal,
	type Reference,
	type SessionId,
	type Watchable,
} from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import type { LocationInput } from "@earendil-works/pi-roam/v1/harness";
import { callerOfPrincipal, givesTo, placedFolder, Things } from "@earendil-works/pi-roam/v1/server";
import {
	MachineConnections,
	type MachineHost,
	type MachineKeep,
	reachMachine,
} from "@earendil-works/pi-roam/v1/server/environments";
import { inFolders, outsideFolders, placeReachNow, reachablePath } from "@earendil-works/pi-roam/v1/server/files";
import { type GitStatus, StatusBar, type StatusEntry } from "./contract.ts";
import { findGitRoot, readGitStatusAtRoot } from "./git-status.ts";
import { messages } from "./messages.ts";
import { StatusStore, serveStatusStore } from "./store.ts";

/** Singleton non-repository answer. */
const NO_REPO: GitStatus = { kind: "none" };

/** Denial for callers not present in the requested session. */
const NOT_HERE: Admission<never> = deny("status-bar: not present in this session", messages.message("notPresent"));

/** Stable empty admission for present callers so identical checks do not re-admit. */
const PRESENT: Admission<Record<string, never>> = allow({});

export default defineFacet((host) => {
	serveStatusStore(host);
	host.serve(
		StatusBar,
		({ session }, principal, _admitted, self) => {
			const caller = callerOfPrincipal(principal);
			const store = self.get(StatusStore, {});
			const things = self.get(Things, {});
			const keep = self.registry(MachineConnections);

			return {
				// Live-synced entries list for web clients holding `StatusBar { session }`.
				entries: self.list("entries", [[store.entries.ofSession, { session }]]).value,
				list: async (_args, ctx) => store.list({ session }, ctx),
				set: async ({ key, text, slot, order, tone, tooltip }, ctx) => {
					const entry: StatusEntry = {
						key,
						text,
						slot: slot ?? "end",
						order: order ?? 50,
						tone: tone ?? "neutral",
						...(tooltip === undefined || tooltip === "" ? {} : { tooltip }),
						updatedAt: epochNow(),
					};
					await store.put({ session, entry }, ctx);
					return entry;
				},
				clear: async ({ key }, ctx) => {
					if (key === undefined) await store.clearSession({ session }, ctx);
					else await store.remove({ session, key }, ctx);
					return null;
				},
				gitStatus: async ({ at, includeUntracked }, ctx) =>
					gitStatusAt({ things, keep: keep.value }, session, at, includeUntracked ?? true, caller, ctx),
			};
		},
		{ admit: admitPresent },
	);
});

/**
 * Checks caller reach on `at.machine` at `session`, resolves the folder, locates the Git root,
 * enforces folder confinement for Read-only callers, and reads branch + dirty state.
 */
async function gitStatusAt(
	{ things, keep }: { readonly things: Reference<typeof Things>; readonly keep: MachineKeep },
	session: SessionId,
	at: LocationInput,
	includeUntracked: boolean,
	caller: Caller,
	ctx: Ctx,
): Promise<GitStatus> {
	const machine: MachineId = at.machine;
	// Verify caller permission on this machine before touching it.
	const reach = await placeReachNow(things, { workspace: session, machine }, caller, ctx);
	if (reach.kind === "none") throw forbidden(reach.denial.text, { message: reach.denial.message });

	const on = await reached(things, keep, session, machine, ctx);
	// Confine Read-only callers to the session's reachable folders before resolving symlinks or probing git.
	const folder = reach.kind === "read" ? await reachablePath(on, reach, session, at.folder, ctx) : at.folder;
	const placed = await placedFolder(on.env, folder, ctx);
	if (!placed.ok) return NO_REPO;

	// Locate repository root and verify it stays inside the allowed folders for Read-only callers.
	const root = await findGitRoot(on.env, placed.value, ctx);
	if (root === undefined) return NO_REPO;
	if (reach.kind === "read" && !inFolders(reach.folders, root)) throw outsideFolders(root);

	return readGitStatusAtRoot(on.env, root, includeUntracked, ctx);
}

/** Resolves `machine`'s live connection in `session`, converting connectivity errors into user-facing invalid errors. */
async function reached(
	things: Reference<typeof Things>,
	keep: MachineKeep,
	session: SessionId,
	machine: MachineId,
	context: Context,
): Promise<MachineHost> {
	let host: MachineHost | undefined;
	try {
		host = await reachMachine(things, keep, session, machine, context);
	} catch (error) {
		context.abortSignal?.throwIfAborted();
		throw invalid("args", `status-bar: machine ${machine} can't be reached: ${String(error)}`, {
			message: messages.message("unreachable"),
		});
	}
	if (host === undefined) {
		throw invalid("args", `status-bar: no machine ${machine}`, { message: messages.message("unreachable") });
	}
	return host;
}

/** Admits any person or agent currently present in `session`. */
function admitPresent(
	{ session }: { readonly session: SessionId },
	principal: PiRoamPrincipal,
	self: AdmitSelf,
): Watchable<Admission<Record<string, never>>> {
	const answers = givesTo(self, session, callerOfPrincipal(principal));
	return self.derive([answers], ([given]) => (Object.hasOwn(given, session) ? PRESENT : NOT_HERE));
}
