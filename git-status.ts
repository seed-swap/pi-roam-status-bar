// Hardened, lightweight Git status inspection for a folder on any Pi Roam machine.
// Runs git directly (no shell), without optional locks, prompts, pager, fsmonitor, or repo-configured filters,
// so reading the status bar never blocks agent git commands and never runs untrusted repository code.

import { type Context, type FolderPath, invalid, withCancel } from "@earendil-works/pi-roam/v1";
import { type ExecutionEnv, placedFolder } from "@earendil-works/pi-roam/v1/server";
import type { GitStatus } from "./contract.ts";
import { messages } from "./messages.ts";

/** Hard timeout for any single status-bar git command so a stalled mount never hangs the UI. */
const GIT_TIMEOUT_MS = 5_000;

/** Maximum stderr kept in failure messages. */
const STDERR_MAX = 2 * 1024;

/** Maximum stdout captured from `git status --porcelain -z` (more than enough to detect dirty + untracked). */
const STATUS_STDOUT_MAX = 64 * 1024;

/** Environment variables preventing interactive prompts, lock contention, pager hangs, and localized output. */
const GIT_ENV: Record<string, string> = {
	GIT_OPTIONAL_LOCKS: "0",
	GIT_NO_LAZY_FETCH: "1",
	GIT_TERMINAL_PROMPT: "0",
	GIT_CONFIG_NOSYSTEM: "1",
	GIT_PAGER: "cat",
	LC_ALL: "C",
};

/** Hardened git flags applied before every subcommand. */
const HARDENED = [
	"--no-optional-locks",
	"--literal-pathspecs",
	"-c",
	"core.fsmonitor=false",
	"-c",
	"core.quotepath=off",
	"-c",
	"core.pager=cat",
	"-c",
	"color.ui=false",
];

/** Captured output of one hardened git invocation. */
type GitOutput = {
	readonly exitCode: number;
	readonly stdout: string;
	readonly stderr: string;
	readonly cut: boolean;
};

/**
 * Parses `git status --porcelain=v1 -z` output into tracked modifications vs untracked files.
 * Properly skips the second NUL-delimited original-path record emitted for renames and copies (`R`/`C`),
 * and ignores `!!` (ignored) entries if present.
 */
export function parsePorcelainZ(stdout: string): { readonly modified: boolean; readonly untracked: boolean } {
	let modified = false;
	let untracked = false;
	const parts = stdout.split("\0");
	for (let i = 0; i < parts.length; i++) {
		const entry = parts[i];
		if (entry === undefined || entry.length < 3) continue;
		const x = entry[0];
		const y = entry[1];
		// Skip the extra source-path NUL token emitted immediately after a rename or copy entry.
		if (x === "R" || x === "C" || y === "R" || y === "C") i++;
		if (x === "!" && y === "!") continue;
		if (x === "?" && y === "?") {
			untracked = true;
		} else {
			modified = true;
		}
		// Short-circuit once both states are known.
		if (modified && untracked) break;
	}
	return { modified, untracked };
}

/**
 * Finds the Git repository top-level directory containing `folder` on `env`.
 * Returns `undefined` when `folder` is not inside a Git repository (or when git exits non-zero).
 */
export async function findGitRoot(
	env: ExecutionEnv,
	folder: FolderPath,
	context: Context,
): Promise<FolderPath | undefined> {
	const out = await captureGit(env, folder, ["git", ...HARDENED, "rev-parse", "--show-toplevel"], 64 * 1024, context);
	if (out.exitCode !== 0) return undefined;
	const root = out.stdout.trim();
	if (root === "") return undefined;
	const placed = await placedFolder(env, root, context);
	return placed.ok ? placed.value : undefined;
}

/**
 * Reads the active branch (or detached short SHA) and working-tree dirty state at repository `root`.
 * Turns off every configured `filter.<driver>.*` before running `git status` so stat-dirty files cannot run hooks.
 */
