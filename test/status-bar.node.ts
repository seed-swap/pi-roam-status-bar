// Real git fixtures live under the case server's machine home and disappear with it.

import { execFile } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { BACKGROUND_CONTEXT as context, type SessionId } from "@earendil-works/pi-roam/v1";
import { caseServer, ids } from "@earendil-works/pi-roam/v1/testing";
import { StatusBar } from "../contract.ts";

/** Git invocations return their output when a command is needed to set up a repo. */
const exec = promisify(execFile);

/** A repo with a tracked file, so dirty means modified rather than untracked. */
export async function makeRepo(relative: string, branch: string, state: "clean" | "dirty" | "detached") {
	const folder = join(caseServer().home, relative);
	await mkdir(folder, { recursive: true });
	// Do not inherit caller repo/index overrides or machine-local Git hooks and filters.
	const env = {
		PATH: process.env.PATH,
		HOME: caseServer().home,
		GIT_CONFIG_NOSYSTEM: "1",
		GIT_CONFIG_GLOBAL: "/dev/null",
	};
	const git = async (...args: string[]) =>
		(await exec("git", ["-C", folder, "-c", "core.hooksPath=/dev/null", ...args], { env })).stdout.trim();
	await git("init", "--initial-branch", branch, "--template=");
	const file = join(folder, "tracked.txt");
	await writeFile(file, "original\n");
	await git("add", "tracked.txt");
	await git(
		"-c",
		"user.name=Test",
		"-c",
		"user.email=test@example.invalid",
		"-c",
		"commit.gpgsign=false",
		"commit",
		"-m",
		"fixture",
	);
	if (state === "dirty") await writeFile(file, "modified\n");
	if (state === "detached") await git("switch", "--detach");
	return { folder: ids.folder(folder), short: await git("rev-parse", "--short=7", "HEAD") };
}

/** Pushes or clears the live entry as a session worker does. */
export async function pushStatus(session: SessionId, shown: boolean): Promise<void> {
	await caseServer().host.root(
		async (ctx) => {
			const bar = await ctx.get(StatusBar, { session });
			if (shown)
				await bar.set(
					{ key: "ci", text: "Tests green", slot: "end", order: 10, tone: "success", tooltip: "All 42 passed" },
					ctx,
				);
			else await bar.clear({ key: "ci" }, ctx);
		},
		context,
		{ principal: { kind: "worker", session } },
	);
}
