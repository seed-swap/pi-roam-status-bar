// Refresh triggers for live status bar items: conversation turn completions and window refocus.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { useSessionAgent } from "@earendil-works/pi-roam/v1/web/sessions";
import { useEffect, useRef, useState } from "react";

/** Agent fields needed to observe run busy -> idle transitions. */
const CONVERSATIONS = ["conversations"] as const;

/**
 * Counts how many times `conversation` (or any conversation in `session` when omitted) finished a busy run,
 * plus increments when the browser tab regains focus/visibility so external terminal edits show up promptly.
 */
export function useRefreshTick(session: SessionId, conversation: ConversationKey | undefined): number {
	const agent = useSessionAgent(session, CONVERSATIONS);
	const rows = agent.kind === "ready" ? agent.held.data.conversations.rows : undefined;
	const busy =
		conversation === undefined
			? (rows?.some((row) => row.run.kind === "busy") ?? false)
			: rows?.find((row) => row.conversation === conversation)?.run.kind === "busy";

	const [tick, setTick] = useState(0);
	const wasBusy = useRef(busy);

	// Trigger a refresh whenever a busy run transitions to idle.
	useEffect(() => {
		if (wasBusy.current && !busy) setTick((n) => n + 1);
		wasBusy.current = busy;
	}, [busy]);

	// Refresh when the user switches back to this tab after running git commands in another window/terminal.
	useEffect(() => {
		const bump = () => {
			if (document.visibilityState === "visible") setTick((n) => n + 1);
		};
		window.addEventListener("focus", bump);
		document.addEventListener("visibilitychange", bump);
		return () => {
			window.removeEventListener("focus", bump);
			document.removeEventListener("visibilitychange", bump);
		};
	}, []);

	return tick;
}