export async function readGitStatusAtRoot(
	env: ExecutionEnv,
	root: FolderPath,
	includeUntracked: boolean,
	context: Context,
): Promise<Extract<GitStatus, { readonly kind: "repo" }>> {
	// Disable any repo-configured clean/smudge/process filters before status inspects worktree files.
	const filters = await filterOverrides(env, root, context);
	const untrackedFlag = includeUntracked ? "--untracked-files=normal" : "--untracked-files=no";

	// Query branch name and working-tree status concurrently to minimize remote/SSH round-trip latency.
	const [branchOut, statusOut] = await Promise.all([
		captureGit(env, root, ["git", ...HARDENED, "symbolic-ref", "--quiet", "--short", "HEAD"], 4096, context),
		captureGit(
			env,
			root,
			["git", ...HARDENED, ...filters, "status", "--porcelain=v1", "-z", untrackedFlag],
			STATUS_STDOUT_MAX,
			context,
		),
	]);

	// Resolve detached HEAD to a short commit SHA; fall back to "HEAD" for an unborn/corrupt HEAD.
	let branch = branchOut.exitCode === 0 ? branchOut.stdout.trim() : "";
	let detached = false;
	if (branch === "") {
		detached = true;
		const shaOut = await captureGit(env, root, ["git", ...HARDENED, "rev-parse", "--short", "HEAD"], 4096, context);
		branch = shaOut.exitCode === 0 && shaOut.stdout.trim() !== "" ? shaOut.stdout.trim() : "HEAD";
	}

	// Interpret porcelain status; if output hit our 64 KiB cap, a large dirty tree is guaranteed non-clean.
	const parsed = parsePorcelainZ(statusOut.stdout);
	const modified = parsed.modified;
	const untracked = includeUntracked && parsed.untracked;
	const dirty = modified || untracked || statusOut.cut;

	return { kind: "repo", branch, detached, dirty, modified, untracked };
}

/** Reads every configured `filter.<name>.*` driver and returns `-c` flags that neutralize them for this command. */
async function filterOverrides(env: ExecutionEnv, root: FolderPath, context: Context): Promise<readonly string[]> {
	const out = await captureGit(
		env,
		root,
		["git", ...HARDENED, "config", "--name-only", "--get-regexp", "^filter\\."],
		64 * 1024,
		context,
	);
	const drivers = new Set<string>();
	for (const line of out.stdout.split("\n")) {
		const name = /^filter\.(.+)\.[^.]+$/.exec(line.trim())?.[1];
		if (name !== undefined) drivers.add(name);
	}
	return [...drivers].flatMap((name) => [
		"-c",
		`filter.${name}.clean=`,
		"-c",
		`filter.${name}.smudge=`,
		"-c",
		`filter.${name}.process=`,
		"-c",
		`filter.${name}.required=false`,
	]);
}

/** Executes one hardened git argv on `env` in `cwd`, capping stdout at `limit` characters and enforcing a timeout. */
async function captureGit(
	env: ExecutionEnv,
	cwd: string,
	argv: readonly string[],
	limit: number,
	context: Context,
): Promise<GitOutput> {
	const run = withCancel(context);
	let stdout = "";
	let stderr = "";
	let cut = false;

	const result = await env.exec(
		argv,
		{
			cwd,
			timeout: GIT_TIMEOUT_MS,
			env: GIT_ENV,
			onOutput: (text, _ctx, info) => {
				if (info.stream === "stderr") {
					if (stderr.length < STDERR_MAX) stderr += text;
					return;
				}
				if (cut) return;
				stdout += text;
				// Stop streaming once stdout passes our cap; we already have enough data to judge dirty state.
				if (stdout.length > limit) {
					stdout = stdout.slice(0, limit);
					cut = true;
					run.cancel(new Error("status-bar git: output bound reached"));
				}
			},
		},
		run.context,
	);

	if (result.ok) return { exitCode: result.value.exitCode, stdout, stderr: stderr.slice(0, STDERR_MAX), cut };
	if (cut) return { exitCode: 0, stdout, stderr: "", cut };
	context.abortSignal?.throwIfAborted();
	// Surface spawn/timeout errors loudly in human-readable form.
	const words =
		result.error.code === "timeout"
			? "it took too long"
			: result.error.code === "spawn_error"
				? "git is not installed on this machine"
				: result.error.message;
	throw invalid("args", `status-bar git: ${words}`, { message: messages.message("gitFailed", words) });
}
