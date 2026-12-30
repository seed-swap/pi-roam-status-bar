// Built-in status bar segments: tail-truncated working directory (`CwdItem`) and lightweight Git branch + dirty `*` (`GitItem`).

import { type Context, withAbortSignal } from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { Files } from "@earendil-works/pi-roam/v1/files";
import { CallSplitIcon, FolderIcon, useAction, useHeld, useMessages, useThings } from "@earendil-works/pi-roam/v1/web";
import { useMachines } from "@earendil-works/pi-roam/v1/web/environments";
import { FilesPane } from "@earendil-works/pi-roam/v1/web/files";
import { useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { ChangesPaneToken } from "@earendil-works/pi-roam/v1/web/vcs";
import { useEffect, useEffectEvent, useState } from "react";
import { type GitStatus, StatusBar } from "./contract.ts";
import type { StatusBarContext } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { MiddleLabel } from "./middle-label.tsx";
import { truncateTailPath } from "./path-format.ts";
import styles from "./status-bar.module.css";
import { useRefreshTick } from "./turns.ts";

/** Read mask for `Files`: only the machine's home directory is needed for `~` shortening. */
const READ_HOME = ["home"] as const;

/** Read mask for `StatusBar` when only calling `gitStatus` (no live list subscription needed here). */
const NO_READ = [] as const;

/**
 * Displays the conversation's active working directory truncated to the tail of the path.
 * Prefixes remote machine names when off This device, shows the full path on hover, and opens the Files pane on click.
 */
export function CwdItem({ session, conversation, location }: StatusBarContext) {
	const { t } = useMessages(messages);
	const side = useSessionSide();
	const homeHold = useHeld(
		Files,
		location === null ? undefined : { workspace: session, machine: location.machine },
		READ_HOME,
	);
	const machinesHold = useMachines(session);
	const devicesHold = useThings(session, { kind: ThisDevice });

	if (location === null) return null;

	// Resolve home path for `~` rewriting when `pi.files` is available; fall back cleanly to raw paths otherwise.
	const homeRead = homeHold.kind === "ready" ? homeHold.held.data.home : undefined;
	const home = homeRead?.kind === "found" ? homeRead.home : undefined;
	const displayPath = truncateTailPath(location.folder, { home });

	// Show machine prefix only when working on a remote machine (SSH / Radius), keeping local sessions clean.
	const machinePrefix = remoteMachineName(
		location.machine,
		machinesHold.kind === "ready" ? machinesHold.rows : undefined,
		devicesHold.kind === "ready" ? devicesHold.rows : undefined,
	);
	const shortDisplay = machinePrefix === undefined ? displayPath : `${machinePrefix}:${displayPath}`;
	const fullDisplay = machinePrefix === undefined ? location.folder : `${machinePrefix}:${location.folder}`;

	const content = (
		<>
			<FolderIcon aria-hidden="true" className={styles.icon} />
			<MiddleLabel className={styles.path} data-status-cwd="" text={shortDisplay} />
		</>
	);

	// Inside a session area, clicking the path opens the Files pane for the active conversation.
	if (side !== undefined) {
		return (
			<button
				aria-label={t("openFiles", shortDisplay)}
				className={`${styles.segment} ${styles.interactive}`}
				data-status-item="cwd"
				onClick={() => side.open(FilesPane, conversation === undefined ? undefined : { conversation })}
				title={t("openFiles", fullDisplay)}
				type="button"
			>
				{content}
			</button>
		);
	}

	return (
		<span className={styles.segment} data-status-item="cwd" title={t("workingDirectory", fullDisplay)}>
			{content}
		</span>
	);
}

/**
 * Displays the current Git branch (or `@<short-sha>` when detached) with a `*` indicator when uncommitted changes exist.
 * Queries the lightweight `StatusBar.gitStatus` RPC on mount, folder change, turn end, and tab focus; clicking opens Changes.
 */
export function GitItem({ session, conversation, location }: StatusBarContext) {
	const { t } = useMessages(messages);
	const side = useSessionSide();
	const hold = useHeld(StatusBar, { session }, NO_READ);
	const tick = useRefreshTick(session, conversation);
	const action = useAction();

	const [snapshot, setSnapshot] = useState<{
		readonly locationKey: string;
		readonly status: GitStatus;
	}>();

	const bar = hold.kind === "ready" ? hold.held.plain : undefined;
	const locationKey = location === null ? undefined : `${location.machine}\n${location.folder}`;
	const requestKey = locationKey === undefined ? undefined : `${locationKey}\n${tick}`;

	const fetchGit = useEffectEvent((_requestKey: string, signal: AbortSignal) => {
		if (bar === undefined || location === null) return Promise.resolve(undefined);
		return action.overlap((ctx: Context) => bar.gitStatus({ at: location }, withAbortSignal(signal, ctx)));
	});

	// Refresh Git status whenever the location, connection, or refresh tick advances; keep the last snapshot while loading.
	useEffect(() => {
		if (bar === undefined || locationKey === undefined || requestKey === undefined) return;
		const controller = new AbortController();
		void fetchGit(requestKey, controller.signal).then((result) => {
			if (controller.signal.aborted || result === undefined) return;
			if (result.kind === "done") {
				setSnapshot({ locationKey, status: result.value });
			} else if (result.kind === "failed") {
				// Hide stale repo state if access was revoked or the machine became unreachable.
				setSnapshot({ locationKey, status: { kind: "none" } });
			}
		});
		return () => controller.abort();
	}, [bar, locationKey, requestKey]);

	if (locationKey === undefined || snapshot === undefined || snapshot.locationKey !== locationKey) return null;
	if (snapshot.status.kind !== "repo") return null;

	const { branch, detached, dirty, modified, untracked } = snapshot.status;
	const label = detached ? `@${branch}` : branch;
	const tooltipParts: string[] = [];
	if (detached) tooltipParts.push(t("gitDetached", branch));
	if (!dirty) {
		if (!detached) tooltipParts.push(t("gitClean", branch));
	} else if (modified && untracked) {
		tooltipParts.push(t("gitModifiedAndUntracked", branch));
	} else if (untracked) {
		tooltipParts.push(t("gitUntrackedOnly", branch));
	} else {
		tooltipParts.push(t("gitDirty", branch));
	}
	if (side !== undefined) tooltipParts.push(t("gitOpenChangesHint"));
	const detail = tooltipParts.join(" · ");

	const content = (
		<>
			<CallSplitIcon aria-hidden="true" className={dirty ? `${styles.icon} ${styles.iconDirty}` : styles.icon} />
			<MiddleLabel className={styles.branch} data-status-git-branch="" text={label} />
			{dirty ? (
				<span className={styles.dirty} data-status-git-dirty="">
					*
				</span>
			) : null}
		</>
	);

	// Inside a session area, clicking the Git branch opens the Changes review pane for this conversation.
	if (side !== undefined) {
		return (
			<button
				aria-label={detail}
				className={`${styles.segment} ${styles.interactive}`}
				data-status-item="git"
				onClick={() => side.open(ChangesPaneToken, conversation)}
				title={detail}
				type="button"
			>
				{content}
			</button>
		);
	}

	return (
		<span className={styles.segment} data-status-item="git" title={detail}>
			{content}
		</span>
	);
}

/** Returns the remote machine's display name when `machine` is not This device, else `undefined`. */
function remoteMachineName(
	machine: MachineId,
	machines: readonly { readonly machine: MachineId; readonly name: string }[] | undefined,
	thisDevices: readonly { readonly thing: string }[] | undefined,
): string | undefined {
	if (thisDevices === undefined || thisDevices.some((row) => row.thing === machine)) return undefined;
	return machines?.find((row) => row.machine === machine)?.name ?? machine;
}
