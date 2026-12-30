// Unit and real-git tests for hardened Git status inspection (`git-status.ts`).

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, it } from "node:test";
import { promisify } from "node:util";
import { BACKGROUND_CONTEXT as context, type FolderPath } from "@earendil-works/pi-roam/v1";
import { NodeExecutionEnv } from "@earendil-works/pi-roam/v1/worker";
import { findGitRoot, parsePorcelainZ, readGitStatusAtRoot } from "../git-status.ts";

const execFileAsync = promisify(execFile);

/** Runs git in `cwd` with isolated user identity for deterministic test repos. */
async function git(cwd: string, args: readonly string[]): Promise<string> {
	const { stdout } = await execFileAsync("git", [...args], {
		cwd,
		env: {
			...process.env,
			GIT_AUTHOR_NAME: "Test",
			GIT_AUTHOR_EMAIL: "test@example.com",
			GIT_COMMITTER_NAME: "Test",
			GIT_COMMITTER_EMAIL: "test@example.com",
		},
	});
	return stdout.trim();
}

const temps: string[] = [];
afterEach(async () => {
	while (temps.length > 0) {
		const dir = temps.pop()!;
		await rm(dir, { recursive: true, force: true });
	}
});

describe("parsePorcelainZ", () => {
	it("distinguishes clean, modified, untracked, renamed, and ignored entries", () => {
		assert.deepEqual(parsePorcelainZ(""), { modified: false, untracked: false });
		assert.deepEqual(parsePorcelainZ(" M src/index.ts\0"), { modified: true, untracked: false });
		assert.deepEqual(parsePorcelainZ("?? notes.md\0"), { modified: false, untracked: true });
		// Rename emits a second NUL-delimited source path that must not be parsed as a separate status entry.
		assert.deepEqual(parsePorcelainZ("R  new.ts\0?? fake.ts\0"), { modified: true, untracked: false });
		assert.deepEqual(parsePorcelainZ("R  new.ts\0old.ts\0?? real-untracked.ts\0"), {
			modified: true,
			untracked: true,
		});
		assert.deepEqual(parsePorcelainZ("!! ignored.log\0"), { modified: false, untracked: false });
	});
});

describe("findGitRoot & readGitStatusAtRoot", () => {
	it("returns undefined outside a git repository", async () => {
		const dir = await mkdtemp(join(tmpdir(), "sb-nogit-"));
		temps.push(dir);
		const env = new NodeExecutionEnv({ cwd: dir });
		assert.equal(await findGitRoot(env, dir as FolderPath, context), undefined);
	});

	it("reports branch, clean/dirty state, untracked toggle, and detached HEAD short SHA", async () => {
		const dir = await mkdtemp(join(tmpdir(), "sb-git-"));
		temps.push(dir);

		// Create a repo with an initial commit on an explicit feature branch.
		await git(dir, ["init", "-b", "feat/status-bar"]);
		await writeFile(join(dir, "README.md"), "hello\n");
		await git(dir, ["add", "README.md"]);
		await git(dir, ["commit", "-m", "initial"]);

		const env = new NodeExecutionEnv({ cwd: dir });
		const root = await findGitRoot(env, dir as FolderPath, context);
		assert.ok(root !== undefined);

		// Clean repo on feature branch.
		assert.deepEqual(await readGitStatusAtRoot(env, root, true, context), {
			kind: "repo",
			branch: "feat/status-bar",
			detached: false,
			dirty: false,
			modified: false,
			untracked: false,
		});

		// Untracked file only: dirty when includeUntracked=true, clean when false.
		await writeFile(join(dir, "scratch.txt"), "temp\n");
		assert.deepEqual(await readGitStatusAtRoot(env, root, true, context), {
			kind: "repo",
			branch: "feat/status-bar",
			detached: false,
			dirty: true,
			modified: false,
			untracked: true,
		});
		assert.deepEqual(await readGitStatusAtRoot(env, root, false, context), {
			kind: "repo",
			branch: "feat/status-bar",
			detached: false,
			dirty: false,
			modified: false,
			untracked: false,
		});

		// Tracked modification triggers modified + dirty regardless of untracked flag.
		await writeFile(join(dir, "README.md"), "hello modified\n");
		assert.deepEqual(await readGitStatusAtRoot(env, root, true, context), {
			kind: "repo",
			branch: "feat/status-bar",
			detached: false,
			dirty: true,
			modified: true,
			untracked: true,
		});

		// Detached HEAD reports short SHA with detached=true.
		await rm(join(dir, "scratch.txt"));
		await git(dir, ["checkout", "--", "README.md"]);
		const shortSha = await git(dir, ["rev-parse", "--short", "HEAD"]);
		await git(dir, ["checkout", "--detach", "HEAD"]);

		assert.deepEqual(await readGitStatusAtRoot(env, root, true, context), {
			kind: "repo",
			branch: shortSha,
			detached: true,
			dirty: false,
			modified: false,
			untracked: false,
		});
	});
});
